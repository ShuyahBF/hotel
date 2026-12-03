"""Compte du client en temps réel sur le TÉLÉVISEUR de la chambre.

À l'arrivée, un code à 6 chiffres est généré et envoyé au client sur WhatsApp. Dans la chambre, la page /tv demande le NUMÉRO DE CHAMBRE et ce CODE
puis affiche le séjour, le dû, le payé et les extras, rafraîchis automatiquement. Le serveur ne garde que l'empreinte du code (jamais le code),
le code expire le lendemain du départ, 5 essais ratés bloquent la chambre 15 minutes, et la page n'affiche AUCUNE identité (pas de nom du client)."""
import hashlib
import os
import secrets
from datetime import datetime, timedelta

from . import db, modes, reglages, security, whatsapp

MAX_ECHECS = 5
BLOCAGE_MIN = 15
MAX_SESSIONS = 3  # téléviseurs connectés en même temps pour un séjour


def _empreinte(jeton: str) -> str:
    return hashlib.sha256(jeton.encode()).hexdigest()


def _adresse() -> str:
    base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    return f"{base}/tv" if base else "/tv"


def preparer_acces(r: dict, client: dict, chambre: dict) -> dict:
    """Génère un nouveau code pour le séjour, l'envoie au client par WhatsApp et retourne l'état :
    {actif, envoye, code (seulement si l'envoi a échoué, pour que la réception le communique), erreur}."""
    if not modes.autorise("tv"):
        return {"actif": False}
    code = f"{secrets.randbelow(10**6):06d}"
    expire = (datetime.fromisoformat(r["date_depart"]) + timedelta(days=1)).isoformat()
    db.maj("reservations", r["id"], {"tv_code_hash": security.hacher(code), "tv_code_expire": expire, "tv_echecs": 0, "tv_bloque_jusqu": None, "tv_sessions": []})
    res = {"actif": True, "envoye": False, "code": code, "erreur": ""}
    tel = (client.get("telephone") or "").strip()
    if not tel:
        res["erreur"] = "Le client n'a pas de numéro de téléphone : communiquez-lui le code."
        return res
    if not whatsapp.actif():
        res["erreur"] = "WhatsApp n'est pas actif : communiquez le code au client."
        return res
    try:
        modele = reglages.lire("tv_modele_wa")
        if modele and not whatsapp.via_liluvine():  # message initié par l'hôtel hors fenêtre de 24 h : modèle Meta approuvé (variables : chambre, code, adresse)
            whatsapp.envoyer_modele(tel, modele, reglages.lire("tv_modele_langue") or "fr", [chambre["numero"], code, _adresse()])
        else:
            whatsapp.envoyer_texte(tel, f"Bienvenue à {reglages.lire('hotel_nom')} ! Pour suivre votre compte (dû, payé, extras) sur le téléviseur de votre chambre {chambre['numero']} : "
                                        f"ouvrez {_adresse()}, saisissez le numéro de chambre et le code {code}. Ce code est personnel.")
        res.update(envoye=True, code=None)
    except Exception as e:  # noqa: BLE001
        res["erreur"] = f"Envoi WhatsApp impossible ({str(e)[:100]}) : communiquez le code au client."
    return res


def ouvrir_session(numero_chambre: str, code: str) -> tuple[dict, str]:
    """Vérifie chambre + code ; retourne (séjour, jeton de session). Lève ValueError(message) sinon.
    Le message est volontairement le même pour une chambre inconnue et un mauvais code."""
    refus = ValueError("Numéro de chambre ou code incorrect.")
    ch = db.un("chambres", {"numero": numero_chambre.strip()})
    r = db.un("reservations", {"chambre_id": ch["id"], "statut": "arrivee"}) if ch else None
    if not r or not r.get("tv_code_hash"):
        raise refus
    if r.get("tv_bloque_jusqu") and r["tv_bloque_jusqu"] > db.maintenant().isoformat():
        raise ValueError("Trop d'essais : réessayez dans quelques minutes ou demandez un nouveau code à la réception.")
    if r["tv_code_expire"] < db.aujourdhui():
        raise refus
    if not security.verifier(code.strip(), r["tv_code_hash"]):
        echecs = int(r.get("tv_echecs") or 0) + 1
        champs = {"tv_echecs": echecs}
        if echecs >= MAX_ECHECS:
            champs.update(tv_echecs=0, tv_bloque_jusqu=(db.maintenant() + timedelta(minutes=BLOCAGE_MIN)).isoformat())
        db.maj("reservations", r["id"], champs)
        raise refus
    jeton = secrets.token_urlsafe(24)
    db.maj("reservations", r["id"], {"tv_echecs": 0, "tv_sessions": [*(r.get("tv_sessions") or [])[-(MAX_SESSIONS - 1):], _empreinte(jeton)]})
    return r, jeton


def sejour_de_jeton(jeton: str) -> dict | None:
    """Séjour en cours dont une session TV porte ce jeton (None si inconnu, terminé ou code expiré)."""
    if not jeton:
        return None
    r = db.un("reservations", {"statut": "arrivee", "tv_sessions": _empreinte(jeton)})
    return r if r and r.get("tv_code_expire", "") >= db.aujourdhui() else None


def etat_compte(r: dict) -> dict:
    """Compte du séjour : hébergement, extras (prestations terminées), total dû, payé, solde, derniers paiements. Aucune identité."""
    from .routes.factures import ligne_service
    from .routes.paiements import MODES_LIBELLES
    ch = db.get("chambres", r["chambre_id"])
    extras = [ligne_service(s, ch) | {"date": s["date_prevue"]} for s in db.liste("services", {"reservation_id": r["id"], "statut": "termine", "montant": {"$gt": 0}}, [("_id", db.ASC)])]
    paiements = db.liste("paiements", {"reservation_id": r["id"], "statut": "reussi"}, [("cree_le", db.ASC)])
    total_extras = sum(e["pu"] for e in extras)
    paye = sum(p["montant"] for p in paiements)
    du = r["montant_total"] + total_extras
    return {"hotel": reglages.lire("hotel_nom"), "devise": reglages.lire("devise"), "chambre": ch["numero"], "chambre_nom": ch["nom"],
            "arrivee": r["date_arrivee"], "depart": r["date_depart"],
            "nuits": (datetime.fromisoformat(r["date_depart"]) - datetime.fromisoformat(r["date_arrivee"])).days,
            "hebergement": r["montant_total"], "extras": [{"libelle": e["libelle"], "montant": e["pu"], "date": e["date"]} for e in extras], "total_extras": total_extras,
            "total_du": du, "paye": paye, "solde": max(0, du - paye), "facture_a_societe": bool(r.get("entreprise_id")),
            "paiements": [{"date": p["cree_le"].isoformat()[:10], "montant": p["montant"], "mode": MODES_LIBELLES.get(p["mode"], p["mode"])} for p in paiements[-8:]],
            "maintenant": db.maintenant().isoformat()}
