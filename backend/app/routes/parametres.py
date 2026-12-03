"""Paramètres de l'établissement, catalogues (commodités, articles du mini-bar), nouveautés, journal d'audit."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import lot
from nouveautes import NOUVEAUTES
from .. import db, modes, reglages, security
from ..anonymisation import nom_personnel
from ..db import Cache
from ..security import ROLES, exiger
from ..serial import iso
from .auth import audit

router = APIRouter(prefix="/api", tags=["parametres"])

# Réglages modifiables et leur type attendu
CHAMPS_TEXTE = ["hotel_nom", "hotel_slogan", "hotel_adresse", "hotel_telephone", "hotel_email", "hotel_description",
                "devise", "heure_arrivee", "heure_depart", "hotel_ifu", "hotel_rccm", "hotel_categorie", "facture_pied", "tv_modele_wa", "tv_modele_langue"]
CHAMPS_ENTIERS = {"tva_taux": (0, 40), "acompte_pourcentage": (0, 100), "delai_option_heures": (1, 720)}
MODES_EN_LIGNE = {"orange_money", "moov_money", "wave", "carte"}


def _valider_taxes(val) -> list[dict]:
    """Contrôle la liste des taxes (8 au plus) : nom, mode de calcul, valeur positive, actif. Retourne la liste nettoyée."""
    from ..tarifs import TYPES_TAXE
    if not isinstance(val, list) or len(val) > 8:
        raise HTTPException(400, "Liste de taxes invalide (8 taxes au plus).")
    res = []
    for i, t in enumerate(val):
        nom = str(t.get("nom", "")).strip()[:60]
        v = t.get("valeur")
        if not nom or t.get("type") not in TYPES_TAXE or isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0:
            raise HTTPException(400, f"Taxe n° {i + 1} invalide : nom, mode de calcul et valeur positive obligatoires.")
        if t["type"] == "pourcentage" and v > 100:
            raise HTTPException(400, f"« {nom} » : un pourcentage ne dépasse pas 100.")
        if v > 10_000_000:
            raise HTTPException(400, f"« {nom} » : valeur trop grande.")
        res.append({"code": re.sub(r"[^a-z0-9]+", "_", nom.lower())[:30] or f"taxe{i}", "nom": nom, "type": t["type"], "valeur": v, "actif": bool(t.get("actif", True))})
    return res


@router.get("/parametres")
def lire(u: dict = Depends(exiger("parametres"))):
    """Tous les réglages (lecture pour tout le personnel)."""
    return reglages.tout()


@router.get("/modes")
def catalogue_modes(u: dict = Depends(exiger("parametres"))):
    """Mode courant et état de chaque module (actif ou non, mode minimal, sélection personnalisée du super-administrateur)."""
    return modes.catalogue()


@router.put("/parametres")
def ecrire(corps: dict, u: dict = Depends(exiger("parametres", True))):
    """Enregistre les réglages fournis après validation (administrateur / super-administrateur)."""
    for cle, val in corps.items():
        if cle in CHAMPS_TEXTE:
            if not isinstance(val, str) or len(val) > 400:
                raise HTTPException(400, f"Valeur invalide pour « {cle} ».")
            if cle in ("heure_arrivee", "heure_depart") and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", val):
                raise HTTPException(400, "Heure au format HH:MM.")
            reglages.ecrire(cle, val.strip())
        elif cle in CHAMPS_ENTIERS:
            lo, hi = CHAMPS_ENTIERS[cle]
            if not isinstance(val, int) or isinstance(val, bool) or not lo <= val <= hi:
                raise HTTPException(400, f"« {cle} » doit être un entier entre {lo} et {hi}.")
            reglages.ecrire(cle, val)
        elif cle == "taxes":
            reglages.ecrire("taxes", _valider_taxes(val))
        elif cle == "impression_format":
            if val not in ("A4", "A5", "ticket80", "ticket58"):
                raise HTTPException(400, "Format d'impression : A4, A5, ticket80 ou ticket58.")
            reglages.ecrire("impression_format", val)
        elif cle == "roles_identites_visibles":
            # Les rôles de la direction voient toujours les identités ; l'administrateur peut en ajouter d'autres
            if not isinstance(val, list) or any(r not in ROLES for r in val):
                raise HTTPException(400, "Liste de rôles invalide.")
            val = sorted(set(val) | set(security.IDENTITES_PAR_DEFAUT))
            reglages.ecrire(cle, val)
            security.ROLES_IDENTITES.clear()
            security.ROLES_IDENTITES.update(val)
        elif cle == "mode_fonctionnement":
            # Le mode de fonctionnement (Basic / PRO / Business) ne se change que par le super-administrateur
            if u["role"] != "super_admin":
                raise HTTPException(403, "Seul le super-administrateur peut changer le mode de fonctionnement.")
            if val not in modes.MODES:
                raise HTTPException(400, "Mode : basic, pro ou business.")
            reglages.ecrire(cle, val)
        elif cle == "modules_accordes":
            # Modules accordés selon la souscription : liste de fonctions connues, ou null pour revenir aux modules du mode
            if u["role"] != "super_admin":
                raise HTTPException(403, "Seul le super-administrateur peut accorder les modules.")
            if val is not None and (not isinstance(val, list) or any(f not in modes.FONCTIONS for f in val)):
                raise HTTPException(400, "Liste de modules invalide.")
            reglages.ecrire(cle, sorted(set(val)) if val is not None else None)
        elif cle == "responsable_nom":
            if not isinstance(val, str) or len(val) > 120:
                raise HTTPException(400, "Nom du responsable invalide.")
            reglages.ecrire(cle, val.strip())
        elif cle == "responsable_whatsapp":
            # Numéro au format international (chiffres, +, espaces) ; vide = aucune notification
            if not isinstance(val, str) or (val.strip() and not re.fullmatch(r"\+?[0-9 ().-]{8,20}", val.strip())):
                raise HTTPException(400, "Numéro WhatsApp du responsable invalide (format international, ex. +226 70 12 34 56).")
            reglages.ecrire(cle, val.strip())
        elif cle == "paiement_modes_en_ligne":
            if not isinstance(val, list) or not val or any(m not in MODES_EN_LIGNE for m in val):
                raise HTTPException(400, "Modes de paiement en ligne invalides.")
            reglages.ecrire(cle, val)
        else:
            raise HTTPException(400, f"Réglage inconnu : {cle}")
    audit(u["id"], "parametres_modifies", ", ".join(corps)[:250])
    return reglages.tout()


@router.get("/parametres/nouveautes")
def nouveautes(u: dict = Depends(exiger("parametres"))):
    """Carte « Nouveautés » : une entrée par lot déployé ; version et lot courants (règles 1, 2 et 5)."""
    return {"version": lot.VERSION, "lot": lot.LOT, "lot_libelle": lot.LOT_LIBELLE, "deploye_le": lot.DEPLOYE_LE,
            "nouveautes": sorted(NOUVEAUTES, key=lambda n: -n["lot"])}


# ------------------------------------------------------------------ mini-bar
class ArticleIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    categorie: str = "Boissons"
    prix: int = Field(ge=0)
    dotation: int = Field(2, ge=0, le=50)
    actif: bool = True


def _art(a: dict) -> dict:
    """Article du mini-bar tel que renvoyé par l'API."""
    return {"id": a["id"], "nom": a["nom"], "categorie": a.get("categorie", ""), "prix": a.get("prix", 0),
            "dotation": a.get("dotation", 0), "actif": a.get("actif", True)}


@router.get("/minibar/articles")
def articles(u: dict = Depends(exiger("parametres"))):
    """Catalogue du mini-bar (prix et dotation standard)."""
    return [_art(a) for a in db.liste("articles_minibar", None, [("categorie", db.ASC), ("nom", db.ASC)])]


@router.post("/minibar/articles")
def creer_article(corps: ArticleIn, u: dict = Depends(exiger("parametres", True))):
    """Ajoute un article au mini-bar."""
    return _art(db.inserer("articles_minibar", corps.model_dump()))


@router.put("/minibar/articles/{aid}")
def modifier_article(aid: int, corps: ArticleIn, u: dict = Depends(exiger("parametres", True))):
    """Modifie un article (prix, dotation, actif)."""
    if not db.get("articles_minibar", aid):
        raise HTTPException(404, "Article introuvable.")
    db.maj("articles_minibar", aid, corps.model_dump())
    return _art(db.get("articles_minibar", aid))


# ------------------------------------------------------------------ commodités
class CommoditeIn(BaseModel):
    libelle: str = Field(min_length=2, max_length=80)
    categorie: str = "Équipements"
    icone: str = "check"


@router.post("/commodites")
def creer_commodite(corps: CommoditeIn, u: dict = Depends(exiger("parametres", True))):
    """Ajoute une commodité personnalisée au catalogue."""
    code = re.sub(r"[^a-z0-9]+", "_", corps.libelle.lower().encode("ascii", "ignore").decode()).strip("_")[:38] or "commodite"
    if db.existe("commodites", {"code": code}):
        raise HTTPException(409, "Cette commodité existe déjà.")
    c = db.inserer("commodites", {"code": code, "libelle": corps.libelle, "categorie": corps.categorie,
                                  "icone": corps.icone[:40], "standard": False})
    return {"code": c["code"], "libelle": c["libelle"], "categorie": c["categorie"], "icone": c["icone"], "standard": False}


@router.delete("/commodites/{code}")
def supprimer_commodite(code: str, u: dict = Depends(exiger("parametres", True))):
    """Supprime une commodité (jamais la commodité standard) et la retire des chambres."""
    c = db.un("commodites", {"code": code})
    if not c:
        raise HTTPException(404, "Commodité introuvable.")
    if c.get("standard"):
        raise HTTPException(409, "La ventilation est standard dans toutes les chambres : elle ne peut pas être supprimée.")
    # Retire le code de la liste des commodités de chaque chambre qui l'avait
    db.col("chambres").update_many({"commodites": code}, {"$pull": {"commodites": code}})
    db.supprimer("commodites", {"_id": c["id"]})
    return {"ok": True}


@router.get("/audit")
def audit_liste(limite: int = 200, u: dict = Depends(exiger("utilisateurs"))):
    """Journal des actions sensibles (identités anonymisées selon le rôle)."""
    lignes = db.liste("audit", None, [("_id", db.DESC)], min(limite, 1000))
    cache = Cache()
    cache.charger("utilisateurs", [a.get("utilisateur_id") for a in lignes])
    return [{"id": a["id"], "quand": iso(a["cree_le"]), "action": a["action"], "detail": a.get("detail", ""),
             "agent": nom_personnel(cache.get("utilisateurs", a.get("utilisateur_id")), u) if a.get("utilisateur_id") else None}
            for a in lignes]
