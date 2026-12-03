"""Cartes NFC (lot 20) : le terminal lit l'identifiant d'une carte ; le serveur retrouve le client et ses factures à payer.

Seul un HACHAGE de l'identifiant de la carte est gardé (jamais l'identifiant en clair). Anonymisation : le nom du client suit les règles du rôle.
"""
import hashlib
import re

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..anonymisation import nom_client, nom_personnel
from ..security import PERMS, exiger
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
    if a and a.get("utilisateur_id"):                   # carte d'un membre du personnel : le terminal enchaîne sur le pointage
        agent = db.get("utilisateurs", a["utilisateur_id"])
        return {"type": "personnel", "agent": nom_personnel(agent, u) if agent else None}
    c = db.get("clients", a["client_id"]) if a and a.get("client_id") else None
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
    h = _hache(uid)
    a = db.un("cartes_nfc", {"hash": h})
    if not a:
        raise HTTPException(404, "Carte inconnue.")
    if a.get("utilisateur_id") and u["role"] not in PERMS["utilisateurs"]["ecriture"]:      # carte du personnel : retrait réservé aux administrateurs
        raise HTTPException(403, "Seul un administrateur peut retirer la carte d'un membre du personnel.")
    db.supprimer("cartes_nfc", {"hash": h})
    audit(u["id"], "carte_nfc_retiree", "")
    return {"ok": True}


# ------------------------------------------------------------------ cartes du personnel et pointage (lot 22)
class AssocierPersonnelIn(BaseModel):
    utilisateur_id: int


@router.put("/nfc-personnel/{uid}")
def associer_personnel(uid: str, corps: AssocierPersonnelIn, u: dict = Depends(exiger("utilisateurs", True))):
    """Associe (ou réassocie) la carte à un membre du personnel (direction). Une carte = une seule personne ou un seul client."""
    agent = db.get("utilisateurs", corps.utilisateur_id)
    if not agent:
        raise HTTPException(404, "Personnel introuvable.")
    h = _hache(uid)
    a = db.un("cartes_nfc", {"hash": h})
    if a:
        db.maj("cartes_nfc", a["id"], {"utilisateur_id": agent["id"], "client_id": None})
    else:
        db.inserer("cartes_nfc", {"hash": h, "utilisateur_id": agent["id"], "client_id": None, "cree_le": db.maintenant()})
    audit(u["id"], "carte_nfc_personnel_associee", str(agent["id"]))
    return {"ok": True, "agent": nom_personnel(agent, u)}


@router.get("/nfc-personnel")
def cartes_personnel(u: dict = Depends(exiger("utilisateurs"))):
    """Nombre de cartes associées par membre du personnel (jamais l'identifiant de la carte)."""
    res: dict[int, int] = {}
    for a in db.liste("cartes_nfc", {"utilisateur_id": {"$ne": None}}, None, 2000):
        res[a["utilisateur_id"]] = res.get(a["utilisateur_id"], 0) + 1
    return res


@router.delete("/nfc-personnel/{utilisateur_id}")
def retirer_cartes_personnel(utilisateur_id: int, u: dict = Depends(exiger("utilisateurs", True))):
    """Retire toutes les cartes d'un membre du personnel (carte perdue)."""
    n = db.supprimer("cartes_nfc", {"utilisateur_id": utilisateur_id})
    audit(u["id"], "carte_nfc_personnel_retiree", str(utilisateur_id))
    return {"retirees": n}


DOUBLE_TOUCHE = timedelta(seconds=20)     # deux passages de la carte à moins de 20 s : le second est ignoré (rebond)


@router.post("/nfc/{uid}/pointer")
def pointer(uid: str, u: dict = Depends(exiger("paiements"))):
    """Pointage par carte : arrivée si la personne n'est pas en poste, sinon départ. Rien n'est pointé pour une carte inconnue."""
    a = db.un("cartes_nfc", {"hash": _hache(uid)})
    agent = db.get("utilisateurs", a["utilisateur_id"]) if a and a.get("utilisateur_id") else None
    if not agent or not agent.get("actif", True):
        raise HTTPException(404, "Carte du personnel inconnue ou compte désactivé.")
    nom = nom_personnel(agent, u)
    ouvert = db.un("pointages", {"utilisateur_id": agent["id"], "fin": None})
    dernier = db.liste("pointages", {"utilisateur_id": agent["id"]}, [("debut", db.DESC)], 1)
    maintenant = db.maintenant()
    recent = dernier and max(dernier[0]["debut"], dernier[0].get("fin") or dernier[0]["debut"]) > maintenant - DOUBLE_TOUCHE
    if recent:
        return {"agent": nom, "action": "ignore", "en_poste": bool(ouvert)}
    if ouvert:
        db.maj("pointages", ouvert["id"], {"fin": maintenant})
        action = "depart"
    else:
        db.inserer("pointages", {"utilisateur_id": agent["id"], "debut": maintenant, "fin": None, "is_test": False, "source": "nfc"})
        action = "arrivee"
    return {"agent": nom, "action": action, "en_poste": action == "arrivee", "heure": maintenant.isoformat()}
