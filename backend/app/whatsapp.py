"""WhatsApp Business (API Cloud de Meta) pour le Centre de Messagerie, comme dans SAWALI.

  • RÉCEPTION : le webhook (routes/webhooks.py) reçoit les messages (texte, image, audio, document, vidéo) et les accusés (envoyé / distribué / lu / échec).
    Un numéro connu (8 derniers chiffres d'un client) rejoint la conversation du client ; un numéro inconnu crée une conversation « visiteur ».
  • ENVOI : texte libre ou pièce jointe tant que la FENÊTRE DE 24 h est ouverte (le client a écrit dans les 24 dernières heures) ;
    en dehors de la fenêtre, seuls les MODÈLES approuvés par Meta sont acceptés.
  • Chaque message garde son identifiant WhatsApp (`wa_message_id`) pour recevoir ses coches et éviter les doublons.

Variables d'environnement (jamais dans le dépôt) : WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_WABA_ID (modèles), WHATSAPP_VERIFY_TOKEN
(vérification du webhook), WHATSAPP_APP_SECRET (signature des appels de Meta), WHATSAPP_API_VERSION (v21.0 par défaut), PUBLIC_BASE_URL."""
import hashlib
import hmac
import os
import re
import secrets
import time
from datetime import datetime, timedelta

import httpx
from bson import Binary

from . import cache, db

FENETRE_HEURES = 24


def reglages() -> dict:
    """Réglages lus à chaque appel."""
    return {"token": os.getenv("WHATSAPP_TOKEN", ""), "phone_id": os.getenv("WHATSAPP_PHONE_NUMBER_ID", ""),
            "waba": os.getenv("WHATSAPP_WABA_ID", ""), "verify": os.getenv("WHATSAPP_VERIFY_TOKEN", ""),
            "app_secret": os.getenv("WHATSAPP_APP_SECRET", ""), "version": os.getenv("WHATSAPP_API_VERSION", "v21.0")}


def via_liluvine() -> bool:
    """Vrai si les messages partent par la passerelle universelle Liluvine (SAWALI) : choix par défaut dès qu'elle est configurée.
    HOTEL_WA_FOURNISSEUR=meta force l'API Meta directe (numéro propre à l'hôtel, plus tard)."""
    from . import liluvine  # import tardif : évite une dépendance circulaire
    return liluvine.configure() and os.getenv("HOTEL_WA_FOURNISSEUR", "liluvine").lower() != "meta"


def actif() -> bool:
    """Vrai si l'envoi est possible (Liluvine configurée, ou jeton et numéro Meta) ET fonction incluse dans le mode de l'hôtel (PRO ou Business)."""
    from . import modes  # import tardif : évite une dépendance circulaire
    r = reglages()
    return (via_liluvine() or bool(r["token"] and r["phone_id"])) and modes.autorise("whatsapp")


class ErreurWhatsApp(Exception):
    """Refus ou panne de l'API WhatsApp (le message est lisible par l'utilisateur)."""


def appel_graph(methode: str, chemin: str, corps: dict | None = None, params: dict | None = None) -> tuple[int, dict]:
    """Appel à l'API Graph de Meta : retourne (code HTTP, JSON). Isolé pour être remplacé dans les tests."""
    r = reglages()
    with httpx.Client(timeout=25, follow_redirects=True) as http:
        rep = http.request(methode, f"https://graph.facebook.com/{r['version']}{chemin}", json=corps, params=params,
                           headers={"Authorization": f"Bearer {r['token']}"})
    try:
        return rep.status_code, rep.json()
    except Exception:
        return rep.status_code, {}


def telecharger(url: str) -> bytes:
    """Télécharge un média reçu (adresse temporaire de Meta, jeton exigé). Isolé pour les tests."""
    with httpx.Client(timeout=40, follow_redirects=True) as http:
        rep = http.get(url, headers={"Authorization": f"Bearer {reglages()['token']}"})
    rep.raise_for_status()
    return rep.content


def chiffres(tel: str | None) -> str:
    """Numéro réduit à ses chiffres (« +226 70 12 34 56 » → « 22670123456 »)."""
    t = re.sub(r"\D", "", tel or "")
    return t[2:] if t.startswith("00") else t


def _erreur(rep: dict) -> str:
    e = (rep or {}).get("error") or {}
    return str(e.get("error_data", {}).get("details") or e.get("message") or "Refus de WhatsApp")[:200]


def _poster(tel: str, corps: dict) -> str:
    """Envoie un message et retourne son identifiant WhatsApp."""
    try:
        code, rep = appel_graph("POST", f"/{reglages()['phone_id']}/messages",
                                {"messaging_product": "whatsapp", "recipient_type": "individual", "to": chiffres(tel), **corps})
    except Exception as e:
        raise ErreurWhatsApp(f"WhatsApp est injoignable : {str(e)[:120]}")
    if code >= 400 or not (rep.get("messages") or [{}])[0].get("id"):
        raise ErreurWhatsApp(_erreur(rep))
    return rep["messages"][0]["id"]


def envoyer_texte(tel: str, texte: str, reponse_a: str | None = None) -> str:
    """Texte libre (fenêtre de 24 h ouverte ; par Liluvine, SAWALI gère lui-même la fenêtre et les modèles)."""
    if via_liluvine():
        from . import liluvine
        return liluvine.envoyer(tel, texte, source=_source(), reply_to=reponse_a)
    corps = {"type": "text", "text": {"body": texte[:4096], "preview_url": False}}
    if reponse_a:
        corps["context"] = {"message_id": reponse_a}
    return _poster(tel, corps)


def _source() -> str:
    """Libellé de l'émetteur affiché par SAWALI au destinataire : le nom de l'hôtel."""
    from . import reglages as reg  # import tardif : le nom `reglages` est déjà pris dans ce module
    return str(reg.lire("hotel_nom") or "")


def envoyer_media(tel: str, genre: str, url_publique: str, legende: str = "", nom: str = "") -> str:
    """Image, document (PDF) ou audio envoyé par son adresse publique (fenêtre ouverte)."""
    if genre not in ("image", "document", "audio"):
        raise ErreurWhatsApp("Type de pièce jointe non pris en charge par WhatsApp.")
    if via_liluvine():  # SAWALI télécharge l'adresse publique et choisit le mode d'envoi (direct, modèle ou lien)
        from . import liluvine
        return liluvine.envoyer(tel, legende or nom or "Pièce jointe", media={"type": genre, "url": url_publique, "nom_fichier": nom, "legende": legende}, source=_source())
    media: dict = {"link": url_publique}
    if genre != "audio" and legende:
        media["caption"] = legende[:1024]
    if genre == "document" and nom:
        media["filename"] = nom[:100]
    return _poster(tel, {"type": genre, genre: media})


def envoyer_modele(tel: str, nom: str, langue: str, variables: list[str]) -> str:
    """Message modèle approuvé par Meta (seul autorisé hors fenêtre de 24 h) ; les variables remplacent {{1}}, {{2}}…"""
    if via_liluvine():
        raise ErreurWhatsApp("Les modèles WhatsApp sont gérés par SAWALI : le message part en texte et SAWALI choisit le modèle hors fenêtre de 24 h.")
    modele = {"name": nom, "language": {"code": langue}}
    if variables:
        modele["components"] = [{"type": "body", "parameters": [{"type": "text", "text": str(v)[:300]} for v in variables]}]
    return _poster(tel, {"type": "template", "template": modele})


# ------------------------------------------------------------------ modèles approuvés par Meta
def _texte_modele(m: dict) -> dict:
    corps = en_tete = pied = ""
    boutons = []
    for c in m.get("components", []):
        t = (c.get("type") or "").upper()
        if t == "BODY":
            corps = c.get("text", "")
        elif t == "HEADER" and c.get("format") == "TEXT":
            en_tete = c.get("text", "")
        elif t == "FOOTER":
            pied = c.get("text", "")
        elif t == "BUTTONS":
            boutons = [b.get("text", "") for b in c.get("buttons", [])]
    nb = max([int(x) for x in re.findall(r"\{\{\s*(\d+)\s*\}\}", corps)] or [0])
    return {"nom": m.get("name"), "langue": m.get("language"), "categorie": m.get("category"), "corps": corps, "en_tete": en_tete,
            "pied": pied, "boutons": boutons, "nb_variables": nb}


def modeles_approuves() -> list[dict]:
    """Modèles APPROUVÉS par Meta (liste mémorisée 5 minutes) ; liste vide si WhatsApp n'est pas configuré."""
    r = reglages()
    if not (actif() and r["waba"]):
        return []

    def lecture():
        try:
            code, rep = appel_graph("GET", f"/{r['waba']}/message_templates", params={"status": "APPROVED", "limit": 100})
        except Exception:
            return []
        return [_texte_modele(m) for m in rep.get("data", [])] if code < 400 else []
    return cache.memo("wa_modeles", 300, lecture)


def rendre_modele(modele: dict, variables: list[str]) -> str:
    """Texte du modèle avec ses variables (affiché dans la conversation)."""
    texte = modele["corps"]
    for i, v in enumerate(variables, 1):
        texte = re.sub(r"\{\{\s*%d\s*\}\}" % i, str(v), texte)
    return texte


# ------------------------------------------------------------------ fenêtre de 24 h
def fenetre(conv: dict) -> tuple[bool, datetime | None]:
    """(ouverte ?, expiration) : la fenêtre s'ouvre à chaque message REÇU du client et dure 24 heures."""
    if via_liluvine():  # SAWALI gère la fenêtre de 24 h et les modèles : l'hôtel peut toujours écrire
        return True, None
    dernier = conv.get("derniere_entrant_at")
    if not dernier:
        return False, None
    fin = dernier + timedelta(hours=FENETRE_HEURES)
    return fin > db.maintenant(), fin


def telephone_de(conv: dict, client: dict | None) -> str:
    """Numéro WhatsApp de la conversation : celui enregistré, sinon le téléphone de la fiche client."""
    return chiffres(conv.get("whatsapp_telephone") or (client or {}).get("telephone") or "")


def canal_whatsapp(conv: dict, client: dict | None) -> bool:
    """Vrai si les messages de cette conversation partent par WhatsApp (client avec un numéro valide ; le chat du site reste interne)."""
    if not actif() or conv.get("type") != "client" or conv.get("canal") == "site" or conv.get("jeton_visiteur"):
        return False
    return len(telephone_de(conv, client)) >= 8


# ------------------------------------------------------------------ réception (webhook)
def signature_valide(corps: bytes, entete: str | None) -> bool:
    """Contrôle la signature X-Hub-Signature-256 envoyée par Meta (obligatoire dès que WHATSAPP_APP_SECRET est défini)."""
    secret = reglages()["app_secret"]
    if not secret:
        return True
    attendu = "sha256=" + hmac.new(secret.encode(), corps, hashlib.sha256).hexdigest()
    return bool(entete) and hmac.compare_digest(attendu, entete)


def conversation_pour(tel: str, nom_profil: str = "") -> dict:
    """Conversation du numéro : client reconnu (8 derniers chiffres), sinon conversation déjà ouverte pour ce numéro, sinon nouvelle conversation « visiteur »."""
    fin = tel[-8:]
    motif = r"\D*".join(fin)
    client = db.un("clients", {"telephone": {"$regex": motif}}) if len(fin) == 8 else None
    if client:
        conv = db.un("conversations", {"client_id": client["id"]})
        if not conv:
            conv = _creer_conversation(client_id=client["id"], whatsapp_telephone=tel)
        elif not conv.get("whatsapp_telephone"):
            db.maj("conversations", conv["id"], {"whatsapp_telephone": tel, "canal": "whatsapp"})
            conv.update(whatsapp_telephone=tel, canal="whatsapp")
        return conv
    conv = db.un("conversations", {"whatsapp_telephone": tel})
    return conv or _creer_conversation(titre=nom_profil or f"+{tel}", whatsapp_telephone=tel, visiteur_telephone=f"+{tel}")


def _creer_conversation(**champs) -> dict:
    """Conversation WhatsApp (valeurs par défaut identiques à la messagerie)."""
    maintenant = db.maintenant()
    base = {"type": "client", "client_id": None, "titre": "", "visiteur_telephone": "", "visiteur_email": "", "canal": "whatsapp", "groupes": [],
            "bloque": False, "alerte_gerant": True, "dernier_message_at": maintenant, "cree_le": maintenant, "is_test": False,
            "derniere_entrant_at": None}
    base.update(champs)
    return db.inserer("conversations", base)


def _enregistrer_media(media_id: str, mime: str, nom: str = "") -> tuple[str, str, str]:
    """Télécharge un média reçu et le range dans MongoDB (collection `fichiers`). Retourne (url, genre, nom) ; vide en cas d'échec."""
    try:
        code, info = appel_graph("GET", f"/{media_id}")
        contenu = telecharger(info["url"])
    except Exception:
        return "", "", ""
    if len(contenu) > 12 * 1024 * 1024:
        return "", "", ""
    ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf", "audio/ogg": ".ogg", "audio/mpeg": ".mp3",
           "audio/mp4": ".m4a", "audio/amr": ".amr", "video/mp4": ".mp4"}.get((mime or "").split(";")[0], ".bin")
    genre = "image" if mime.startswith("image/") else "audio" if mime.startswith("audio/") else "document"
    fichier = secrets.token_hex(12) + ext
    db.col("fichiers").insert_one({"_id": fichier, "nom_origine": nom or fichier, "type_mime": mime.split(";")[0] or "application/octet-stream",
                                   "contenu": Binary(contenu), "cree_le": db.maintenant()})
    return f"/uploads/{fichier}", genre, nom or fichier


def recevoir_message(m: dict, contacts: list[dict]) -> bool:
    """Enregistre un message reçu ; retourne True s'il est nouveau (les doublons de Meta sont ignorés, un contact bloqué ne reçoit rien)."""
    wa_id = m.get("id")
    if not wa_id or db.existe("messages", {"wa_message_id": wa_id}):
        return False
    tel = chiffres(m.get("from"))
    profil = next((c.get("profile", {}).get("name", "") for c in contacts if chiffres(c.get("wa_id")) == tel), "")
    conv = conversation_pour(tel, profil)
    if conv.get("bloque"):
        return False
    genre = m.get("type", "text")
    corps, media_url, media_type, media_nom = "", "", "", ""
    if genre == "text":
        corps = (m.get("text") or {}).get("body", "")
    elif genre in ("image", "audio", "document", "video", "voice", "sticker"):
        info = m.get(genre) or {}
        corps = info.get("caption", "") or ""
        if info.get("id"):
            media_url, media_type, media_nom = _enregistrer_media(info["id"], info.get("mime_type", ""), info.get("filename", ""))
        if not media_url:
            corps = corps or f"[{genre} reçu — non téléchargeable]"
    elif genre == "button":
        corps = (m.get("button") or {}).get("text", "")
    elif genre == "interactive":
        i = m.get("interactive") or {}
        corps = (i.get("button_reply") or i.get("list_reply") or {}).get("title", "")
    elif genre == "location":
        loc = m.get("location") or {}
        corps = f"📍 Position : https://maps.google.com/?q={loc.get('latitude')},{loc.get('longitude')}"
    else:
        corps = f"[message {genre} non pris en charge]"
    reponse = db.un("messages", {"wa_message_id": (m.get("context") or {}).get("id")}) if (m.get("context") or {}).get("id") else None
    maintenant = db.maintenant()
    try:
        envoye = datetime.utcfromtimestamp(int(m.get("timestamp"))) if m.get("timestamp") else maintenant
    except Exception:
        envoye = maintenant
    db.inserer("messages", {
        "conversation_id": conv["id"], "direction": "entrant", "auteur_id": None, "corps": corps, "media_url": media_url, "media_type": media_type,
        "media_nom": media_nom, "reponse_a_id": reponse["id"] if reponse else None, "modele": "", "transfere": False, "envoye_at": envoye,
        "distribue_at": maintenant, "lu_at": None, "echec_at": None, "wa_message_id": wa_id, "is_test": False})
    db.maj("conversations", conv["id"], {"dernier_message_at": maintenant, "derniere_entrant_at": maintenant})
    # Notification au responsable (sauf s'il écrit lui-même au numéro de l'hôtel) ; identité masquée : code client ou 4 derniers chiffres
    from . import automations, reglages as reg  # import tardif : évite une dépendance circulaire
    if tel[-8:] != chiffres(reg.lire("responsable_whatsapp"))[-8:] or not tel:
        cl = db.get("clients", conv["client_id"]) if conv.get("client_id") else None
        automations.declencher("message_entrant", expediteur=f"Client {cl['code']}" if cl else f"visiteur •••• {tel[-4:]}", extrait=(corps or "[pièce jointe]")[:80])
    return True


def maj_statut(s: dict) -> bool:
    """Accusé de WhatsApp pour un message envoyé : envoyé / distribué / lu / échec (avec la raison)."""
    msg = db.un("messages", {"wa_message_id": s.get("id")})
    if not msg:
        return False
    try:
        quand = datetime.utcfromtimestamp(int(s.get("timestamp"))) if s.get("timestamp") else db.maintenant()
    except Exception:
        quand = db.maintenant()
    etat = s.get("status")
    if etat == "delivered":
        db.maj("messages", msg["id"], {"distribue_at": quand})
    elif etat == "read":
        db.maj("messages", msg["id"], {"distribue_at": msg.get("distribue_at") or quand, "lu_at": quand})
    elif etat == "failed":
        e = (s.get("errors") or [{}])[0]
        db.maj("messages", msg["id"], {"echec_at": quand, "erreur": str(e.get("error_data", {}).get("details") or e.get("message") or e.get("title") or "Échec d'envoi")[:200]})
    return True


def traiter_webhook(donnees: dict) -> dict:
    """Traite un appel de Meta : messages reçus et accusés. Retourne des compteurs."""
    nouveaux = statuts = 0
    for entree in donnees.get("entry", []):
        for ch in entree.get("changes", []):
            v = ch.get("value", {})
            for m in v.get("messages", []):
                nouveaux += recevoir_message(m, v.get("contacts", []))
            for s in v.get("statuses", []):
                statuts += maj_statut(s)
    return {"messages": nouveaux, "statuts": statuts}
