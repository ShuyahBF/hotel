"""Tests des intégrations : paiement PawaPay (page hébergée, rappels, relecture) et WhatsApp (webhook, fenêtre de 24 h, modèles, accusés)."""
import hashlib
import hmac
import json
from datetime import date, timedelta

import pytest

from app import config, db, pawapay, whatsapp


# ------------------------------------------------------------------ PawaPay
@pytest.fixture
def pp(monkeypatch):
    """PawaPay « actif » avec un faux serveur PawaPay (aucun appel réseau)."""
    monkeypatch.setattr(config, "PAIEMENT_FOURNISSEUR", "pawapay")
    monkeypatch.setenv("PAWAPAY_API_TOKEN", "jeton-test")
    monkeypatch.setenv("PAWAPAY_CALLBACK_SECRET", "secret-test")
    etat = {"statut": "COMPLETED", "appels": []}

    def faux(methode, chemin, corps=None):
        etat["appels"].append((methode, chemin, corps))
        if chemin == "/v2/paymentpage":
            return 200, {"redirectUrl": "https://pay.pawapay.test/" + corps["depositId"]}
        depot_id = chemin.rsplit("/", 1)[1]
        return 200, {"status": "FOUND", "data": {"depositId": depot_id, "status": etat["statut"], "provider": "ORANGE_BFA", "phoneNumber": "22670112233"}}
    monkeypatch.setattr(pawapay, "appel", faux)
    return etat


def _reservation_publique(client, super_h, numero, jours=300):
    ch = client.post("/api/chambres", headers=super_h, json={"numero": numero, "nom": "Chambre " + numero, "tarif_nuit": 20000}).json()
    arr = date.today() + timedelta(days=jours)
    r = client.post("/api/public/reservations", json={
        "chambre_id": ch["id"], "arrivee": arr.isoformat(), "depart": (arr + timedelta(days=2)).isoformat(), "adultes": 1,
        "client": {"nom": "PAYEUR", "prenom": "Test", "email": f"payeur{numero.lower()}@gmail.com", "telephone": f"+226 70 {abs(hash(numero)) % 90 + 10} {abs(hash(numero + 'x')) % 90 + 10} {abs(hash(numero + 'y')) % 90 + 10}"}}).json()
    return r, f"payeur{numero.lower()}@gmail.com"


def test_pawapay_page_rappel_et_idempotence(client, super_h, pp):
    r, email = _reservation_publique(client, super_h, "PP-1")
    rep = client.post(f"/api/public/reservations/{r['code']}/paiement", json={"verification": email, "mode": "orange_money"})
    assert rep.status_code == 200, rep.text
    d = rep.json()
    assert d["fournisseur"] == "pawapay" and d["redirect_url"].startswith("https://pay.pawapay.test/") and d["montant"] == r["acompte_demande"]
    corps = pp["appels"][0][2]
    assert corps["amountDetails"] == {"amount": str(r["acompte_demande"]), "currency": "XOF"} and corps["country"] == "BFA"
    assert corps["returnUrl"].endswith(f"/ma-reservation/{r['code']}?depositId={d['deposit_id']}")
    # Rien n'est payé tant que l'opérateur n'a pas confirmé
    assert client.get(f"/api/public/reservations/{r['code']}", params={"verification": email}).json()["statut"] == "en_attente"
    # Rappel avec un mauvais secret : refusé
    assert client.post("/api/webhooks/pawapay/deposits/faux", json={"depositId": d["deposit_id"], "status": "COMPLETED"}).status_code == 403
    # Rappel correct, envoyé deux fois : un seul paiement
    for _ in range(2):
        assert client.post("/api/webhooks/pawapay/deposits/secret-test", json={"depositId": d["deposit_id"], "status": "COMPLETED", "provider": "ORANGE_BFA", "phoneNumber": "22670112233"}).json()["statut"] == "reussi"
    paiements = [p for p in db.liste("paiements", {"reservation_id": db.un("reservations", {"code": r["code"]})["id"]})]
    assert len(paiements) == 1 and paiements[0]["mode"] == "orange_money" and paiements[0]["source"] == "en_ligne" and paiements[0]["montant"] == d["montant"]
    assert client.get(f"/api/public/reservations/{r['code']}", params={"verification": email}).json()["statut"] == "confirmee"
    # Le numéro complet n'est jamais gardé
    assert db.get("depots_pawapay", d["deposit_id"])["telephone"] == "2233"


def test_pawapay_relecture_au_retour_et_echec(client, super_h, pp):
    r, email = _reservation_publique(client, super_h, "PP-2", 320)
    d = client.post(f"/api/public/reservations/{r['code']}/paiement", json={"verification": email, "mode": "orange_money"}).json()
    # Le rappel n'est pas arrivé : au retour du client, le site relit le dépôt chez PawaPay
    pp["statut"] = "PROCESSING"
    assert client.get(f"/api/public/paiements/{d['deposit_id']}", params={"verification": email}).json()["statut"] == "en_attente"
    pp["statut"] = "COMPLETED"
    rep = client.get(f"/api/public/paiements/{d['deposit_id']}", params={"verification": email}).json()
    assert rep["statut"] == "reussi" and rep["reservation"]["statut"] == "confirmee"
    # Mauvaise vérification : refusé
    assert client.get(f"/api/public/paiements/{d['deposit_id']}", params={"verification": "autre@x.com"}).status_code == 404
    # Échec : aucun paiement
    r2, email2 = _reservation_publique(client, super_h, "PP-3", 340)
    d2 = client.post(f"/api/public/reservations/{r2['code']}/paiement", json={"verification": email2, "mode": "orange_money"}).json()
    ech = client.post("/api/webhooks/pawapay/deposits/secret-test", json={"depositId": d2["deposit_id"], "status": "FAILED", "failureReason": {"failureMessage": "Solde insuffisant"}}).json()
    assert ech["statut"] == "echoue" and db.get("depots_pawapay", d2["deposit_id"])["message"] == "Solde insuffisant"
    assert not db.liste("paiements", {"reservation_id": db.un("reservations", {"code": r2["code"]})["id"]})


def test_etat_paiement_en_ligne_admin(client, super_h, pp):
    e = client.get("/api/paiement-en-ligne/etat", headers=super_h).json()
    assert e["fournisseur"] == "pawapay" and e["cle_definie"] and e["rappel_depots"].endswith("/api/webhooks/pawapay/deposits/secret-test")
    assert client.get("/api/public/hotel").json()["paiement_fournisseur"] == "pawapay"


# ------------------------------------------------------------------ WhatsApp
@pytest.fixture
def wa(monkeypatch):
    """WhatsApp configuré avec un faux serveur Meta (aucun appel réseau)."""
    for k, v in {"WHATSAPP_TOKEN": "jeton", "WHATSAPP_PHONE_NUMBER_ID": "111", "WHATSAPP_WABA_ID": "222", "WHATSAPP_VERIFY_TOKEN": "verif",
                 "WHATSAPP_APP_SECRET": "appsecret"}.items():
        monkeypatch.setenv(k, v)
    from app import cache
    cache.vider("wa_modeles")
    envoyes = []

    def faux(methode, chemin, corps=None, params=None):
        if chemin.endswith("/messages"):
            if envoyes and envoyes[-1].get("echec_suivant"):
                envoyes.pop()
                return 400, {"error": {"message": "Message hors fenêtre", "error_data": {"details": "Re-engagement message"}}}
            envoyes.append(corps)
            return 200, {"messages": [{"id": f"wamid.ENVOI{len(envoyes)}"}]}
        if chemin.endswith("/message_templates"):
            return 200, {"data": [{"name": "rappel_arrivee", "language": "fr", "category": "UTILITY", "status": "APPROVED", "components": [
                {"type": "BODY", "text": "Bonjour {{1}}, nous vous attendons le {{2}}."}, {"type": "FOOTER", "text": "Hôtel"}]}]}
        if chemin == "/MEDIA1":
            return 200, {"url": "https://lookaside.test/media1"}
        return 404, {}
    monkeypatch.setattr(whatsapp, "appel_graph", faux)
    monkeypatch.setattr(whatsapp, "telecharger", lambda url: b"\xff\xd8\xff\xe0fausse-image")
    return envoyes


def _appel_meta(client, payload, secret="appsecret", signature=None):
    corps = json.dumps(payload).encode()
    sig = signature or "sha256=" + hmac.new(secret.encode(), corps, hashlib.sha256).hexdigest()
    return client.post("/api/webhooks/whatsapp", content=corps, headers={"X-Hub-Signature-256": sig, "Content-Type": "application/json"})


def _entrant(num, wa_id, texte="Bonjour", nom="Client WA", genre="text", extra=None):
    m = {"from": num, "id": wa_id, "timestamp": str(int(date.today().strftime("%s")) if False else 1790000000), "type": genre}
    m.update(extra or {"text": {"body": texte}})
    return {"entry": [{"changes": [{"value": {"contacts": [{"wa_id": num, "profile": {"name": nom}}], "messages": [m]}}]}]}


def test_webhook_verification_et_signature(client, wa):
    assert client.get("/api/webhooks/whatsapp", params={"hub.mode": "subscribe", "hub.verify_token": "verif", "hub.challenge": "1234"}).text == "1234"
    assert client.get("/api/webhooks/whatsapp", params={"hub.mode": "subscribe", "hub.verify_token": "faux", "hub.challenge": "1"}).status_code == 403
    assert _appel_meta(client, {"entry": []}, signature="sha256=faux").status_code == 403
    assert _appel_meta(client, {"entry": []}).status_code == 200


def test_reception_fenetre_envoi_modele_et_accuses(client, super_h, wa):
    # Client connu par son numéro (8 derniers chiffres, quel que soit le format)
    cl = client.post("/api/clients", headers=super_h, json={"nom": "WHATSAPPEUR", "prenom": "Awa", "telephone": "+226 70 55 66 77", "email": "wa1@gmail.com"}).json()
    r = _appel_meta(client, _entrant("22670556677", "wamid.IN1", "Avez-vous une chambre ?"))
    assert r.json()["messages"] == 1
    # Le même message reçu deux fois n'est enregistré qu'une fois
    assert _appel_meta(client, _entrant("22670556677", "wamid.IN1", "Avez-vous une chambre ?")).json()["messages"] == 0
    contacts = client.get("/api/messagerie/contacts", headers=super_h).json()
    c = next(x for x in contacts if x["client_id"] == cl["id"] and x["id"])
    assert c["canal"] == "whatsapp" and c["non_lus"] == 1 and c["whatsapp"]["fenetre_ouverte"] is False or c["whatsapp"]["actif"]
    # La fenêtre de 24 h s'ouvre à la réception : on remonte l'heure du message pour les deux cas
    db.maj("conversations", c["id"], {"derniere_entrant_at": db.maintenant()})
    rep = client.post(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h, json={"corps": "Oui, nous avons de la place."})
    assert rep.status_code == 200 and rep.json()["statut"] == "envoye"
    assert wa[-1]["to"] == "22670556677" and wa[-1]["text"]["body"].startswith("Oui") and wa[-1]["type"] == "text"
    # Accusés : distribué puis lu
    def statut(etat):
        return _appel_meta(client, {"entry": [{"changes": [{"value": {"statuses": [{"id": "wamid.ENVOI1", "status": etat, "timestamp": "1790000100"}]}}]}]})
    statut("delivered")
    assert client.get(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h).json()["messages"][-1]["statut"] == "distribue"
    statut("read")
    assert client.get(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h).json()["messages"][-1]["statut"] == "lu"
    # Fenêtre fermée : texte refusé (409), modèle accepté
    db.maj("conversations", c["id"], {"derniere_entrant_at": db.maintenant() - timedelta(hours=30)})
    ferme = client.post(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h, json={"corps": "Rappel"})
    assert ferme.status_code == 409 and "24 h" in ferme.json()["detail"]
    modeles = client.get("/api/whatsapp/modeles", headers=super_h).json()
    assert modeles[0]["nom"] == "rappel_arrivee" and modeles[0]["nb_variables"] == 2
    assert client.post(f"/api/messagerie/conversations/{c['id']}/modele-whatsapp", headers=super_h, json={"nom": "rappel_arrivee", "langue": "fr", "variables": ["Awa"]}).status_code == 400
    ok = client.post(f"/api/messagerie/conversations/{c['id']}/modele-whatsapp", headers=super_h, json={"nom": "rappel_arrivee", "langue": "fr", "variables": ["Awa", "12/12/2026"]})
    assert ok.status_code == 200 and ok.json()["corps"] == "Bonjour Awa, nous vous attendons le 12/12/2026."
    assert wa[-1]["type"] == "template" and wa[-1]["template"]["components"][0]["parameters"][1]["text"] == "12/12/2026"
    # Échec d'envoi signalé par WhatsApp : le message reste avec le statut « échec » et la raison
    statut2 = _appel_meta(client, {"entry": [{"changes": [{"value": {"statuses": [{"id": "wamid.ENVOI2", "status": "failed", "timestamp": "1790000200", "errors": [{"title": "Numéro sans WhatsApp"}]}]}}]}]})
    dernier = client.get(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h).json()["messages"][-1]
    assert dernier["statut"] == "echec" and "WhatsApp" in dernier["erreur"]


def test_numero_inconnu_media_et_blocage(client, super_h, wa):
    # Numéro inconnu : conversation « visiteur » au nom du profil WhatsApp ; image reçue téléchargée et rangée dans MongoDB
    entrant = _entrant("22671998877", "wamid.IN2", nom="Prospect Inconnu", genre="image", extra={"image": {"id": "MEDIA1", "mime_type": "image/jpeg", "caption": "Voici ma pièce"}})
    assert _appel_meta(client, entrant).json()["messages"] == 1
    c = next(x for x in client.get("/api/messagerie/contacts", headers=super_h).json() if x["nom"] == "Prospect Inconnu")
    assert c["canal"] == "whatsapp" and c["client_id"] is None
    msgs = client.get(f"/api/messagerie/conversations/{c['id']}/messages", headers=super_h).json()["messages"]
    assert msgs[0]["media_type"] == "image" and msgs[0]["corps"] == "Voici ma pièce" and client.get(msgs[0]["media_url"]).status_code == 200
    # Contact bloqué : ses messages sont ignorés
    assert client.patch(f"/api/messagerie/conversations/{c['id']}", headers=super_h, json={"bloque": True}).json()["bloque"]
    assert _appel_meta(client, _entrant("22671998877", "wamid.IN3", "Encore moi")).json()["messages"] == 0


def test_etat_whatsapp(client, super_h, wa):
    e = client.get("/api/whatsapp/etat", headers=super_h).json()
    assert e["configure"] and e["signature_activee"] and e["adresse_webhook"].endswith("/api/webhooks/whatsapp")


def test_envoi_groupe_whatsapp(client, super_h, wa):
    """Envoi groupé : texte libre refusé hors fenêtre (compté), modèle Meta envoyé aux contacts joignables par WhatsApp."""
    a = client.post("/api/clients", headers=super_h, json={"nom": "GROUPEA", "prenom": "Un", "telephone": "+226 70 31 32 33", "email": "ga@gmail.com"}).json()
    b = client.post("/api/clients", headers=super_h, json={"nom": "GROUPEB", "prenom": "Deux", "telephone": "12", "email": "gb@gmail.com"}).json()
    r = client.post("/api/messagerie/envoi-groupe", headers=super_h, json={"client_ids": [a["id"], b["id"]], "corps": "Promo !"}).json()
    assert r["fenetre_fermee"] == 1 and r["envoyes"] == 1  # A : fenêtre fermée ; B : pas de numéro WhatsApp → message interne
    r = client.post("/api/messagerie/envoi-groupe", headers=super_h, json={"client_ids": [a["id"], b["id"]],
                    "whatsapp": {"nom": "rappel_arrivee", "langue": "fr", "variables": ["{{nom}}", "demain"]}}).json()
    assert r["envoyes"] == 1 and r["sans_whatsapp"] == 1
    assert wa[-1]["type"] == "template" and wa[-1]["template"]["components"][0]["parameters"][0]["text"] == "Un GROUPEA"
