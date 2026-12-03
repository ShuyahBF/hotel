"""Rappels (webhooks) reçus de PawaPay et de WhatsApp (Meta). Adresses à copier dans les tableaux de bord de ces services (voir Paramètres)."""
import hmac
import json
import os

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse

from .. import liluvine, pawapay, whatsapp

router = APIRouter(prefix="/api/webhooks", tags=["webhooks"])


# ------------------------------------------------------------------ PawaPay
async def _pawapay(secret: str, request: Request) -> dict:
    """Rappel de dépôt PawaPay : le secret de l'adresse est comparé à PAWAPAY_CALLBACK_SECRET (comparaison à temps constant)."""
    attendu = pawapay.reglages()["secret"]
    if not attendu or not hmac.compare_digest(secret, attendu):
        raise HTTPException(403, "Secret invalide.")
    try:
        donnees = await request.json()
    except Exception:
        donnees = {}
    depot = pawapay.appliquer(donnees)
    return {"ok": depot is not None, "statut": depot["statut"] if depot else None}


@router.post("/pawapay/{secret}")
async def pawapay_ancien(secret: str, request: Request):
    """Adresse de rappel PawaPay (dépôts)."""
    return await _pawapay(secret, request)


@router.post("/pawapay/deposits/{secret}")
async def pawapay_depots(secret: str, request: Request):
    """Adresse de rappel PawaPay (dépôts) — forme recommandée."""
    return await _pawapay(secret, request)


@router.post("/pawapay/refunds/{secret}")
async def pawapay_remboursements(secret: str, request: Request):
    """Rappel de remboursement PawaPay : accepté et ignoré pour l'instant (le remboursement se fait à la caisse)."""
    attendu = pawapay.reglages()["secret"]
    if not attendu or not hmac.compare_digest(secret, attendu):
        raise HTTPException(403, "Secret invalide.")
    return {"ok": True}


# ------------------------------------------------------------------ WhatsApp
@router.get("/whatsapp")
def whatsapp_verification(request: Request):
    """Vérification de l'adresse par Meta : renvoie le « challenge » si le jeton de vérification est le bon."""
    q = request.query_params
    verif = whatsapp.reglages()["verify"]
    if q.get("hub.mode") == "subscribe" and verif and hmac.compare_digest(q.get("hub.verify_token", ""), verif):
        return PlainTextResponse(q.get("hub.challenge", ""))
    raise HTTPException(403, "Jeton de vérification invalide.")


@router.post("/whatsapp")
async def whatsapp_reception(request: Request):
    """Messages et accusés envoyés par WhatsApp. La signature de Meta est exigée dès que WHATSAPP_APP_SECRET est défini.
    Répond toujours vite (200) : Meta renvoie sinon le même message en boucle."""
    corps = await request.body()
    if not whatsapp.signature_valide(corps, request.headers.get("x-hub-signature-256")):
        raise HTTPException(403, "Signature invalide.")
    try:
        import json
        donnees = json.loads(corps or b"{}")
    except Exception:
        return {"ok": False}
    return {"ok": True, **whatsapp.traiter_webhook(donnees)}


# ------------------------------------------------------------------ Liluvine (SAWALI)
@router.post("/liluvine-retour")
async def liluvine_retour(request: Request):
    """Retour de SAWALI : réponses des clients et statuts des messages. Appel signé HMAC (clé partagée LILUVINE_CLE), horodatage à ±5 minutes."""
    brut = await request.body()
    if not liluvine.signature_valide(brut, request.headers.get("X-Timestamp"), request.headers.get("X-Signature")):
        raise HTTPException(401, "Signature invalide.")
    try:
        corps = json.loads(brut)
    except ValueError:
        raise HTTPException(400, "Corps JSON invalide.")
    return {"ok": True, **liluvine.traiter_retour(corps)}
