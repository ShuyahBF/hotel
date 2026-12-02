"""Connexion, profil de l'utilisateur connecté, version du site."""
import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, text
from sqlalchemy.orm import Session

import lot
from .. import reglages, security
from ..db import get_db
from ..models import Audit, Utilisateur
from ..security import ROLES, droits_de, utilisateur_courant

router = APIRouter(prefix="/api", tags=["auth"])


class Connexion(BaseModel):
    email: str
    mot_de_passe: str


class ChangementMdp(BaseModel):
    actuel: str
    nouveau: str


def profil(u: Utilisateur, db: Session) -> dict:
    """Profil envoyé au site après connexion : identité, rôle, droits par module, nom de l'hôtel."""
    return {
        "id": u.id, "nom": u.nom, "prenom": u.prenom, "email": u.email, "role": u.role,
        "role_libelle": ROLES.get(u.role, u.role), "poste": u.poste,
        "droits": droits_de(u.role), "voit_identites": security.voit_identites(u),
        "hotel": reglages.lire(db, "hotel_nom"), "devise": reglages.lire(db, "devise"),
    }


@router.post("/auth/connexion")
def connexion(corps: Connexion, request: Request, db: Session = Depends(get_db)):
    """Ouvre une session. Message d'erreur identique pour un e-mail inconnu ou un mauvais mot de passe."""
    email = corps.email.strip().lower()
    security.limiter(request, f"login:{email}", maxi=8, fenetre=600)
    u = db.query(Utilisateur).filter(func.lower(Utilisateur.email) == email).first()
    if not u or not u.actif or not security.verifier(corps.mot_de_passe, u.mot_de_passe):
        db.add(Audit(utilisateur_id=u.id if u else None, action="connexion_refusee", detail=email[:120]))
        db.commit()
        raise HTTPException(401, "E-mail ou mot de passe incorrect.")
    db.add(Audit(utilisateur_id=u.id, action="connexion"))
    db.commit()
    return {"jeton": security.creer_jeton(u), "utilisateur": profil(u, db)}


@router.get("/moi")
def moi(u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """Profil de l'utilisateur connecté."""
    return profil(u, db)


@router.post("/moi/mot-de-passe")
def changer_mdp(corps: ChangementMdp, u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """Changement de son propre mot de passe (l'ancien est redemandé)."""
    if not security.verifier(corps.actuel, u.mot_de_passe):
        raise HTTPException(400, "Mot de passe actuel incorrect.")
    err = security.mot_de_passe_valide(corps.nouveau)
    if err:
        raise HTTPException(400, err)
    u.mot_de_passe = security.hacher(corps.nouveau)
    db.add(Audit(utilisateur_id=u.id, action="mot_de_passe_change"))
    db.commit()
    return {"ok": True}


@router.get("/version")
def version():
    """Version, lot et date de déploiement (règles 1 et 2) ; le commit n'est montré que sur les pages d'administration."""
    return {
        "version": lot.VERSION, "lot": lot.LOT, "lot_libelle": lot.LOT_LIBELLE, "deploye_le": lot.DEPLOYE_LE,
        "commit": (os.getenv("RENDER_GIT_COMMIT") or os.getenv("GIT_COMMIT") or "local")[:7],
    }


@router.get("/sante")
def sante(db: Session = Depends(get_db)):
    """État du serveur pour la page de connexion (« Serveur actif »)."""
    db.execute(text("SELECT 1"))
    return {"etat": "actif", "heure": datetime.utcnow().isoformat()}
