"""Passerelle « Transmission WA Universelle Liluvine » (SAWALI) : l'hôtel envoie ses messages WhatsApp par la ligne de SAWALI
(plus tard, une ligne PRIVÉE de l'hôtel enregistrée auprès de Meta et configurée dans SAWALI : rien ne change ici).

Envoi  : POST {LILUVINE_URL}/api/webhook/liluvine-send, signé HMAC-SHA256 (clé = LILUVINE_CLE) sur « {timestamp}.{corps brut} » ;
         en-têtes X-Emetteur (code de l'hôtel dans SAWALI), X-Timestamp, X-Signature ; corps {id, to, message, source, media?, reply_to?}.
         SAWALI gère la fenêtre de 24 h, les modèles Meta, les quotas (500 / jour) et les désinscriptions STOP.
Retour : SAWALI appelle POST /api/webhooks/liluvine-retour (même clé) pour les réponses des clients et les statuts (envoyé, distribué, lu).
Variables Render : LILUVINE_URL, LILUVINE_EMETTEUR, LILUVINE_CLE (secret, saisi par le propriétaire). Jamais de clé dans le dépôt."""
import hashlib
import hmac
import json
import os
import time
import uuid

import httpx

from . import db


def reglages() -> dict:
    """Réglages lus à chaque appel (modifiables dans Render)."""
    return {"url": os.getenv("LILUVINE_URL", "").rstrip("/"), "emetteur": os.getenv("LILUVINE_EMETTEUR", "").strip(), "cle": os.getenv("LILUVINE_CLE", "")}


def configure() -> bool:
    """Vrai si l'adresse de SAWALI, le code émetteur et la clé sont renseignés."""
    r = reglages()
    return bool(r["url"] and r["emetteur"] and r["cle"])


def signer(cle: str, timestamp: str, corps: bytes) -> str:
    """Signature HMAC-SHA256 hexadécimale de « {timestamp}.{corps} »."""
    return hmac.new(cle.encode(), timestamp.encode() + b"." + corps, hashlib.sha256).hexdigest()


def appel(corps: bytes, entetes: dict) -> tuple[int, dict]:
    """Appel HTTP vers SAWALI (isolé pour être remplacé dans les tests) : retourne (code HTTP, JSON)."""
    r = httpx.post(f"{reglages()['url']}/api/webhook/liluvine-send", content=corps, headers=entetes, timeout=20)
    try:
        return r.status_code, r.json()
    except Exception:
        return r.status_code, {}


def envoyer(tel: str, message: str, media: dict | None = None, source: str = "", reply_to: str | None = None) -> str:
    """Envoie un message (texte, ou média + légende) par SAWALI ; retourne l'identifiant WhatsApp du message (ou l'identifiant d'envoi).
    Lève ErreurWhatsApp avec un message lisible si SAWALI refuse ou ne répond pas."""
    from .whatsapp import ErreurWhatsApp, chiffres  # import tardif : évite une dépendance circulaire
    r = reglages()
    numero = "+" + chiffres(tel)
    charge = {"id": uuid.uuid4().hex, "to": numero, "message": message[:4096], "source": source or ""}
    if media:
        charge["media"] = media
    if reply_to:
        charge["reply_to"] = reply_to
    corps = json.dumps(charge, ensure_ascii=False).encode()
    ts = str(int(time.time()))
    try:
        code, rep = appel(corps, {"Content-Type": "application/json", "X-Emetteur": r["emetteur"], "X-Timestamp": ts, "X-Signature": signer(r["cle"], ts, corps)})
    except Exception as e:  # noqa: BLE001
        raise ErreurWhatsApp(f"SAWALI est injoignable : {str(e)[:120]}")
    if code >= 400 or not rep.get("ok"):
        raise ErreurWhatsApp(f"SAWALI a refusé le message ({code}) : {str(rep.get('detail') or 'erreur inconnue')[:160]}")
    return rep.get("message_id") or rep.get("id") or charge["id"]


def signature_valide(corps: bytes, timestamp: str | None, signature: str | None) -> bool:
    """Contrôle d'un appel de retour de SAWALI : horodatage à ±5 minutes et signature HMAC avec la clé partagée."""
    cle = reglages()["cle"]
    if not cle or not timestamp or not signature:
        return False
    try:
        if abs(time.time() - int(timestamp)) > 300:
            return False
    except ValueError:
        return False
    return hmac.compare_digest(signer(cle, timestamp, corps), signature)


def traiter_retour(corps: dict) -> dict:
    """Traite un retour de SAWALI : réponse d'un client (ajoutée à la conversation du Centre de Messagerie) ou statut d'un message."""
    from . import whatsapp
    genre = corps.get("type")
    if genre == "statut":
        # Statuts WhatsApp : sent / delivered / read / failed → même traitement que les accusés de Meta
        ok = whatsapp.maj_statut({"id": corps.get("message_id"), "status": corps.get("statut"), "errors": [{"message": corps.get("erreur") or ""}] if corps.get("erreur") else []})
        return {"traite": bool(ok), "type": "statut"}
    if genre == "reponse":
        m = {"id": corps.get("message_id") or f"liluvine-{uuid.uuid4().hex[:12]}", "from": corps.get("de", ""), "type": "text",
             "text": {"body": corps.get("texte") or ""}, "context": {"id": corps.get("cite_message_id")} if corps.get("cite_message_id") else {}}
        media = corps.get("media") or {}
        if media.get("url_temporaire"):  # le fichier reste chez SAWALI (lien temporaire) : on garde le lien dans le message
            m["text"]["body"] = (m["text"]["body"] + f"\n📎 {media.get('nom_fichier') or 'pièce jointe'} : {media['url_temporaire']}").strip()
        return {"traite": whatsapp.recevoir_message(m, []), "type": "reponse"}
    return {"traite": False, "type": genre}
