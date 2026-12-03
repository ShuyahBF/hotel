"""Lot 29 — Modes de connexion de l'application « Hôtel Management Ressources » : code OTP par WhatsApp (Transmission Universelle Liluvine),
clé d'accès de l'appareil (signature ECDSA, déverrouillée par la biométrie du téléphone) ; l'e-mail + mot de passe reste dans /api/auth/connexion.

OTP : 6 chiffres, valable 5 minutes, 5 essais, gardé HACHÉ, usage unique ; réponse identique si l'e-mail est inconnu (pas d'énumération des comptes).
Clé d'accès : le téléphone garde la clé PRIVÉE (Keystore Android) ; le serveur ne garde que la clé publique. Connexion = signature d'un défi aléatoire à usage unique (2 min)."""
import base64
import hashlib
import secrets
from datetime import timedelta

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import db, liluvine, security
from ..security import utilisateur_courant
from .auth import audit, profil

router = APIRouter(prefix="/api", tags=["acces"])

VALIDITE_OTP = timedelta(minutes=5)
VALIDITE_DEFI = timedelta(minutes=2)
ESSAIS_MAX = 5


def _h(t: str) -> str:
    return hashlib.sha256(t.encode()).hexdigest()


class EmailIn(BaseModel):
    email: str


class OtpVerif(BaseModel):
    email: str
    code: str


@router.post("/auth/otp/demander")
def otp_demander(corps: EmailIn, request: Request):
    """Envoie un code à 6 chiffres sur le WhatsApp du compte (via Liluvine). Même réponse que le compte existe ou non."""
    email = corps.email.strip().lower()
    security.limiter(request, f"otp:{email}", maxi=5, fenetre=600)
    u = db.un("utilisateurs", {"email": email})
    if u and u.get("actif") and u.get("telephone") and liluvine.configure():
        code = f"{secrets.randbelow(1_000_000):06d}"
        db.supprimer("otp", {"utilisateur_id": u["id"]})
        db.inserer("otp", {"utilisateur_id": u["id"], "hache": _h(f"{u['id']}:{code}"), "expire": db.maintenant() + VALIDITE_OTP, "essais": 0})
        try:
            liluvine.envoyer(u["telephone"], f"Hôtel — votre code de connexion : {code}. Valable 5 minutes. Ne le communiquez à personne.", source="otp")
        except Exception:  # noqa: BLE001  — l'échec d'envoi ne doit pas révéler l'existence du compte
            audit(u["id"], "otp_envoi_echec")
    return {"ok": True, "message": "Si le compte existe et possède un numéro WhatsApp, un code vient d'être envoyé."}


@router.post("/auth/otp/verifier")
def otp_verifier(corps: OtpVerif, request: Request):
    """Contrôle le code ; ouvre la session s'il est bon (usage unique)."""
    email = corps.email.strip().lower()
    security.limiter(request, f"otpv:{email}", maxi=10, fenetre=600)
    u = db.un("utilisateurs", {"email": email})
    o = db.un("otp", {"utilisateur_id": u["id"]}) if u else None
    if not u or not o or o["expire"] < db.maintenant() or o["essais"] >= ESSAIS_MAX:
        raise HTTPException(401, "Code invalide ou expiré.")
    if not secrets.compare_digest(o["hache"], _h(f"{u['id']}:{corps.code.strip()}")):
        db.maj("otp", o["id"], {"essais": o["essais"] + 1})
        audit(u["id"], "otp_refuse")
        raise HTTPException(401, "Code invalide ou expiré.")
    db.supprimer("otp", {"utilisateur_id": u["id"]})
    audit(u["id"], "connexion_otp")
    return {"jeton": security.creer_jeton(u), "utilisateur": profil(u)}


# ---------------------------------------------------------------- clé d'accès (passkey de l'appareil)
class CleIn(BaseModel):
    cle_publique: str = Field(min_length=40, max_length=400)  # DER X.509 SubjectPublicKeyInfo, base64
    appareil: str = Field(default="", max_length=80)


class DefiIn(BaseModel):
    email: str


class CleVerif(BaseModel):
    email: str
    defi: str
    cle_id: int
    signature: str   # signature ECDSA-SHA256 (DER) du défi, base64


def _charger(cle_b64: str):
    try:
        k = serialization.load_der_public_key(base64.b64decode(cle_b64))
        if not isinstance(k, ec.EllipticCurvePublicKey) or k.curve.name != "secp256r1":
            raise ValueError
        return k
    except Exception:
        raise HTTPException(422, "Clé publique invalide (ECDSA P-256 attendue).")


@router.post("/moi/cles-acces")
def cle_enregistrer(corps: CleIn, u: dict = Depends(utilisateur_courant)):
    """Enregistre la clé publique de l'appareil pour l'utilisateur connecté."""
    _charger(corps.cle_publique)
    if db.compter("cles_acces", {"utilisateur_id": u["id"]}) >= 5:
        raise HTTPException(409, "5 appareils au plus : retirez-en un d'abord.")
    c = db.inserer("cles_acces", {"utilisateur_id": u["id"], "cle_publique": corps.cle_publique, "appareil": corps.appareil.strip() or "Appareil", "cree_le": db.maintenant()})
    audit(u["id"], "cle_acces_ajoutee", c["appareil"])
    return {"id": c["id"], "appareil": c["appareil"]}


@router.get("/moi/cles-acces")
def cles_liste(u: dict = Depends(utilisateur_courant)):
    return [{"id": c["id"], "appareil": c["appareil"], "cree_le": c["cree_le"].isoformat(),
             "derniere_utilisation": c["derniere_utilisation"].isoformat() if c.get("derniere_utilisation") else None} for c in db.liste("cles_acces", {"utilisateur_id": u["id"]})]


@router.get("/admin/cles-acces")
def cles_toutes(u: dict = Depends(security.exiger("parametres", True))):
    """Toutes les clés d'accès enregistrées (administrateur) : pour retirer l'appareil d'un agent qui a perdu son téléphone."""
    cles = db.liste("cles_acces", {})
    agents = db.par_ids("utilisateurs", [c["utilisateur_id"] for c in cles])
    return [{"id": c["id"], "appareil": c["appareil"], "agent": f"{agents[c['utilisateur_id']]['prenom']} {agents[c['utilisateur_id']]['nom']}".strip() if c["utilisateur_id"] in agents else "—",
             "email": agents.get(c["utilisateur_id"], {}).get("email", ""), "cree_le": c["cree_le"].isoformat(),
             "derniere_utilisation": c["derniere_utilisation"].isoformat() if c.get("derniere_utilisation") else None} for c in cles]


@router.delete("/admin/cles-acces/{cid}")
def cle_retirer_admin(cid: int, u: dict = Depends(security.exiger("parametres", True))):
    c = db.un("cles_acces", {"_id": cid})
    if not c or not db.supprimer("cles_acces", {"_id": cid}):
        raise HTTPException(404, "Clé introuvable.")
    audit(u["id"], "cle_acces_retiree_admin", f"clé {cid} de l'utilisateur {c['utilisateur_id']}")
    return {"ok": True}


@router.delete("/moi/cles-acces/{cid}")
def cle_retirer(cid: int, u: dict = Depends(utilisateur_courant)):
    if not db.supprimer("cles_acces", {"_id": cid, "utilisateur_id": u["id"]}):
        raise HTTPException(404, "Clé introuvable.")
    audit(u["id"], "cle_acces_retiree", str(cid))
    return {"ok": True}


@router.post("/auth/cle-acces/defi")
def cle_defi(corps: DefiIn, request: Request):
    """Défi aléatoire à signer. Si le compte n'a pas de clé, la réponse reste de même forme (pas d'énumération)."""
    email = corps.email.strip().lower()
    security.limiter(request, f"defi:{email}", maxi=10, fenetre=600)
    u = db.un("utilisateurs", {"email": email})
    defi = secrets.token_urlsafe(32)
    cles = db.liste("cles_acces", {"utilisateur_id": u["id"]}) if u and u.get("actif") else []
    db.inserer("defis_acces", {"hache": _h(defi), "utilisateur_id": u["id"] if u else 0, "expire": db.maintenant() + VALIDITE_DEFI})
    return {"defi": defi, "cles": [c["id"] for c in cles]}


@router.post("/auth/cle-acces/verifier")
def cle_verifier(corps: CleVerif, request: Request):
    """Vérifie la signature du défi avec la clé publique enregistrée ; ouvre la session (défi à usage unique)."""
    email = corps.email.strip().lower()
    security.limiter(request, f"cle:{email}", maxi=10, fenetre=600)
    u = db.un("utilisateurs", {"email": email})
    d = db.un("defis_acces", {"hache": _h(corps.defi)})
    if d:
        db.supprimer("defis_acces", {"_id": d["id"]})  # usage unique, bon ou mauvais
    c = db.un("cles_acces", {"_id": corps.cle_id, "utilisateur_id": u["id"]}) if u else None
    if not u or not u.get("actif") or not d or d["expire"] < db.maintenant() or d["utilisateur_id"] != u["id"] or not c:
        raise HTTPException(401, "Clé d'accès refusée.")
    try:
        _charger(c["cle_publique"]).verify(base64.b64decode(corps.signature), corps.defi.encode(), ec.ECDSA(hashes.SHA256()))
    except (InvalidSignature, ValueError):
        audit(u["id"], "cle_acces_refusee")
        raise HTTPException(401, "Clé d'accès refusée.")
    db.maj("cles_acces", c["id"], {"derniere_utilisation": db.maintenant()})   # pour repérer un appareil qui ne sert plus
    audit(u["id"], "connexion_cle_acces", c["appareil"])
    return {"jeton": security.creer_jeton(u), "utilisateur": profil(u)}
