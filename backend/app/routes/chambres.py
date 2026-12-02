"""Chambres et appartements : catalogue, statuts, photos, disponibilité (collection MongoDB `chambres`)."""
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import cache, db, fichiers, tarifs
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
def commodites(u: dict = Depends(exiger("chambres"))):
    """Catalogue des commodités (pour le formulaire de chambre), triées par catégorie puis libellé."""
    lignes = db.liste("commodites", None, [("categorie", db.ASC), ("libelle", db.ASC)])
    return [{"code": c["code"], "libelle": c["libelle"], "categorie": c["categorie"], "icone": c.get("icone", "check"),
             "standard": c.get("standard", False)} for c in lignes]


def _sejours_en_cours(ids: list[int]) -> dict:
    """Séjours en cours (statut « arrivée ») des chambres données : {chambre_id: réservation}, lus en une seule requête."""
    if not ids:
        return {}
    return {r["chambre_id"]: r for r in db.liste("reservations", {"chambre_id": {"$in": ids}, "statut": "arrivee"})}


def _avec_sejour(c: dict, sejours: dict | None = None) -> dict:
    """Chambre + séjour en cours (code de réservation et date de départ, sans identité)."""
    d = s_chambre(c)
    sejours = _sejours_en_cours([c["id"]]) if sejours is None else sejours
    r = sejours.get(c["id"])
    d["sejour_actuel"] = {"code": r["code"], "depart": r["date_depart"]} if r else None
    return d


@router.get("/chambres")
def liste(type: str | None = None, statut: str | None = None, q: str | None = None, inactives: bool = False,
          u: dict = Depends(exiger("chambres"))):
    """Liste des chambres avec filtres (type, statut, texte libre)."""
    f: dict = {}
    if not inactives:
        f["actif"] = True
    if type:
        f["type"] = type
    if statut:
        f["statut"] = statut
    if q:
        # Texte libre : contenu dans le nom, le numéro ou la catégorie (sans tenir compte de la casse)
        rx = db.regex(q)
        f["$or"] = [{"nom": rx}, {"numero": rx}, {"categorie": rx}]
    chambres = db.liste("chambres", f, [("numero", db.ASC)])
    sejours = _sejours_en_cours([c["id"] for c in chambres])  # un seul appel pour toutes les chambres
    return [_avec_sejour(c, sejours) for c in chambres]


@router.get("/chambres/disponibilite")
def disponibilite(arrivee: date, depart: date, type_sejour: str = "nuit", type: str | None = None,
                  personnes: int | None = None, u: dict = Depends(exiger("chambres"))):
    """Chambres libres sur la période, avec le prix du séjour pour le type choisi."""
    err = tarifs.verifier_dates(arrivee, depart, type_sejour)
    if err:
        raise HTTPException(400, err)
    tarifs.expirer_options()
    return [{**s_chambre(c), "prix_sejour": tarifs.prix_sejour(c, type_sejour, arrivee, depart),
             "periodes": tarifs.nb_periodes(type_sejour, arrivee, depart)}
            for c in tarifs.chambres_libres(arrivee, depart, type, personnes)]


def _donnees(corps: ChambreIn) -> dict:
    """Valide et prépare les champs : la ventilation (standard) est toujours incluse."""
    if corps.type not in ("chambre", "appartement"):
        raise HTTPException(400, "Type : chambre ou appartement.")
    connues = {c["code"]: c.get("standard", False) for c in db.liste("commodites")}
    inconnues = [c for c in corps.commodites if c not in connues]
    if inconnues:
        raise HTTPException(400, f"Commodité inconnue : {inconnues[0]}")
    codes = list(dict.fromkeys([k for k, std in connues.items() if std] + corps.commodites))
    d = corps.model_dump()
    d["commodites"] = codes
    return d


@router.post("/chambres")
def creer(corps: ChambreIn, u: dict = Depends(exiger("chambres", True))):
    """Crée une chambre ou un appartement."""
    if db.existe("chambres", {"numero": corps.numero}):
        raise HTTPException(409, "Ce numéro de chambre existe déjà.")
    doc = _donnees(corps)
    doc.update({"statut": "libre", "photos": [], "style": db.compter("chambres"), "is_test": False})
    c = db.inserer("chambres", doc)
    cache.vider("public")
    return _avec_sejour(c)


@router.put("/chambres/{cid}")
def modifier(cid: int, corps: ChambreIn, u: dict = Depends(exiger("chambres", True))):
    """Modifie une chambre (le statut se change par la route dédiée)."""
    c = db.get("chambres", cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    if db.existe("chambres", {"numero": corps.numero, "_id": {"$ne": cid}}):
        raise HTTPException(409, "Ce numéro de chambre existe déjà.")
    champs = _donnees(corps)
    db.maj("chambres", cid, champs)
    cache.vider("public")
    c.update(champs)
    return _avec_sejour(c)


class StatutIn(BaseModel):
    statut: str


@router.patch("/chambres/{cid}/statut")
def changer_statut(cid: int, corps: StatutIn, u: dict = Depends(exiger("services", True))):
    """Change l'état d'une chambre (libre, nettoyage, maintenance, hors service). « Occupée » vient de l'arrivée du client."""
    c = db.get("chambres", cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    if corps.statut not in STATUTS or corps.statut == "occupee":
        raise HTTPException(400, "Statut non modifiable ici (l'occupation vient de l'arrivée du client).")
    if db.existe("reservations", {"chambre_id": cid, "statut": "arrivee"}):
        raise HTTPException(409, "Un client séjourne dans cette chambre : faites d'abord son départ.")
    db.maj("chambres", cid, {"statut": corps.statut})
    cache.vider("public")
    c["statut"] = corps.statut
    return _avec_sejour(c)


@router.post("/chambres/{cid}/photos")
async def ajouter_photo(cid: int, fichier: UploadFile = File(...), u: dict = Depends(exiger("chambres", True))):
    """Ajoute une vraie photo (JPG, PNG, WebP) à la chambre ; sans photo, une illustration est affichée."""
    c = db.get("chambres", cid)
    if not c:
        raise HTTPException(404, "Chambre introuvable.")
    f = await fichiers.enregistrer(fichier, fichiers.IMAGES)
    c["photos"] = [*(c.get("photos") or []), f["url"]]
    db.maj("chambres", cid, {"photos": c["photos"]})
    cache.vider("public")
    return _avec_sejour(c)


@router.delete("/chambres/{cid}/photos/{index}")
def retirer_photo(cid: int, index: int, u: dict = Depends(exiger("chambres", True))):
    """Retire la photo n° `index` de la chambre."""
    c = db.get("chambres", cid)
    if not c or index < 0 or index >= len(c.get("photos") or []):
        raise HTTPException(404, "Photo introuvable.")
    photos = list(c["photos"])
    fichiers.supprimer(photos.pop(index))
    cache.vider("public")
    db.maj("chambres", cid, {"photos": photos})
    c["photos"] = photos
    return _avec_sejour(c)
