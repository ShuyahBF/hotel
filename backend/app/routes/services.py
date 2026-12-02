"""Fiches de service de chambre : ménage, repassage, inventaire mini-bar, blanchisserie, maintenance…
(collection MongoDB `services`).

Chaque prestation porte le nom du personnel affecté (anonymisé selon le rôle de celui qui consulte)."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..security import exiger
from ..serial import s_service, s_services

router = APIRouter(prefix="/api", tags=["services"])

TYPES = {
    "menage": "Ménage", "repassage": "Repassage", "minibar": "Inventaire mini-bar", "blanchisserie": "Blanchisserie",
    "room_service": "Room service", "petit_dejeuner": "Petit-déjeuner en chambre", "maintenance": "Maintenance",
    "autre": "Autre prestation",
}
# Rôle qui réalise chaque type de prestation (pour l'affectation automatique)
ROLE_PAR_TYPE = {"maintenance": ["maintenance"]}
ROLES_ETAGE = ["agent_etage"]


class LigneArticle(BaseModel):
    article_id: int | None = None
    article: str = ""
    qte_avant: int = 0
    qte_apres: int = 0
    prix: int = 0
    libelle: str = ""
    quantite: int = 1
    pu: int = 0


class ServiceIn(BaseModel):
    chambre_id: int
    type: str
    reservation_id: int | None = None
    assigne_id: int | None = None
    date_prevue: date | None = None
    notes: str = ""
    lignes: list[dict] = []


def choisir_agent(roles: list[str], jour: date) -> dict | None:
    """Affectation automatique : l'agent actif (hors repos du planning) qui a le moins de prestations ce jour-là."""
    repos = {p["utilisateur_id"] for p in db.liste("plannings", {"jour": jour.isoformat(), "equipe": "repos"})}
    agents = [a for a in db.liste("utilisateurs", {"role": {"$in": roles}, "actif": True}) if a["id"] not in repos]
    if not agents:
        return None
    charge = dict(db.compter_par("services", "assigne_id", {"date_prevue": jour.isoformat(), "statut": {"$in": ["a_faire", "en_cours"]}}))
    return min(agents, key=lambda a: (charge.get(a["id"], 0), a["id"]))


def lignes_minibar_initiales() -> list[dict]:
    """Dotation standard du mini-bar : une ligne par article actif, quantité avant = dotation."""
    return [{"article_id": a["id"], "article": a["nom"], "qte_avant": a["dotation"], "qte_apres": a["dotation"], "prix": a["prix"]}
            for a in db.liste("articles_minibar", {"actif": True}, [("_id", db.ASC)])]


def calculer_montant(type_service: str, lignes: list[dict]) -> int:
    """Montant à facturer : consommation du mini-bar (avant − après) × prix ; autres : quantité × prix unitaire."""
    if type_service == "minibar":
        return sum(max(0, int(l.get("qte_avant", 0)) - int(l.get("qte_apres", 0))) * int(l.get("prix", 0)) for l in lignes)
    return sum(int(l.get("quantite", 1)) * int(l.get("pu", 0)) for l in lignes)


def creer_service(chambre: dict, type_service: str, jour: date, reservation_id: int | None = None,
                  assigne: dict | None = None, notes: str = "", lignes: list[dict] | None = None,
                  is_test: bool = False) -> dict:
    """Crée ET enregistre une fiche de service (affectation automatique si aucun agent n'est donné). Retourne le document."""
    if assigne is None:
        assigne = choisir_agent(ROLE_PAR_TYPE.get(type_service, ROLES_ETAGE), jour)
    if lignes is None:
        lignes = lignes_minibar_initiales() if type_service == "minibar" else []
    return db.inserer("services", {
        "chambre_id": chambre["id"], "reservation_id": reservation_id, "type": type_service, "statut": "a_faire",
        "assigne_id": assigne["id"] if assigne else None, "lignes": lignes, "montant": calculer_montant(type_service, lignes),
        "notes": notes, "date_prevue": jour.isoformat(), "debut_at": None, "fin_at": None, "facture_id": None,
        "cree_le": db.maintenant(), "is_test": is_test})


def _acces(s: dict, u: dict) -> None:
    """Un agent d'étage / technicien ne modifie que ses propres prestations."""
    if u["role"] in ("agent_etage", "maintenance") and s.get("assigne_id") != u["id"]:
        raise HTTPException(403, "Cette prestation est affectée à un autre membre du personnel.")


def _charger(sid: int) -> dict:
    """Prestation par identifiant (404 si introuvable)."""
    s = db.get("services", sid)
    if not s:
        raise HTTPException(404, "Prestation introuvable.")
    return s


@router.get("/services/types")
def types(u: dict = Depends(exiger("services"))):
    """Types de prestations disponibles."""
    return [{"code": k, "libelle": v} for k, v in TYPES.items()]


@router.get("/services/minibar/dotation")
def dotation(u: dict = Depends(exiger("services"))):
    """Lignes de départ d'une fiche d'inventaire mini-bar."""
    return lignes_minibar_initiales()


@router.get("/services")
def liste(statut: str | None = None, type: str | None = None, chambre_id: int | None = None, jour: date | None = None,
          mes: bool = False, u: dict = Depends(exiger("services"))):
    """Liste des prestations. Les agents d'étage et techniciens ne voient que les leurs."""
    f: dict = {}
    if mes or u["role"] in ("agent_etage", "maintenance"):
        f["assigne_id"] = u["id"]
    if statut:
        f["statut"] = statut
    if type:
        f["type"] = type
    if chambre_id:
        f["chambre_id"] = chambre_id
    if jour:
        f["date_prevue"] = jour.isoformat()
    return s_services(db.liste("services", f, [("date_prevue", db.DESC), ("_id", db.DESC)], limite=600), u)


@router.post("/services")
def creer(corps: ServiceIn, u: dict = Depends(exiger("services", True))):
    """Crée une fiche de service (rattachée au séjour en cours de la chambre si elle est occupée)."""
    if corps.type not in TYPES:
        raise HTTPException(400, "Type de prestation inconnu.")
    ch = db.get("chambres", corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    resa_id = corps.reservation_id
    if not resa_id:
        r = db.un("reservations", {"chambre_id": ch["id"], "statut": "arrivee"})
        resa_id = r["id"] if r else None
    assigne = db.get("utilisateurs", corps.assigne_id) if corps.assigne_id else None
    s = creer_service(ch, corps.type, corps.date_prevue or date.today(), resa_id, assigne, corps.notes, corps.lignes or None)
    return s_service(s, u)


@router.put("/services/{sid}")
def modifier(sid: int, corps: ServiceIn, u: dict = Depends(exiger("services", True))):
    """Met à jour la fiche : lignes (inventaire, pièces repassées…), notes, agent affecté, date."""
    s = _charger(sid)
    _acces(s, u)
    if s["statut"] in ("termine", "annule") and u["role"] not in ("super_admin", "admin", "gerant"):
        raise HTTPException(409, "Prestation terminée : seule la direction peut la corriger.")
    champs = {"lignes": corps.lignes, "notes": corps.notes, "montant": calculer_montant(s["type"], corps.lignes)}
    if corps.date_prevue:
        champs["date_prevue"] = corps.date_prevue.isoformat()
    if corps.assigne_id is not None and u["role"] not in ("agent_etage", "maintenance"):
        champs["assigne_id"] = corps.assigne_id or None
    db.maj("services", sid, champs)
    s.update(champs)
    return s_service(s, u)


@router.post("/services/{sid}/demarrer")
def demarrer(sid: int, u: dict = Depends(exiger("services", True))):
    """Démarre la prestation (heure de début enregistrée)."""
    s = _charger(sid)
    _acces(s, u)
    if s["statut"] != "a_faire":
        raise HTTPException(409, "Cette prestation est déjà démarrée ou terminée.")
    champs = {"statut": "en_cours", "debut_at": db.maintenant()}
    if s.get("assigne_id") is None and u["role"] in ("agent_etage", "maintenance"):
        champs["assigne_id"] = u["id"]
    db.maj("services", sid, champs)
    s.update(champs)
    return s_service(s, u)


@router.post("/services/{sid}/terminer")
def terminer(sid: int, u: dict = Depends(exiger("services", True))):
    """Termine la prestation. Ménage / maintenance terminés : la chambre redevient libre s'il ne reste rien à faire."""
    s = _charger(sid)
    _acces(s, u)
    if s["statut"] in ("termine", "annule"):
        raise HTTPException(409, "Prestation déjà terminée ou annulée.")
    fin = db.maintenant()
    champs = {"statut": "termine", "fin_at": fin, "debut_at": s.get("debut_at") or fin,
              "montant": calculer_montant(s["type"], s.get("lignes") or [])}
    db.maj("services", sid, champs)
    s.update(champs)
    ch = db.get("chambres", s["chambre_id"])
    if s["type"] in ("menage", "maintenance") and ch and ch["statut"] in ("nettoyage", "maintenance"):
        reste = db.compter("services", {"chambre_id": ch["id"], "_id": {"$ne": sid}, "type": {"$in": ["menage", "maintenance"]},
                                        "statut": {"$in": ["a_faire", "en_cours"]}})
        if not reste:
            db.maj("chambres", ch["id"], {"statut": "libre"})
    return s_service(s, u)


@router.post("/services/{sid}/annuler")
def annuler(sid: int, u: dict = Depends(exiger("services", True))):
    """Annule la prestation."""
    s = _charger(sid)
    _acces(s, u)
    if s.get("facture_id"):
        raise HTTPException(409, "Prestation déjà facturée : impossible de l'annuler.")
    db.maj("services", sid, {"statut": "annule"})
    s["statut"] = "annule"
    return s_service(s, u)
