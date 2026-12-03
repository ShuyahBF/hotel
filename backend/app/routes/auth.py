"""Connexion, profil de l'utilisateur connecté, version du site."""
import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

import lot
from .. import db, modes, reglages, security
from ..security import ROLES, droits_de, utilisateur_courant

router = APIRouter(prefix="/api", tags=["auth"])


class Connexion(BaseModel):
    email: str
    mot_de_passe: str


class ChangementMdp(BaseModel):
    actuel: str
    nouveau: str


def audit(utilisateur_id: int | None, action: str, detail: str = "") -> None:
    """Ajoute une ligne au journal des actions sensibles (collection `audit`)."""
    db.inserer("audit", {"utilisateur_id": utilisateur_id, "action": action, "detail": detail[:300], "cree_le": db.maintenant()})


def profil(u: dict) -> dict:
    """Profil envoyé au site après connexion : identité, rôle, droits par module, nom de l'hôtel."""
    return {
        "id": u["id"], "nom": u["nom"], "prenom": u.get("prenom", ""), "email": u["email"], "role": u["role"],
        "role_libelle": ROLES.get(u["role"], u["role"]), "poste": u.get("poste", ""),
        "droits": droits_de(u["role"]), "voit_identites": security.voit_identites(u),
        "hotel": reglages.lire("hotel_nom"), "devise": reglages.lire("devise"), "mode": modes.mode(),
    }


@router.post("/auth/connexion")
def connexion(corps: Connexion, request: Request):
    """Ouvre une session. Message d'erreur identique pour un e-mail inconnu ou un mauvais mot de passe."""
    email = corps.email.strip().lower()
    security.limiter(request, f"login:{email}", maxi=8, fenetre=600)
    u = db.un("utilisateurs", {"email": email})
    if not u or not u.get("actif") or not security.verifier(corps.mot_de_passe, u["mot_de_passe"]):
        audit(u["id"] if u else None, "connexion_refusee", email[:120])
        raise HTTPException(401, "E-mail ou mot de passe incorrect.")
    audit(u["id"], "connexion")
    return {"jeton": security.creer_jeton(u), "utilisateur": profil(u)}


@router.get("/moi")
def moi(u: dict = Depends(utilisateur_courant)):
    """Profil de l'utilisateur connecté."""
    return profil(u)


@router.post("/moi/mot-de-passe")
def changer_mdp(corps: ChangementMdp, u: dict = Depends(utilisateur_courant)):
    """Changement de son propre mot de passe (l'ancien est redemandé)."""
    if not security.verifier(corps.actuel, u["mot_de_passe"]):
        raise HTTPException(400, "Mot de passe actuel incorrect.")
    err = security.mot_de_passe_valide(corps.nouveau)
    if err:
        raise HTTPException(400, err)
    db.maj("utilisateurs", u["id"], {"mot_de_passe": security.hacher(corps.nouveau)})
    audit(u["id"], "mot_de_passe_change")
    return {"ok": True}


@router.get("/version")
def version():
    """Version, lot et date de déploiement (règles 1 et 2) ; le commit n'est montré que sur les pages d'administration."""
    return {
        "version": lot.VERSION, "lot": lot.LOT, "lot_libelle": lot.LOT_LIBELLE, "deploye_le": lot.DEPLOYE_LE,
        "commit": (os.getenv("RENDER_GIT_COMMIT") or os.getenv("GIT_COMMIT") or "local")[:7],
    }


@router.get("/sante")
def sante():
    """État du serveur pour la page de connexion (« Serveur actif ») : vérifie aussi la connexion à MongoDB."""
    db.base().command("ping")
    return {"etat": "actif", "heure": datetime.utcnow().isoformat()}
