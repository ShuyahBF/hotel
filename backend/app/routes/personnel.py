"""Gestion du personnel : fiches, comptes, pointage, planning, charge de travail."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import security
from ..anonymisation import nom_personnel
from ..db import get_db
from ..models import Audit, Planning, Pointage, ServiceChambre, Utilisateur
from ..security import ROLES, exiger, utilisateur_courant
from ..serial import iso, s_personnel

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


def _controle_role(acteur: Utilisateur, role: str) -> None:
    """Un administrateur ne peut ni créer ni modifier un super-administrateur."""
    if role not in ROLES:
        raise HTTPException(400, "Rôle inconnu.")
    if role == "super_admin" and acteur.role != "super_admin":
        raise HTTPException(403, "Seul le super-administrateur peut gérer un super-administrateur.")


@router.get("/personnel")
def liste(u: Utilisateur = Depends(exiger("personnel")), db: Session = Depends(get_db)):
    """Liste du personnel (identités anonymisées selon le rôle). Une gouvernante ne voit que son équipe d'étage."""
    q = db.query(Utilisateur).order_by(Utilisateur.role, Utilisateur.nom)
    if u.role == "gouvernante":
        q = q.filter(Utilisateur.role.in_(["agent_etage", "maintenance", "gouvernante"]))
    return [s_personnel(x, u) for x in q]


@router.post("/personnel")
def creer(corps: PersonnelIn, u: Utilisateur = Depends(exiger("utilisateurs", True)), db: Session = Depends(get_db)):
    """Crée un compte du personnel (administrateur ou super-administrateur)."""
    _controle_role(u, corps.role)
    err = security.mot_de_passe_valide(corps.mot_de_passe or "")
    if err:
        raise HTTPException(400, err)
    email = corps.email.strip().lower()
    if db.query(Utilisateur).filter(func.lower(Utilisateur.email) == email).first():
        raise HTTPException(409, "Cet e-mail est déjà utilisé.")
    n = Utilisateur(email=email, nom=corps.nom.strip(), prenom=corps.prenom.strip(), telephone=corps.telephone,
                    role=corps.role, poste=corps.poste, date_embauche=corps.date_embauche, actif=corps.actif,
                    mot_de_passe=security.hacher(corps.mot_de_passe))
    db.add(n)
    db.add(Audit(utilisateur_id=u.id, action="personnel_cree", detail=email))
    db.commit()
    return s_personnel(n, u)


@router.put("/personnel/{pid}")
def modifier(pid: int, corps: PersonnelIn, u: Utilisateur = Depends(exiger("utilisateurs", True)), db: Session = Depends(get_db)):
    """Modifie une fiche ; le mot de passe n'est changé que s'il est fourni."""
    cible = db.get(Utilisateur, pid)
    if not cible:
        raise HTTPException(404, "Personnel introuvable.")
    _controle_role(u, corps.role)
    if cible.role == "super_admin" and u.role != "super_admin":
        raise HTTPException(403, "Seul le super-administrateur peut modifier ce compte.")
    if cible.id == u.id and (not corps.actif or corps.role != u.role):
        raise HTTPException(400, "Vous ne pouvez pas désactiver votre compte ni changer votre propre rôle.")
    email = corps.email.strip().lower()
    autre = db.query(Utilisateur).filter(func.lower(Utilisateur.email) == email, Utilisateur.id != pid).first()
    if autre:
        raise HTTPException(409, "Cet e-mail est déjà utilisé.")
    for champ in ("nom", "prenom", "telephone", "role", "poste", "date_embauche", "actif"):
        setattr(cible, champ, getattr(corps, champ))
    cible.email = email
    if corps.mot_de_passe:
        err = security.mot_de_passe_valide(corps.mot_de_passe)
        if err:
            raise HTTPException(400, err)
        cible.mot_de_passe = security.hacher(corps.mot_de_passe)
    db.add(Audit(utilisateur_id=u.id, action="personnel_modifie", detail=email))
    db.commit()
    return s_personnel(cible, u)


# ------------------------------------------------------------------ pointage
@router.get("/pointages/moi")
def pointage_moi(u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """État de mon pointage : en poste (arrivée sans départ) et les 10 derniers pointages."""
    lignes = db.query(Pointage).filter(Pointage.utilisateur_id == u.id).order_by(Pointage.debut.desc()).limit(10).all()
    en_cours = next((p for p in lignes if p.fin is None), None)
    return {"en_poste": bool(en_cours), "debut": iso(en_cours.debut) if en_cours else None,
            "historique": [{"id": p.id, "debut": iso(p.debut), "fin": iso(p.fin)} for p in lignes]}


@router.post("/pointages/moi/arrivee")
def pointer_arrivee(u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """Je pointe mon arrivée."""
    if db.query(Pointage).filter(Pointage.utilisateur_id == u.id, Pointage.fin.is_(None)).first():
        raise HTTPException(400, "Vous êtes déjà en poste.")
    db.add(Pointage(utilisateur_id=u.id))
    db.commit()
    return pointage_moi(u, db)


@router.post("/pointages/moi/depart")
def pointer_depart(u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """Je pointe mon départ."""
    p = db.query(Pointage).filter(Pointage.utilisateur_id == u.id, Pointage.fin.is_(None)).first()
    if not p:
        raise HTTPException(400, "Aucune arrivée pointée.")
    p.fin = datetime.utcnow()
    db.commit()
    return pointage_moi(u, db)


@router.get("/pointages")
def pointages(du: date | None = None, au: date | None = None, u: Utilisateur = Depends(exiger("personnel")),
              db: Session = Depends(get_db)):
    """Pointages du personnel sur une période (30 derniers jours par défaut), avec heures travaillées."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    lignes = db.query(Pointage).filter(Pointage.debut >= datetime.combine(du, datetime.min.time()),
                                       Pointage.debut < datetime.combine(au + timedelta(days=1), datetime.min.time())
                                       ).order_by(Pointage.debut.desc()).limit(1000).all()
    res = []
    for p in lignes:
        agent = db.get(Utilisateur, p.utilisateur_id)
        heures = round(((p.fin or datetime.utcnow()) - p.debut).total_seconds() / 3600, 2)
        res.append({"id": p.id, "agent": nom_personnel(agent, u), "role": ROLES.get(agent.role, agent.role),
                    "debut": iso(p.debut), "fin": iso(p.fin), "heures": heures, "en_cours": p.fin is None})
    return res


# ------------------------------------------------------------------ planning
class PlanningIn(BaseModel):
    utilisateur_id: int
    jour: date
    equipe: str  # matin | apres_midi | nuit | repos


@router.get("/planning")
def planning(debut: date | None = None, u: Utilisateur = Depends(exiger("personnel")), db: Session = Depends(get_db)):
    """Planning d'une semaine (lundi → dimanche) pour le personnel actif."""
    debut = debut or date.today()
    lundi = debut - timedelta(days=debut.weekday())
    jours = [lundi + timedelta(days=i) for i in range(7)]
    agents = db.query(Utilisateur).filter(Utilisateur.actif.is_(True), Utilisateur.role != "super_admin").order_by(Utilisateur.role, Utilisateur.nom).all()
    cases = {(p.utilisateur_id, p.jour): p for p in db.query(Planning).filter(Planning.jour >= jours[0], Planning.jour <= jours[-1])}
    return {
        "jours": [j.isoformat() for j in jours],
        "lignes": [{"utilisateur_id": a.id, "agent": nom_personnel(a, u), "role": ROLES.get(a.role, a.role),
                    "equipes": [cases[(a.id, j)].equipe if (a.id, j) in cases else None for j in jours]} for a in agents],
    }


@router.put("/planning")
def definir_planning(corps: PlanningIn, u: Utilisateur = Depends(exiger("personnel", True)), db: Session = Depends(get_db)):
    """Affecte une équipe (matin / après-midi / nuit / repos) à un agent pour un jour ; équipe vide = retirer."""
    if corps.equipe not in ("matin", "apres_midi", "nuit", "repos", ""):
        raise HTTPException(400, "Équipe inconnue.")
    ligne = db.query(Planning).filter(Planning.utilisateur_id == corps.utilisateur_id, Planning.jour == corps.jour).first()
    if corps.equipe == "":
        if ligne:
            db.delete(ligne)
    elif ligne:
        ligne.equipe = corps.equipe
    else:
        db.add(Planning(utilisateur_id=corps.utilisateur_id, jour=corps.jour, equipe=corps.equipe))
    db.commit()
    return {"ok": True}


@router.get("/personnel/charge")
def charge(du: date | None = None, au: date | None = None, u: Utilisateur = Depends(exiger("personnel")),
           db: Session = Depends(get_db)):
    """Prestations réalisées et en cours par agent sur la période (identités anonymisées selon le rôle)."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    lignes = db.query(ServiceChambre.assigne_id, ServiceChambre.statut, func.count(ServiceChambre.id)).filter(
        ServiceChambre.assigne_id.isnot(None), ServiceChambre.date_prevue >= du, ServiceChambre.date_prevue <= au
    ).group_by(ServiceChambre.assigne_id, ServiceChambre.statut).all()
    par_agent: dict[int, dict] = {}
    for aid, statut, n in lignes:
        d = par_agent.setdefault(aid, {"termine": 0, "en_cours": 0, "a_faire": 0, "annule": 0})
        d[statut] = n
    res = []
    for aid, d in par_agent.items():
        agent = db.get(Utilisateur, aid)
        res.append({"agent": nom_personnel(agent, u), "role": ROLES.get(agent.role, agent.role), **d})
    return sorted(res, key=lambda r: -r["termine"])
