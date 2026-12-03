"""Paiement en ligne PawaPay (Mobile Money) : page de paiement hébergée « Payment Page » v2, comme dans SAWALI.

Principe (recommandation PawaPay) : on ENREGISTRE le dépôt (`depositId`) AVANT d'appeler PawaPay ; le client règle sur la page de PawaPay
(numéro + code secret), puis revient sur le site ; le résultat arrive par le rappel (webhook) et, au retour du client, par une relecture
directe du dépôt. Le paiement n'est créé qu'UNE fois (dépôt « appliqué »), même si le rappel arrive plusieurs fois.

Variables d'environnement (jamais dans le dépôt) : HOTEL_PAIEMENT_FOURNISSEUR=pawapay, PAWAPAY_API_TOKEN, PAWAPAY_ENV (sandbox | production),
PAWAPAY_CALLBACK_SECRET (secret de l'adresse du rappel), PAWAPAY_COUNTRY (BFA par défaut)."""
import os
import uuid
from datetime import date

import httpx

from . import config, db

HOTES = {"sandbox": "https://api.sandbox.pawapay.io", "production": "https://api.pawapay.io"}
DEVISES = {"BFA": "XOF", "CIV": "XOF", "SEN": "XOF", "MLI": "XOF", "BEN": "XOF", "TGO": "XOF", "NER": "XOF", "CMR": "XAF", "COD": "CDF", "GHA": "GHS"}
STATUTS = {"COMPLETED": "reussi", "FAILED": "echoue", "REJECTED": "echoue", "ACCEPTED": "en_attente", "PROCESSING": "en_attente",
           "SUBMITTED": "en_attente", "PENDING": "en_attente"}


def reglages() -> dict:
    """Réglages lus à chaque appel (modifiables dans Render sans redémarrage du code)."""
    return {"env": os.getenv("PAWAPAY_ENV", "sandbox").lower(), "token": os.getenv("PAWAPAY_API_TOKEN", ""),
            "secret": os.getenv("PAWAPAY_CALLBACK_SECRET", ""), "pays": os.getenv("PAWAPAY_COUNTRY", "BFA").upper()}


def actif() -> bool:
    """Vrai si PawaPay est choisi comme fournisseur, qu'une clé API est configurée ET que la fonction est incluse dans le mode (PRO ou Business)."""
    from . import modes  # import tardif : évite une dépendance circulaire
    return config.PAIEMENT_FOURNISSEUR == "pawapay" and bool(reglages()["token"]) and modes.autorise("pawapay")


def appel(methode: str, chemin: str, corps: dict | None = None) -> tuple[int, dict]:
    """Appel HTTP vers PawaPay : retourne (code HTTP, JSON). Isolé dans une fonction pour être remplacé dans les tests."""
    r = reglages()
    hote = HOTES.get(r["env"], HOTES["sandbox"])
    with httpx.Client(timeout=20) as http:
        rep = http.request(methode, hote + chemin, json=corps, headers={"Authorization": f"Bearer {r['token']}"})
    try:
        return rep.status_code, rep.json()
    except Exception:
        return rep.status_code, {"raw": rep.text[:300]}


def _texte(champ) -> str | None:
    """Les raisons d'échec de PawaPay v2 sont des objets : on en tire un texte lisible."""
    if champ is None:
        return None
    if isinstance(champ, dict):
        return str(champ.get("failureMessage") or champ.get("failureCode") or champ.get("message") or champ)[:200]
    return str(champ)[:200]


def mode_depuis_operateur(provider: str | None) -> str:
    """Code opérateur PawaPay (« ORANGE_BFA », « MOOV_BFA »…) → mode de paiement de l'hôtel."""
    p = (provider or "").upper()
    if p.startswith("ORANGE"):
        return "orange_money"
    if p.startswith("MOOV"):
        return "moov_money"
    if p.startswith("WAVE"):
        return "wave"
    return "mobile_money"


def creer_page(reservation: dict, montant: int, retour: str, telephone: str | None = None) -> dict:
    """Crée la page de paiement hébergée. Retourne {deposit_id, redirect_url}. Lève RuntimeError avec un message lisible en cas d'échec."""
    r = reglages()
    depot_id = str(uuid.uuid4())
    # 1) le dépôt est enregistré AVANT l'appel (jamais perdre la trace d'un depositId)
    db.col("depots_pawapay").insert_one({
        "_id": depot_id, "reservation_id": reservation["id"], "montant": montant, "statut": "initie", "api_statut": None, "message": None,
        "provider": None, "telephone": None, "applique": False, "environnement": r["env"], "cree_le": db.maintenant(), "maj_le": db.maintenant()})
    corps = {"depositId": depot_id, "returnUrl": retour.replace("{id}", depot_id), "country": r["pays"], "reason": f"Hotel {reservation['code']}"[:50],
             "amountDetails": {"amount": str(int(montant)), "currency": DEVISES.get(r["pays"], "XOF")}}
    chiffres = "".join(c for c in (telephone or "") if c.isdigit())
    if len(chiffres) >= 8:
        corps["phoneNumber"] = chiffres
    try:
        code, rep = appel("POST", "/v2/paymentpage", corps)
    except Exception as e:
        db.maj("depots_pawapay", depot_id, {"statut": "echoue", "message": f"Erreur réseau : {str(e)[:150]}"})
        raise RuntimeError("PawaPay est injoignable pour le moment. Réessayez dans quelques instants.")
    url = (rep or {}).get("redirectUrl")
    if not url:
        msg = _texte((rep or {}).get("failureReason") or (rep or {}).get("message")) or "PawaPay n'a pas renvoyé de page de paiement."
        db.maj("depots_pawapay", depot_id, {"statut": "echoue", "api_statut": "PAYMENT_PAGE_REJECTED", "message": msg})
        raise RuntimeError(msg)
    db.maj("depots_pawapay", depot_id, {"redirect_url": url})
    return {"deposit_id": depot_id, "redirect_url": url}


def appliquer(donnees: dict) -> dict | None:
    """Applique l'état d'un dépôt (rappel ou relecture) : met à jour le dépôt ; si « COMPLETED », crée le paiement et confirme la réservation, UNE seule fois.
    Retourne le dépôt à jour (None si le dépôt est inconnu)."""
    depot_id = donnees.get("depositId") or donnees.get("deposit_id")
    depot = db.get("depots_pawapay", depot_id) if depot_id else None
    if not depot:
        return None
    api = (donnees.get("status") or "").upper()
    statut = STATUTS.get(api, depot["statut"])
    if depot["statut"] == "reussi":
        statut = "reussi"  # un dépôt réussi ne repasse jamais en échec
    champs = {"statut": statut, "api_statut": api or depot.get("api_statut"), "maj_le": db.maintenant()}
    msg = _texte(donnees.get("failureReason") or donnees.get("rejectionReason"))
    if msg:
        champs["message"] = msg
    if donnees.get("provider"):
        champs["provider"] = donnees["provider"]
    if donnees.get("phoneNumber"):
        champs["telephone"] = str(donnees["phoneNumber"])[-4:]  # on ne garde que les 4 derniers chiffres
    db.maj("depots_pawapay", depot_id, champs)
    if statut == "reussi":
        # « appliqué » posé de façon atomique : deux rappels simultanés ne créent qu'un seul paiement
        pris = db.col("depots_pawapay").update_one({"_id": depot_id, "applique": {"$ne": True}}, {"$set": {"applique": True}})
        if pris.modified_count:
            _creer_paiement({**depot, **champs, "id": depot_id})
    return db.get("depots_pawapay", depot_id)


def _creer_paiement(depot: dict) -> None:
    """Crée le paiement « en ligne » et confirme la réservation si l'acompte demandé est atteint."""
    from .serial import paye_reservation
    r = db.get("reservations", depot["reservation_id"])
    if not r:
        return
    db.inserer("paiements", {
        "facture_id": None, "reservation_id": r["id"], "montant": depot["montant"], "mode": mode_depuis_operateur(depot.get("provider")),
        "reference": f"PP-{depot['id'][:8].upper()}", "statut": "reussi", "source": "en_ligne", "encaisse_par_id": None,
        "cree_le": db.maintenant(), "is_test": False})
    if r["statut"] == "en_attente" and paye_reservation(r["id"]) >= r.get("acompte_demande", 0):
        db.maj("reservations", r["id"], {"statut": "confirmee"})
    from . import automations  # import tardif : évite une dépendance circulaire
    automations.declencher("paiement_recu", code=r["code"], montant=depot["montant"], mode=mode_depuis_operateur(depot.get("provider")))


def relire(depot_id: str) -> dict | None:
    """Relit l'état du dépôt chez PawaPay (au retour du client, si le rappel n'est pas encore arrivé) et l'applique."""
    depot = db.get("depots_pawapay", depot_id)
    if not depot or depot["statut"] != "en_attente" and depot["statut"] != "initie":
        return depot
    try:
        code, rep = appel("GET", f"/v2/deposits/{depot_id}")
    except Exception:
        return depot
    entree = (rep or {}).get("data") if (rep or {}).get("status") == "FOUND" else (rep if (rep or {}).get("depositId") else {})
    if entree:
        return appliquer(entree)
    return depot
