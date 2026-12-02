"""Fiches de service de chambre : ménage, repassage, inventaire mini-bar, blanchisserie, maintenance…

Chaque prestation porte le nom du personnel affecté (anonymisé selon le rôle de celui qui consulte)."""
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import ArticleMinibar, Chambre, Planning, Reservation, ServiceChambre, Utilisateur
from ..security import exiger
from ..serial import s_service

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


def choisir_agent(db: Session, roles: list[str], jour: date) -> Utilisateur | None:
    """Affectation automatique : l'agent actif (hors repos du planning) qui a le moins de prestations ce jour-là."""
    repos = {p.utilisateur_id for p in db.query(Planning).filter(Planning.jour == jour, Planning.equipe == "repos")}
    agents = [a for a in db.query(Utilisateur).filter(Utilisateur.role.in_(roles), Utilisateur.actif.is_(True)) if a.id not in repos]
    if not agents:
        return None
    charge = dict(db.query(ServiceChambre.assigne_id, func.count(ServiceChambre.id)).filter(
        ServiceChambre.date_prevue == jour, ServiceChambre.statut.in_(("a_faire", "en_cours"))
    ).group_by(ServiceChambre.assigne_id).all())
    return min(agents, key=lambda a: (charge.get(a.id, 0), a.id))


def lignes_minibar_initiales(db: Session) -> list[dict]:
    """Dotation standard du mini-bar : une ligne par article actif, quantité avant = dotation."""
    return [{"article_id": a.id, "article": a.nom, "qte_avant": a.dotation, "qte_apres": a.dotation, "prix": a.prix}
            for a in db.query(ArticleMinibar).filter(ArticleMinibar.actif.is_(True)).order_by(ArticleMinibar.id)]


def calculer_montant(type_service: str, lignes: list[dict]) -> int:
    """Montant à facturer : consommation du mini-bar (avant − après) × prix ; autres : quantité × prix unitaire."""
    if type_service == "minibar":
        return sum(max(0, int(l.get("qte_avant", 0)) - int(l.get("qte_apres", 0))) * int(l.get("prix", 0)) for l in lignes)
    return sum(int(l.get("quantite", 1)) * int(l.get("pu", 0)) for l in lignes)


def creer_service(db: Session, chambre: Chambre, type_service: str, jour: date, reservation_id: int | None = None,
                  assigne: Utilisateur | None = None, notes: str = "", lignes: list[dict] | None = None,
                  is_test: bool = False) -> ServiceChambre:
    """Crée une fiche de service (affectation automatique si aucun agent n'est donné). N'enregistre pas (pas de commit)."""
    if assigne is None:
        assigne = choisir_agent(db, ROLE_PAR_TYPE.get(type_service, ROLES_ETAGE), jour)
    if lignes is None:
        lignes = lignes_minibar_initiales(db) if type_service == "minibar" else []
    s = ServiceChambre(chambre_id=chambre.id, reservation_id=reservation_id, type=type_service, date_prevue=jour,
                       assigne_id=assigne.id if assigne else None, notes=notes, lignes=lignes,
                       montant=calculer_montant(type_service, lignes), is_test=is_test)
    db.add(s)
    return s


def _acces(s: ServiceChambre, u: Utilisateur) -> None:
    """Un agent d'étage / technicien ne modifie que ses propres prestations."""
    if u.role in ("agent_etage", "maintenance") and s.assigne_id != u.id:
        raise HTTPException(403, "Cette prestation est affectée à un autre membre du personnel.")


@router.get("/services/types")
def types(u: Utilisateur = Depends(exiger("services"))):
    """Types de prestations disponibles."""
    return [{"code": k, "libelle": v} for k, v in TYPES.items()]


@router.get("/services/minibar/dotation")
def dotation(u: Utilisateur = Depends(exiger("services")), db: Session = Depends(get_db)):
    """Lignes de départ d'une fiche d'inventaire mini-bar."""
    return lignes_minibar_initiales(db)


@router.get("/services")
def liste(statut: str | None = None, type: str | None = None, chambre_id: int | None = None, jour: date | None = None,
          mes: bool = False, u: Utilisateur = Depends(exiger("services")), db: Session = Depends(get_db)):
    """Liste des prestations. Les agents d'étage et techniciens ne voient que les leurs."""
    q = db.query(ServiceChambre).order_by(ServiceChambre.date_prevue.desc(), ServiceChambre.id.desc())
    if mes or u.role in ("agent_etage", "maintenance"):
        q = q.filter(ServiceChambre.assigne_id == u.id)
    if statut:
        q = q.filter(ServiceChambre.statut == statut)
    if type:
        q = q.filter(ServiceChambre.type == type)
    if chambre_id:
        q = q.filter(ServiceChambre.chambre_id == chambre_id)
    if jour:
        q = q.filter(ServiceChambre.date_prevue == jour)
    return [s_service(db, s, u) for s in q.limit(600)]


@router.post("/services")
def creer(corps: ServiceIn, u: Utilisateur = Depends(exiger("services", True)), db: Session = Depends(get_db)):
    """Crée une fiche de service (rattachée au séjour en cours de la chambre si elle est occupée)."""
    if corps.type not in TYPES:
        raise HTTPException(400, "Type de prestation inconnu.")
    ch = db.get(Chambre, corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    resa_id = corps.reservation_id
    if not resa_id:
        r = db.query(Reservation).filter(Reservation.chambre_id == ch.id, Reservation.statut == "arrivee").first()
        resa_id = r.id if r else None
    assigne = db.get(Utilisateur, corps.assigne_id) if corps.assigne_id else None
    s = creer_service(db, ch, corps.type, corps.date_prevue or date.today(), resa_id, assigne, corps.notes,
                      corps.lignes or None)
    db.commit()
    return s_service(db, s, u)


@router.put("/services/{sid}")
def modifier(sid: int, corps: ServiceIn, u: Utilisateur = Depends(exiger("services", True)), db: Session = Depends(get_db)):
    """Met à jour la fiche : lignes (inventaire, pièces repassées…), notes, agent affecté, date."""
    s = db.get(ServiceChambre, sid)
    if not s:
        raise HTTPException(404, "Prestation introuvable.")
    _acces(s, u)
    if s.statut in ("termine", "annule") and u.role not in ("super_admin", "admin", "gerant"):
        raise HTTPException(409, "Prestation terminée : seule la direction peut la corriger.")
    s.lignes = corps.lignes
    s.notes = corps.notes
    s.montant = calculer_montant(s.type, corps.lignes)
    if corps.date_prevue:
        s.date_prevue = corps.date_prevue
    if corps.assigne_id is not None and u.role not in ("agent_etage", "maintenance"):
        s.assigne_id = corps.assigne_id or None
    db.commit()
    return s_service(db, s, u)


@router.post("/services/{sid}/demarrer")
def demarrer(sid: int, u: Utilisateur = Depends(exiger("services", True)), db: Session = Depends(get_db)):
    """Démarre la prestation (heure de début enregistrée)."""
    s = db.get(ServiceChambre, sid)
    if not s:
        raise HTTPException(404, "Prestation introuvable.")
    _acces(s, u)
    if s.statut != "a_faire":
        raise HTTPException(409, "Cette prestation est déjà démarrée ou terminée.")
    s.statut, s.debut_at = "en_cours", datetime.utcnow()
    if s.assigne_id is None and u.role in ("agent_etage", "maintenance"):
        s.assigne_id = u.id
    db.commit()
    return s_service(db, s, u)


@router.post("/services/{sid}/terminer")
def terminer(sid: int, u: Utilisateur = Depends(exiger("services", True)), db: Session = Depends(get_db)):
    """Termine la prestation. Ménage / maintenance terminés : la chambre redevient libre s'il ne reste rien à faire."""
    s = db.get(ServiceChambre, sid)
    if not s:
        raise HTTPException(404, "Prestation introuvable.")
    _acces(s, u)
    if s.statut in ("termine", "annule"):
        raise HTTPException(409, "Prestation déjà terminée ou annulée.")
    s.statut, s.fin_at = "termine", datetime.utcnow()
    s.debut_at = s.debut_at or s.fin_at
    s.montant = calculer_montant(s.type, s.lignes or [])
    ch = db.get(Chambre, s.chambre_id)
    if s.type in ("menage", "maintenance") and ch.statut in ("nettoyage", "maintenance"):
        reste = db.query(func.count(ServiceChambre.id)).filter(
            ServiceChambre.chambre_id == ch.id, ServiceChambre.id != s.id, ServiceChambre.type.in_(("menage", "maintenance")),
            ServiceChambre.statut.in_(("a_faire", "en_cours"))).scalar()
        if not reste:
            ch.statut = "libre"
    db.commit()
    return s_service(db, s, u)


@router.post("/services/{sid}/annuler")
def annuler(sid: int, u: Utilisateur = Depends(exiger("services", True)), db: Session = Depends(get_db)):
    """Annule la prestation."""
    s = db.get(ServiceChambre, sid)
    if not s:
        raise HTTPException(404, "Prestation introuvable.")
    _acces(s, u)
    if s.facture_id:
        raise HTTPException(409, "Prestation déjà facturée : impossible de l'annuler.")
    s.statut = "annule"
    db.commit()
    return s_service(db, s, u)
