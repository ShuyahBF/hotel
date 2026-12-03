"""Automations : notifications WhatsApp au RESPONSABLE de l'hôtel (contact réglé dans Paramètres) sur des événements.

Fonctionnement : le code métier appelle `declencher("evenement", **valeurs)` ; si l'automation de cet événement est ACTIVE, le message
(texte personnalisable avec des {variables}) part vers le numéro du responsable. Jamais d'exception vers l'appelant : une panne WhatsApp
ne bloque ni une réservation ni un paiement ; chaque envoi est tracé dans le journal (envoyé / échec / ignoré).
Confidentialité : les messages ne citent que le CODE client (« Client C0042 »), jamais le nom ni les coordonnées.
Hors fenêtre de 24 h de WhatsApp, un message libre peut être refusé : renseignez alors un MODÈLE approuvé par Meta (1 variable = le texte)."""
import logging
import os
from concurrent.futures import ThreadPoolExecutor

from . import db, modes, reglages, whatsapp

log = logging.getLogger("hotel.automations")

# Événement → (libellé, texte par défaut, variables disponibles)
EVENEMENTS = {
    "reservation_creee": ("Nouvelle réservation (réception)", "🛎️ Nouvelle réservation {code} : {client}, chambre {chambre}, du {arrivee} au {depart} ({montant} FCFA).", "code, client, chambre, arrivee, depart, montant"),
    "reservation_en_ligne": ("Nouvelle réservation en ligne", "🌐 Réservation en ligne {code} : {client}, chambre {chambre}, du {arrivee} au {depart} ({montant} FCFA).", "code, client, chambre, arrivee, depart, montant"),
    "reservation_annulee": ("Réservation annulée", "❌ Réservation {code} annulée ({chambre}).", "code, chambre"),
    "arrivee": ("Arrivée d'un client", "🔑 Arrivée : {client} en chambre {chambre} (séjour {code}, départ le {depart}).", "code, client, chambre, depart"),
    "depart": ("Départ d'un client", "👋 Départ : {client}, chambre {chambre} (séjour {code}). Solde restant : {solde} FCFA.", "code, client, chambre, solde"),
    "paiement_recu": ("Paiement reçu", "💰 Paiement de {montant} FCFA reçu ({mode}) pour {code}.", "code, montant, mode"),
    "facture_emise": ("Facture émise", "🧾 Facture {numero} émise : {montant} FCFA ({client}).", "numero, client, montant"),
    "plafond_depasse": ("Plafond de crédit d'une entreprise dépassé", "⚠️ Plafond dépassé pour {entreprise} : encours {encours} FCFA, plafond {plafond} FCFA.", "entreprise, encours, plafond"),
    "avis_negatif": ("Avis négatif d'un client (enquête de satisfaction)", "😞 Avis négatif : {client}, chambre {chambre}, note moyenne {montant}/5. « {extrait} »", "client, chambre, montant (note), extrait"),
    "message_entrant": ("Nouveau message WhatsApp d'un client", "💬 Nouveau message WhatsApp de {expediteur} : « {extrait} »", "expediteur, extrait"),
}

SYNCHRONE = os.getenv("HOTEL_SANS_LIMITE") == "1"  # tests : envoi immédiat ; sinon en arrière-plan (réseau lent)
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="automations")


def config() -> dict:
    """Réglage de chaque automation : {evenement: {actif, texte, modele, langue}} (valeurs par défaut incluses)."""
    enreg = reglages.lire("automations") or {}
    return {k: {"actif": bool((enreg.get(k) or {}).get("actif", False)), "texte": (enreg.get(k) or {}).get("texte") or v[1],
                "modele": (enreg.get(k) or {}).get("modele", ""), "langue": (enreg.get(k) or {}).get("langue", "fr")}
            for k, v in EVENEMENTS.items()}


def _journaliser(evenement: str, statut: str, detail: str = "") -> None:
    """Trace d'un envoi ; le journal est borné (les plus anciennes lignes sont supprimées au-delà de 1 000)."""
    db.inserer("automations_journal", {"evenement": evenement, "statut": statut, "detail": detail[:300], "cree_le": db.maintenant()})
    if db.compter("automations_journal") > 1000:
        anciens = [d["_id"] for d in db.col("automations_journal").find({}, {"_id": 1}).sort("_id", 1).limit(200)]
        db.supprimer("automations_journal", {"_id": {"$in": anciens}})


def _envoyer(evenement: str, texte: str, modele: str, langue: str, tel: str) -> None:
    """Envoi effectif (texte libre, ou modèle Meta si renseigné) ; l'issue est journalisée."""
    try:
        if modele and not whatsapp.via_liluvine():  # par Liluvine, SAWALI choisit lui-même le modèle
            whatsapp.envoyer_modele(tel, modele, langue or "fr", [texte[:900]])
        else:
            whatsapp.envoyer_texte(tel, texte)
        _journaliser(evenement, "envoye", texte)
    except Exception as e:  # noqa: BLE001 — jamais d'exception vers l'appelant
        log.warning("automation %s : %s", evenement, e)
        _journaliser(evenement, "echec", str(e)[:200])


def declencher(evenement: str, **valeurs) -> None:
    """Notifie le responsable si l'automation est active. Ne lève JAMAIS d'exception."""
    try:
        if evenement not in EVENEMENTS or not modes.autorise("automations"):
            return
        c = config()[evenement]
        if not c["actif"]:
            return
        tel = (reglages.lire("responsable_whatsapp") or "").strip()
        if not tel:
            _journaliser(evenement, "ignore", "Aucun numéro de responsable dans les Paramètres.")
            return
        if not whatsapp.actif():
            _journaliser(evenement, "ignore", "WhatsApp n'est pas configuré.")
            return
        # Variables manquantes laissées vides plutôt que de faire échouer le message
        texte = c["texte"].format_map({k: "" for k in ("code", "client", "chambre", "arrivee", "depart", "montant", "solde", "mode", "numero",
                                                       "entreprise", "encours", "plafond", "expediteur", "extrait")} | {k: v for k, v in valeurs.items()})
        if SYNCHRONE:
            _envoyer(evenement, texte, c["modele"], c["langue"], tel)
        else:
            _pool.submit(_envoyer, evenement, texte, c["modele"], c["langue"], tel)
    except Exception as e:  # noqa: BLE001
        log.warning("automation %s ignorée : %s", evenement, e)


def envoyer_test(u: dict) -> str:
    """Message d'essai au responsable (renvoie une erreur lisible si WhatsApp ou le numéro manque)."""
    tel = (reglages.lire("responsable_whatsapp") or "").strip()
    if not tel:
        raise ValueError("Renseignez d'abord le numéro WhatsApp du responsable.")
    if not whatsapp.actif():
        raise ValueError("WhatsApp n'est pas configuré (ou n'est pas inclus dans le mode de l'hôtel).")
    whatsapp.envoyer_texte(tel, f"✅ Test des automations de {reglages.lire('hotel_nom')} : ce numéro recevra les notifications activées.")
    return tel
