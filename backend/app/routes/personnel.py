"""Gestion du personnel : fiches, comptes, pointage, planning, charge de travail (MongoDB)."""
import re
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db, security
from ..anonymisation import nom_personnel
from ..db import Cache, d2s
from ..security import ROLES, exiger, utilisateur_courant
from ..serial import iso, s_personnel
from .auth import audit

router = APIRouter(prefix="/api", tags=["personnel"])


class PersonnelIn(BaseModel):
    email: str
    nom: str
    prenom: str = ""
    telephone: str = ""
    role: str
    poste: str = ""
    date_embauche: date | None = None
    mot_de_passe: str | None = None
    actif: bool = True


def _email_pris(email: str, sauf_id: int | None = None) -> bool:
    """Vrai si un AUTRE compte utilise déjà cet e-mail (comparaison sans tenir compte de la casse)."""
    filtre = {"email": {"$regex": "^" + re.escape(email) + "$", "$options": "i"}}
    if sauf_id:
        filtre["_id"] = {"$ne": sauf_id}
    return db.existe("utilisateurs", filtre)


def _controle_role(acteur: dict, role: str) -> None:
    """Un administrateur ne peut ni créer ni modifier un super-administrateur."""
    if role not in ROLES:
        raise HTTPException(400, "Rôle inconnu.")
    if role == "super_admin" and acteur["role"] != "super_admin":
        raise HTTPException(403, "Seul le super-administrateur peut gérer un super-administrateur.")


@router.get("/personnel")
def liste(u: dict = Depends(exiger("personnel"))):
    """Liste du personnel (identités anonymisées selon le rôle). Une gouvernante ne voit que son équipe d'étage."""
    filtre = {}
    if u["role"] == "gouvernante":
        filtre["role"] = {"$in": ["agent_etage", "maintenance", "gouvernante"]}
    return [s_personnel(x, u) for x in db.liste("utilisateurs", filtre, [("role", db.ASC), ("nom", db.ASC)])]


@router.post("/personnel")
def creer(corps: PersonnelIn, u: dict = Depends(exiger("utilisateurs", True))):
    """Crée un compte du personnel (administrateur ou super-administrateur)."""
    _controle_role(u, corps.role)
    err = security.mot_de_passe_valide(corps.mot_de_passe or "")
    if err:
        raise HTTPException(400, err)
    email = corps.email.strip().lower()
    if _email_pris(email):
        raise HTTPException(409, "Cet e-mail est déjà utilisé.")
    n = db.inserer("utilisateurs", {
        "email": email, "nom": corps.nom.strip(), "prenom": corps.prenom.strip(), "telephone": corps.telephone,
        "role": corps.role, "poste": corps.poste, "date_embauche": d2s(corps.date_embauche), "actif": corps.actif,
        "mot_de_passe": security.hacher(corps.mot_de_passe), "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "personnel_cree", email)
    return s_personnel(n, u)


@router.put("/personnel/{pid}")
def modifier(pid: int, corps: PersonnelIn, u: dict = Depends(exiger("utilisateurs", True))):
    """Modifie une fiche ; le mot de passe n'est changé que s'il est fourni."""
    cible = db.get("utilisateurs", pid)
    if not cible:
        raise HTTPException(404, "Personnel introuvable.")
    _controle_role(u, corps.role)
    if cible["role"] == "super_admin" and u["role"] != "super_admin":
        raise HTTPException(403, "Seul le super-administrateur peut modifier ce compte.")
    if cible["id"] == u["id"] and (not corps.actif or corps.role != u["role"]):
        raise HTTPException(400, "Vous ne pouvez pas désactiver votre compte ni changer votre propre rôle.")
    email = corps.email.strip().lower()
    if _email_pris(email, pid):
        raise HTTPException(409, "Cet e-mail est déjà utilisé.")
    champs = {"nom": corps.nom, "prenom": corps.prenom, "telephone": corps.telephone, "role": corps.role,
              "poste": corps.poste, "date_embauche": d2s(corps.date_embauche), "actif": corps.actif, "email": email}
    if corps.mot_de_passe:
        err = security.mot_de_passe_valide(corps.mot_de_passe)
        if err:
            raise HTTPException(400, err)
        champs["mot_de_passe"] = security.hacher(corps.mot_de_passe)
    db.maj("utilisateurs", pid, champs)
    audit(u["id"], "personnel_modifie", email)
    return s_personnel(db.get("utilisateurs", pid), u)


# ------------------------------------------------------------------ pointage
@router.get("/pointages/moi")
def pointage_moi(u: dict = Depends(utilisateur_courant)):
    """État de mon pointage : en poste (arrivée sans départ) et les 10 derniers pointages."""
    lignes = db.liste("pointages", {"utilisateur_id": u["id"]}, [("debut", db.DESC)], 10)
    en_cours = next((p for p in lignes if p.get("fin") is None), None)
    return {"en_poste": bool(en_cours), "debut": iso(en_cours["debut"]) if en_cours else None,
            "historique": [{"id": p["id"], "debut": iso(p["debut"]), "fin": iso(p.get("fin"))} for p in lignes]}


@router.post("/pointages/moi/arrivee")
def pointer_arrivee(u: dict = Depends(utilisateur_courant)):
    """Je pointe mon arrivée."""
    if db.existe("pointages", {"utilisateur_id": u["id"], "fin": None}):
        raise HTTPException(400, "Vous êtes déjà en poste.")
    db.inserer("pointages", {"utilisateur_id": u["id"], "debut": db.maintenant(), "fin": None, "is_test": False})
    return pointage_moi(u)


@router.post("/pointages/moi/depart")
def pointer_depart(u: dict = Depends(utilisateur_courant)):
    """Je pointe mon départ."""
    p = db.un("pointages", {"utilisateur_id": u["id"], "fin": None})
    if not p:
        raise HTTPException(400, "Aucune arrivée pointée.")
    db.maj("pointages", p["id"], {"fin": db.maintenant()})
    return pointage_moi(u)


@router.get("/pointages")
def pointages(du: date | None = None, au: date | None = None, u: dict = Depends(exiger("personnel"))):
    """Pointages du personnel sur une période (30 derniers jours par défaut), avec heures travaillées."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    lignes = db.liste("pointages", {"debut": {"$gte": datetime.combine(du, datetime.min.time()),
                                              "$lt": datetime.combine(au + timedelta(days=1), datetime.min.time())}},
                      [("debut", db.DESC)], 1000)
    cache = Cache()
    cache.charger("utilisateurs", [p["utilisateur_id"] for p in lignes])
    res = []
    for p in lignes:
        agent = cache.get("utilisateurs", p["utilisateur_id"])
        heures = round(((p.get("fin") or datetime.utcnow()) - p["debut"]).total_seconds() / 3600, 2)
        res.append({"id": p["id"], "agent": nom_personnel(agent, u), "role": ROLES.get(agent["role"], agent["role"]),
                    "debut": iso(p["debut"]), "fin": iso(p.get("fin")), "heures": heures, "en_cours": p.get("fin") is None})
    return res


# ------------------------------------------------------------------ planning
class PlanningIn(BaseModel):
    utilisateur_id: int
    jour: date
    equipe: str  # matin | apres_midi | nuit | repos


@router.get("/planning")
def planning(debut: date | None = None, u: dict = Depends(exiger("personnel"))):
    """Planning d'une semaine (lundi → dimanche) pour le personnel actif."""
    debut = debut or date.today()
    lundi = debut - timedelta(days=debut.weekday())
    jours = [lundi + timedelta(days=i) for i in range(7)]
    agents = db.liste("utilisateurs", {"actif": True, "role": {"$ne": "super_admin"}}, [("role", db.ASC), ("nom", db.ASC)])
    cases = {(p["utilisateur_id"], p["jour"]): p for p in
             db.liste("plannings", {"jour": {"$gte": jours[0].isoformat(), "$lte": jours[-1].isoformat()}})}
    return {
        "jours": [j.isoformat() for j in jours],
        "lignes": [{"utilisateur_id": a["id"], "agent": nom_personnel(a, u), "role": ROLES.get(a["role"], a["role"]),
                    "equipes": [cases[(a["id"], j.isoformat())]["equipe"] if (a["id"], j.isoformat()) in cases else None for j in jours]}
                   for a in agents],
    }


@router.put("/planning")
def definir_planning(corps: PlanningIn, u: dict = Depends(exiger("personnel", True))):
    """Affecte une équipe (matin / après-midi / nuit / repos) à un agent pour un jour ; équipe vide = retirer."""
    if corps.equipe not in ("matin", "apres_midi", "nuit", "repos", ""):
        raise HTTPException(400, "Équipe inconnue.")
    filtre = {"utilisateur_id": corps.utilisateur_id, "jour": corps.jour.isoformat()}
    ligne = db.un("plannings", filtre)
    if corps.equipe == "":
        if ligne:
            db.supprimer("plannings", {"_id": ligne["id"]})
    elif ligne:
        db.maj("plannings", ligne["id"], {"equipe": corps.equipe})
    else:
        db.inserer("plannings", {**filtre, "equipe": corps.equipe, "is_test": False})
    return {"ok": True}


@router.get("/personnel/charge")
def charge(du: date | None = None, au: date | None = None, u: dict = Depends(exiger("personnel"))):
    """Prestations réalisées et en cours par agent sur la période (identités anonymisées selon le rôle)."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    lignes = db.compter_par("services", ["assigne_id", "statut"],
                            {"assigne_id": {"$ne": None}, "date_prevue": {"$gte": du.isoformat(), "$lte": au.isoformat()}})
    par_agent: dict[int, dict] = {}
    for aid, statut, n in lignes:
        d = par_agent.setdefault(aid, {"termine": 0, "en_cours": 0, "a_faire": 0, "annule": 0})
        d[statut] = n
    agents = db.par_ids("utilisateurs", par_agent.keys())
    res = []
    for aid, d in par_agent.items():
        agent = agents.get(aid)
        if agent:
            res.append({"agent": nom_personnel(agent, u), "role": ROLES.get(agent["role"], agent["role"]), **d})
    return sorted(res, key=lambda r: -r["termine"])
