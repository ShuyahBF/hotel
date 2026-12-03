"""Cartes NFC (lot 20) : le terminal lit l'identifiant d'une carte ; le serveur retrouve le client et ses factures à payer.

Seul un HACHAGE de l'identifiant de la carte est gardé (jamais l'identifiant en clair). Anonymisation : le nom du client suit les règles du rôle.
"""
import hashlib
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..anonymisation import nom_client
from ..security import exiger
from ..serial import s_facture
from .auth import audit

router = APIRouter(prefix="/api", tags=["nfc"])


class AssocierIn(BaseModel):
    code_client: str


def _hache(uid: str) -> str:
    """Identifiant de carte normalisé (hexadécimal, sans séparateurs ni casse) puis haché."""
    n = re.sub(r"[^0-9A-Fa-f]", "", uid).upper()
    if len(n) < 8:
        raise HTTPException(400, "Identifiant de carte invalide.")
    return hashlib.sha256(("nfc:" + n).encode()).hexdigest()


@router.get("/nfc/{uid}")
def lire(uid: str, u: dict = Depends(exiger("paiements"))):
    """Client associé à la carte et ses factures ouvertes ; 404 si la carte n'est pas encore associée."""
    a = db.un("cartes_nfc", {"hash": _hache(uid)})
    c = db.get("clients", a["client_id"]) if a else None
    if not c:
        raise HTTPException(404, "Carte inconnue.")
    factures = []
    for f in db.liste("factures", {"client_id": c["id"], "type": "facture", "statut": {"$ne": "annulee"}}, [("id", db.DESC)], limite=50):
        solde = s_facture(f, u)["solde"]
        if solde > 0:
            factures.append({"id": f["id"], "numero": f["numero"], "solde": solde})
    return {"client": {"id": c["id"], "code": c["code"], "nom": nom_client(c, u)}, "factures": factures}


@router.put("/nfc/{uid}")
def associer(uid: str, corps: AssocierIn, u: dict = Depends(exiger("paiements", True))):
    """Associe (ou réassocie) la carte à un client, désigné par son code client."""
    c = db.un("clients", {"code": corps.code_client.strip().upper()})
    if not c:
        raise HTTPException(404, "Code client inconnu.")
    h = _hache(uid)
    a = db.un("cartes_nfc", {"hash": h})
    if a:
        db.maj("cartes_nfc", a["id"], {"client_id": c["id"]})
    else:
        db.inserer("cartes_nfc", {"hash": h, "client_id": c["id"], "cree_le": db.maintenant()})
    audit(u["id"], "carte_nfc_associee", c["code"])
    return {"ok": True, "code": c["code"], "nom": nom_client(c, u)}


@router.delete("/nfc/{uid}")
def dissocier(uid: str, u: dict = Depends(exiger("paiements", True))):
    """Retire l'association d'une carte (carte perdue)."""
    if not db.supprimer("cartes_nfc", {"hash": _hache(uid)}):
        raise HTTPException(404, "Carte inconnue.")
    audit(u["id"], "carte_nfc_retiree", "")
    return {"ok": True}
