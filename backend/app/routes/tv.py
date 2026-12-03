"""Écran TV de la chambre : connexion par numéro de chambre + code (public, limité) et compte en temps réel ; nouveau code (réception)."""
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .. import db, modes, security, tv
from ..security import exiger
from .auth import audit

router = APIRouter(prefix="/api", tags=["tv"])


class ConnexionTv(BaseModel):
    chambre: str = Field(min_length=1, max_length=20)
    code: str = Field(min_length=4, max_length=12)


@router.post("/tv/connexion")
def connexion(corps: ConnexionTv, request: Request):
    """Ouvre une session TV : numéro de chambre + code reçu sur WhatsApp. Réponse identique pour toute erreur d'identification."""
    modes.exiger_fonction("tv")
    security.limiter(request, "tv", maxi=30, fenetre=600)
    try:
        r, jeton = tv.ouvrir_session(corps.chambre, corps.code)
    except ValueError as e:
        raise HTTPException(401, str(e))
    return {"jeton": jeton, "compte": tv.etat_compte(r)}


@router.get("/tv/compte")
def compte(x_tv_jeton: str = Header(default="")):
    """Compte en temps réel (la télé relit toutes les 15 s) ; 401 si la session a pris fin (départ, code expiré)."""
    modes.exiger_fonction("tv")
    r = tv.sejour_de_jeton(x_tv_jeton)
    if not r:
        raise HTTPException(401, "Session terminée : saisissez de nouveau le numéro de chambre et le code.")
    return tv.etat_compte(r)


@router.post("/reservations/{rid}/code-tv")
def nouveau_code(rid: int, u: dict = Depends(exiger("reservations", True))):
    """Génère un NOUVEAU code TV pour un séjour en cours (l'ancien et les sessions ouvertes sont annulés) et l'envoie par WhatsApp."""
    r = db.get("reservations", rid)
    if not r or r["statut"] != "arrivee":
        raise HTTPException(409, "Le client n'est pas en séjour.")
    modes.exiger_fonction("tv")
    res = tv.preparer_acces(r, db.get("clients", r["client_id"]), db.get("chambres", r["chambre_id"]))
    audit(u["id"], "code_tv", r["code"])
    return res
