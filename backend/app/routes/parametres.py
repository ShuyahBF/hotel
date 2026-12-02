"""Paramètres de l'établissement, catalogues (commodités, articles du mini-bar), nouveautés, journal d'audit."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import lot
from nouveautes import NOUVEAUTES
from .. import reglages, security
from ..anonymisation import nom_personnel
from ..db import get_db
from ..models import ArticleMinibar, Audit, Chambre, Commodite, Utilisateur
from ..security import ROLES, exiger
from ..serial import iso

router = APIRouter(prefix="/api", tags=["parametres"])

# Réglages modifiables et leur type attendu
CHAMPS_TEXTE = ["hotel_nom", "hotel_slogan", "hotel_adresse", "hotel_telephone", "hotel_email", "hotel_description",
                "devise", "heure_arrivee", "heure_depart"]
CHAMPS_ENTIERS = {"tva_taux": (0, 40), "taxe_sejour": (0, 100000), "acompte_pourcentage": (0, 100), "delai_option_heures": (1, 720)}
MODES_EN_LIGNE = {"orange_money", "moov_money", "wave", "carte"}


@router.get("/parametres")
def lire(u: Utilisateur = Depends(exiger("parametres")), db: Session = Depends(get_db)):
    """Tous les réglages (lecture pour tout le personnel)."""
    return reglages.tout(db)


@router.put("/parametres")
def ecrire(corps: dict, u: Utilisateur = Depends(exiger("parametres", True)), db: Session = Depends(get_db)):
    """Enregistre les réglages fournis après validation (administrateur / super-administrateur)."""
    for cle, val in corps.items():
        if cle in CHAMPS_TEXTE:
            if not isinstance(val, str) or len(val) > 400:
                raise HTTPException(400, f"Valeur invalide pour « {cle} ».")
            if cle in ("heure_arrivee", "heure_depart") and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", val):
                raise HTTPException(400, "Heure au format HH:MM.")
            reglages.ecrire(db, cle, val.strip())
        elif cle in CHAMPS_ENTIERS:
            lo, hi = CHAMPS_ENTIERS[cle]
            if not isinstance(val, int) or isinstance(val, bool) or not lo <= val <= hi:
                raise HTTPException(400, f"« {cle} » doit être un entier entre {lo} et {hi}.")
            reglages.ecrire(db, cle, val)
        elif cle == "roles_identites_visibles":
            # Les rôles de la direction voient toujours les identités ; l'administrateur peut en ajouter d'autres
            if not isinstance(val, list) or any(r not in ROLES for r in val):
                raise HTTPException(400, "Liste de rôles invalide.")
            val = sorted(set(val) | set(security.IDENTITES_PAR_DEFAUT))
            reglages.ecrire(db, cle, val)
            security.ROLES_IDENTITES.clear()
            security.ROLES_IDENTITES.update(val)
        elif cle == "paiement_modes_en_ligne":
            if not isinstance(val, list) or not val or any(m not in MODES_EN_LIGNE for m in val):
                raise HTTPException(400, "Modes de paiement en ligne invalides.")
            reglages.ecrire(db, cle, val)
        else:
            raise HTTPException(400, f"Réglage inconnu : {cle}")
    db.add(Audit(utilisateur_id=u.id, action="parametres_modifies", detail=", ".join(corps)[:250]))
    db.commit()
    return reglages.tout(db)


@router.get("/parametres/nouveautes")
def nouveautes(u: Utilisateur = Depends(exiger("parametres"))):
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


def _art(a: ArticleMinibar) -> dict:
    return {"id": a.id, "nom": a.nom, "categorie": a.categorie, "prix": a.prix, "dotation": a.dotation, "actif": a.actif}


@router.get("/minibar/articles")
def articles(u: Utilisateur = Depends(exiger("parametres")), db: Session = Depends(get_db)):
    """Catalogue du mini-bar (prix et dotation standard)."""
    return [_art(a) for a in db.query(ArticleMinibar).order_by(ArticleMinibar.categorie, ArticleMinibar.nom)]


@router.post("/minibar/articles")
def creer_article(corps: ArticleIn, u: Utilisateur = Depends(exiger("parametres", True)), db: Session = Depends(get_db)):
    """Ajoute un article au mini-bar."""
    a = ArticleMinibar(**corps.model_dump())
    db.add(a)
    db.commit()
    return _art(a)


@router.put("/minibar/articles/{aid}")
def modifier_article(aid: int, corps: ArticleIn, u: Utilisateur = Depends(exiger("parametres", True)), db: Session = Depends(get_db)):
    """Modifie un article (prix, dotation, actif)."""
    a = db.get(ArticleMinibar, aid)
    if not a:
        raise HTTPException(404, "Article introuvable.")
    for k, v in corps.model_dump().items():
        setattr(a, k, v)
    db.commit()
    return _art(a)


# ------------------------------------------------------------------ commodités
class CommoditeIn(BaseModel):
    libelle: str = Field(min_length=2, max_length=80)
    categorie: str = "Équipements"
    icone: str = "check"


@router.post("/commodites")
def creer_commodite(corps: CommoditeIn, u: Utilisateur = Depends(exiger("parametres", True)), db: Session = Depends(get_db)):
    """Ajoute une commodité personnalisée au catalogue."""
    code = re.sub(r"[^a-z0-9]+", "_", corps.libelle.lower().encode("ascii", "ignore").decode()).strip("_")[:38] or "commodite"
    if db.query(Commodite).filter(Commodite.code == code).first():
        raise HTTPException(409, "Cette commodité existe déjà.")
    c = Commodite(code=code, libelle=corps.libelle, categorie=corps.categorie, icone=corps.icone[:40])
    db.add(c)
    db.commit()
    return {"code": c.code, "libelle": c.libelle, "categorie": c.categorie, "icone": c.icone, "standard": False}


@router.delete("/commodites/{code}")
def supprimer_commodite(code: str, u: Utilisateur = Depends(exiger("parametres", True)), db: Session = Depends(get_db)):
    """Supprime une commodité (jamais la commodité standard) et la retire des chambres."""
    c = db.query(Commodite).filter(Commodite.code == code).first()
    if not c:
        raise HTTPException(404, "Commodité introuvable.")
    if c.standard:
        raise HTTPException(409, "La ventilation est standard dans toutes les chambres : elle ne peut pas être supprimée.")
    for ch in db.query(Chambre):
        if code in (ch.commodites or []):
            ch.commodites = [x for x in ch.commodites if x != code]
    db.delete(c)
    db.commit()
    return {"ok": True}


@router.get("/audit")
def audit(limite: int = 200, u: Utilisateur = Depends(exiger("utilisateurs")), db: Session = Depends(get_db)):
    """Journal des actions sensibles (identités anonymisées selon le rôle)."""
    res = []
    for a in db.query(Audit).order_by(Audit.id.desc()).limit(min(limite, 1000)):
        res.append({"id": a.id, "quand": iso(a.cree_le), "action": a.action, "detail": a.detail,
                    "agent": nom_personnel(db.get(Utilisateur, a.utilisateur_id), u) if a.utilisateur_id else None})
    return res
