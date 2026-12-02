"""Chambres et appartements : catalogue, statuts, photos, disponibilité."""
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import fichiers, tarifs
from ..db import get_db
from ..models import Chambre, Commodite, Reservation, Utilisateur
from ..security import exiger
from ..serial import s_chambre

router = APIRouter(prefix="/api", tags=["chambres"])

STATUTS = ("libre", "occupee", "nettoyage", "maintenance", "hors_service")


class ChambreIn(BaseModel):
    numero: str = Field(min_length=1, max_length=20)
    nom: str
    type: str = "chambre"
    categorie: str = "Standard"
    meuble: bool = True
    etage: int = 0
    capacite: int = Field(2, ge=1, le=20)
    nb_lits: int = Field(1, ge=1, le=20)
    nb_pieces: int = Field(1, ge=1, le=20)
    superficie: int = Field(20, ge=5, le=1000)
    tarif_nuit: int = Field(0, ge=0)
    tarif_semaine: int = Field(0, ge=0)
    tarif_mois: int = Field(0, ge=0)
    description: str = ""
    commodites: list[str] = []
    actif: bool = True


@router.get("/commodites")
def commodites(u: Utilisateur = Depends(exiger("chambres")), db: Session = Depends(get_db)):
    """Catalogue des commodités (pour le formulaire de chambre)."""
    return [{"code": c.code, "libelle": c.libelle, "categorie": c.categorie, "icone": c.icone, "standard": c.standard}
            for c in db.query(Commodite).order_by(Commodite.categorie, Commodite.libelle)]


def _avec_sejour(db: Session, c: Chambre) -> dict:
    """Chambre + séjour en cours (code de réservation et date de départ, sans identité)."""
    d = s_chambre(c)
    r = db.query(Reservation).filter(Reservation.chambre_id == c.id, Reservation.statut == "arrivee").first()
    d["sejour_actuel"] = {"code": r.code, "depart": r.date_depart.isoformat()} if r else None
    return d


@router.get("/chambres")
def liste(type: str | None = None, statut: str | None = None, q: str | None = None, inactives: bool = False,
          u: Utilisateur = Depends(exiger("chambres")), db: Session = Depends(get_db)):
    """Liste des chambres avec filtres (type, statut, texte libre)."""
    req = db.query(Chambre).order_by(Chambre.numero)
    if not inactives:
        req = req.filter(Chambre.actif.is_(True))
    if type:
        req = req.filter(Chambre.type == type)
    if statut:
        req = req.filter(Chambre.statut == statut)
    if q:
        req = req.filter(func.lower(Chambre.nom + " " + Chambre.numero + " " + Chambre.categorie).contains(q.lower()))
    return [_avec_sejour(db, c) for c in req]


@router.get("/chambres/disponibilite")
def disponibilite(arrivee: date, depart: date, type_sejour: str = "nuit", type: str | None = None,
                  personnes: int | None = None, u: Utilisateur = Depends(exiger("chambres")),
                  db: Session = Depends(get_db)):
    """Chambres libres sur la période, avec le prix du séjour pour le type choisi."""
    err = tarifs.verifier_dates(arrivee, depart, type_sejour)
    if err:
        raise HTTPException(400, err)
    tarifs.expirer_options(db)
    return [{**s_chambre(c), "prix_sejour": tarifs.prix_sejour(c, type_sejour, arrivee, depart),
             "periodes": tarifs.nb_periodes(type_sejour, arrivee, depart)}
            for c in tarifs.chambres_libres(db, arrivee, depart, type, personnes)]


@router.post("/chambres")
def creer(corps: ChambreIn, u: Utilisateur = Depends(exiger("chambres", True)), db: Session = Depends(get_db)):
    """Crée une chambre ou un appartement."""
    if db.query(Chambre).filter(Chambre.numero == corps.numero).first():
        raise HTTPException(409, "Ce numéro de chambre existe déjà.")
    c = Chambre(**_donnees(corps, db), style=db.query(func.count(Chambre.id)).scalar() or 0)
    db.add(c)
    db.commit()
    return _avec_sejour(db, c)


def _donnees(corps: ChambreIn, db: Session) -> dict:
    """Valide et prépare les champs : la ventilation (standard) est toujours incluse."""
    if corps.type not in ("chambre", "appartement"):
        raise HTTPException(400, "Type : chambre ou appartement.")
    connues = {c.code: c.standard for c in db.query(Commodite)}
    inconnues = [c for c in corps.commodites if c not in connues]
    if inconnues:
        raise HTTPException(400, f"Commodité inconnue : {inconnues[0]}")
    codes = list(dict.fromkeys([k for k, std in connues.items() if std] + corps.commodites))
    d = corps.model_dump()
    d["commodites"] = codes
    return d


@router.put("/chambres/{cid}")
def modifier(cid: int, corps: ChambreIn, u: Utilisateur = Depends(exiger("chambres", True)), db: Session = Depends(get_db)):
    """Modifie une chambre (le statut se change par la route dédiée)."""
    c = db.get(Chambre, cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    if db.query(Chambre).filter(Chambre.numero == corps.numero, Chambre.id != cid).first():
        raise HTTPException(409, "Ce numéro de chambre existe déjà.")
    for k, v in _donnees(corps, db).items():
        setattr(c, k, v)
    db.commit()
    return _avec_sejour(db, c)


class StatutIn(BaseModel):
    statut: str


@router.patch("/chambres/{cid}/statut")
def changer_statut(cid: int, corps: StatutIn, u: Utilisateur = Depends(exiger("services", True)),
                   db: Session = Depends(get_db)):
    """Change l'état d'une chambre (libre, nettoyage, maintenance, hors service). « Occupée » vient de l'arrivée du client."""
    c = db.get(Chambre, cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    if corps.statut not in STATUTS or corps.statut == "occupee":
        raise HTTPException(400, "Statut non modifiable ici (l'occupation vient de l'arrivée du client).")
    if db.query(Reservation).filter(Reservation.chambre_id == cid, Reservation.statut == "arrivee").first():
        raise HTTPException(409, "Un client séjourne dans cette chambre : faites d'abord son départ.")
    c.statut = corps.statut
    db.commit()
    return _avec_sejour(db, c)


@router.post("/chambres/{cid}/photos")
async def ajouter_photo(cid: int, fichier: UploadFile = File(...), u: Utilisateur = Depends(exiger("chambres", True)),
                        db: Session = Depends(get_db)):
    """Ajoute une vraie photo (JPG, PNG, WebP) à la chambre ; sans photo, une illustration est affichée."""
    c = db.get(Chambre, cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    f = await fichiers.enregistrer(fichier, fichiers.IMAGES)
    c.photos = [*(c.photos or []), f["url"]]
    db.commit()
    return _avec_sejour(db, c)


@router.delete("/chambres/{cid}/photos/{index}")
def retirer_photo(cid: int, index: int, u: Utilisateur = Depends(exiger("chambres", True)), db: Session = Depends(get_db)):
    """Retire la photo n° `index` de la chambre."""
    c = db.get(Chambre, cid)
    if not c or index < 0 or index >= len(c.photos or []):
        raise HTTPException(404, "Photo introuvable.")
    photos = list(c.photos)
    photos.pop(index)
    c.photos = photos
    db.commit()
    return _avec_sejour(db, c)
