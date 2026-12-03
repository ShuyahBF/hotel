"""Menu du jour : composé par la restauration / la direction, publié sur une page publique /menu (lien à partager par WhatsApp ou à afficher en QR)."""
import os
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import db, reglages, whatsapp
from ..security import exiger
from ..serial import iso
from .auth import audit

router = APIRouter(prefix="/api", tags=["menus"])

CATEGORIES = {"entree": "Entrées", "plat": "Plats", "dessert": "Desserts", "boisson": "Boissons", "specialite": "Spécialité du jour"}


class PlatIn(BaseModel):
    categorie: str
    nom: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=240)
    prix: int = Field(0, ge=0, le=1_000_000)  # FCFA (0 = prix non affiché)
    disponible: bool = True


class MenuIn(BaseModel):
    titre: str = Field("Menu du jour", max_length=80)
    note: str = Field("", max_length=300)  # ex. « Service de 12 h à 15 h »
    plats: list[PlatIn] = Field(default_factory=list, max_length=60)
    publie: bool = True


def _adresse() -> str:
    base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    return f"{base}/menu"


def _forme(m: dict | None) -> dict | None:
    """Menu groupé par catégorie, prêt à afficher (plats indisponibles barrés côté site, jamais retirés ici)."""
    if not m:
        return None
    return {"date": m["date"], "titre": m["titre"], "note": m.get("note", ""), "publie": m.get("publie", True),
            "groupes": [{"categorie": k, "libelle": v, "plats": [p for p in m["plats"] if p["categorie"] == k]} for k, v in CATEGORIES.items() if any(p["categorie"] == k for p in m["plats"])]}


@router.get("/public/menu")
def menu_public(request: Request, jour: date | None = None):
    """Menu publié du jour (ou d'un jour donné) : sans connexion."""
    m = db.un("menus", {"date": (jour or date.today()).isoformat(), "publie": True})
    return {"hotel": reglages.lire("hotel_nom"), "slogan": reglages.lire("hotel_slogan"), "devise": reglages.lire("devise"), "menu": _forme(m)}


@router.get("/menus")
def liste(u: dict = Depends(exiger("menu"))):
    """Menus des 60 derniers jours et à venir (récents d'abord) + adresse publique."""
    return {"adresse": _adresse(), "menus": [_forme(m) | {"nb_plats": len(m["plats"])} for m in db.liste("menus", {}, [("date", db.DESC)], 60)],
            "categories": [{"cle": k, "libelle": v} for k, v in CATEGORIES.items()]}


@router.put("/menus/{jour}")
def enregistrer(jour: date, corps: MenuIn, u: dict = Depends(exiger("menu", True))):
    """Crée ou remplace le menu d'un jour."""
    if any(p.categorie not in CATEGORIES for p in corps.plats):
        raise HTTPException(400, "Catégorie de plat inconnue.")
    doc = {"date": jour.isoformat(), "titre": corps.titre.strip() or "Menu du jour", "note": corps.note.strip(), "plats": [p.model_dump() for p in corps.plats],
           "publie": corps.publie, "maj_le": db.maintenant(), "maj_par_id": u["id"]}
    existant = db.un("menus", {"date": doc["date"]})
    if existant:
        db.maj("menus", existant["id"], doc)
    else:
        db.inserer("menus", {**doc, "cree_le": db.maintenant()})
    audit(u["id"], "menu_enregistre", doc["date"])
    return _forme(db.un("menus", {"date": doc["date"]}))


@router.delete("/menus/{jour}")
def supprimer(jour: date, u: dict = Depends(exiger("menu", True))):
    """Supprime le menu d'un jour."""
    db.supprimer("menus", {"date": jour.isoformat()})
    audit(u["id"], "menu_supprime", jour.isoformat())
    return {"ok": True}


@router.post("/menus/diffuser")
def diffuser(u: dict = Depends(exiger("menu", True))):
    """Envoie le lien du menu du jour par WhatsApp à tous les clients en séjour qui ont un numéro (confirmation demandée par le site)."""
    if not whatsapp.actif():
        raise HTTPException(409, "WhatsApp n'est pas actif : partagez le lien du menu autrement.")
    if not db.existe("menus", {"date": date.today().isoformat(), "publie": True}):
        raise HTTPException(409, "Aucun menu publié aujourd'hui.")
    envoyes = echecs = 0
    for r in db.liste("reservations", {"statut": "arrivee"}):
        tel = (db.get("clients", r["client_id"]).get("telephone") or "").strip()
        if not tel:
            continue
        try:
            whatsapp.envoyer_texte(tel, f"🍽️ Le menu du jour de {reglages.lire('hotel_nom')} est disponible : {_adresse()}")
            envoyes += 1
        except Exception:  # noqa: BLE001
            echecs += 1
    audit(u["id"], "menu_diffuse", f"{envoyes} envoyés, {echecs} échecs")
    return {"envoyes": envoyes, "echecs": echecs}
