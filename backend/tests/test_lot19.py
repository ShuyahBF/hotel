"""Lot 19 : SMS de paiement mobile (analyse, rapprochement, confirmation par une personne)."""
import uuid
from datetime import datetime, timedelta, timezone

from app.sms_paiement import analyser, suggerer


def test_analyse_sms():
    a = analyser("OrangeMoney", "Vous avez recu 15 000 FCFA de 70123456. Trans ID: MP2612031234AB. Solde: 20 000 FCFA")
    assert a == {"montant": 15000, "mode": "orange_money", "reference": "MP2612031234AB", "tel": "70123456", "solde": 20000}
    assert analyser("Wave", "Paiement recu: 5.000 F de +226 76 11 22 33")["mode"] == "wave"
    # Argent sorti, SMS promo ou sans montant : jamais gardés
    assert analyser("OrangeMoney", "Vous avez envoye 10 000 FCFA a 70123456") is None
    assert analyser("Moov", "Rechargez 1000 F et gagnez un cadeau") is None
    assert analyser("Wave", "Vous avez recu un message") is None


def test_rapprochement():
    sms = {"montant": 50000, "tel": "70123456", "texte": "recu"}
    fs = [{"id": 1, "numero": "F-1", "solde": 50000, "tel": "70 12 34 56"}, {"id": 2, "numero": "F-2", "solde": 20000, "tel": ""}, {"id": 3, "numero": "F-3", "solde": 80000, "tel": ""}]
    s = suggerer(sms, fs)
    assert s[0]["facture_id"] == 1 and "même téléphone" in s[0]["raisons"]
    assert all(x["facture_id"] != 2 for x in s)       # jamais au-delà du solde


def _facture(client, h, tel):
    c = client.post("/api/clients", headers=h, json={"nom": "SM" + uuid.uuid4().hex[:6].upper(), "prenom": "Test", "telephone": tel}).json()
    f = client.post("/api/factures", headers=h, json={"client_id": c["id"], "type": "facture", "lignes": [{"libelle": "Prestation", "quantite": 1, "pu": 50000}]})
    assert f.status_code in (200, 201), f.text
    return f.json()["id"]


def test_parcours_sms(client, super_h):
    tel = "7" + str(uuid.uuid4().int)[:7]
    fid = _facture(client, super_h, tel)
    quand = (datetime.now(timezone.utc) - timedelta(minutes=30)).isoformat()
    ref = "TX" + uuid.uuid4().hex[:8].upper()
    sms = {"expediteur": "OrangeMoney", "texte": f"Vous avez recu 50 000 FCFA de {tel}. Trans ID: {ref}", "recu_le": quand}
    r = client.post("/api/sms-paiements/lot", headers=super_h, json={"sms": [sms, {"expediteur": "Maman", "texte": "Bonne nuit", "recu_le": quand}]})
    assert r.json() == {"gardes": 1, "doublons": 0, "ignores": 1}
    # Renvoi du même SMS : aucun doublon
    assert client.post("/api/sms-paiements/lot", headers=super_h, json={"sms": [sms]}).json()["doublons"] == 1
    # À vérifier : la facture est proposée, RIEN n'est encaissé tout seul
    a = [x for x in client.get("/api/sms-paiements", headers=super_h).json()["sms"] if x["reference"] == ref][0]
    assert a["propositions"][0]["facture_id"] == fid and a["statut"] == "a_verifier"
    assert client.get(f"/api/factures/{fid}", headers=super_h).json()["solde"] == 50000
    # Une personne confirme : paiement à l'heure du SMS, source « sms », non marqué hors ligne
    c = client.post(f"/api/sms-paiements/{a['id']}/confirmer", headers=super_h, json={"facture_id": fid})
    assert c.status_code == 200, c.text
    assert client.get(f"/api/factures/{fid}", headers=super_h).json()["solde"] == 0
    assert client.post(f"/api/sms-paiements/{a['id']}/confirmer", headers=super_h, json={"facture_id": fid}).status_code == 409
    p = [x for x in client.get("/api/paiements", headers=super_h).json() if x["id"] == c.json()["paiement_id"]][0]
    assert p["source"] == "sms" and p["hors_ligne"] is False


def test_rejet(client, super_h):
    quand = datetime.now(timezone.utc).isoformat()
    ref = "RJ" + uuid.uuid4().hex[:8].upper()
    client.post("/api/sms-paiements/lot", headers=super_h, json={"sms": [{"expediteur": "Wave", "texte": f"Paiement recu 1000 F ID: {ref}", "recu_le": quand}]})
    a = [x for x in client.get("/api/sms-paiements", headers=super_h).json()["sms"] if x["reference"] == ref][0]
    assert client.post(f"/api/sms-paiements/{a['id']}/rejeter", headers=super_h).status_code == 200
    assert client.post(f"/api/sms-paiements/{a['id']}/rejeter", headers=super_h).status_code == 409


def test_analyse_comme_auror():
    """Montant hors solde, solde lu, numéro Orange, promotions écartées (règles reprises d'auRor)."""
    a = analyser("OrangeMoney", "Solde: 20 000 FCFA. Vous avez recu 5 000 FCFA de 70123456")
    assert a["montant"] == 5000 and a["solde"] == 20000 and a["tel"] == "70123456"
    b = analyser("Orange", "Vous avez recu un transfert de 2,150.00 FCFA de 54144722. Votre nouveau solde est 8,300.00 FCFA. MP261113.1339.A12345")
    assert b["montant"] == 2150 and b["solde"] == 8300 and b["reference"] == "MP261113.1339.A12345"
    assert analyser("Orange", "Vous avez recu un bonus de 500 FCFA. Profitez de l'offre, composez *144# valable jusqu au 31 dec, 20%") is None
    assert analyser("Moov", "Versement de 10 000 FCFA effectue sur votre compte")["montant"] == 10000


def test_liste_recapitulatif(client, super_h):
    r = client.get("/api/sms-paiements?statut=tous", headers=super_h).json()
    assert set(r["compteurs"]) == {"a_verifier", "confirme", "rejete", "ignore"} and isinstance(r["operateurs"], list)


def test_notification_doublon_du_sms(client, super_h):
    """Une notification qui double un SMS (même montant, moins de 2 minutes) n'est pas gardée deux fois."""
    base = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
    m = 7000 + int(uuid.uuid4().int % 900)
    sms = {"expediteur": "OrangeMoney", "texte": f"Vous avez recu {m} FCFA de 70123456", "recu_le": base.isoformat()}
    notif = {"expediteur": "Orange Money", "texte": f"Vous avez recu {m} FCFA de 70123456.", "recu_le": (base + timedelta(seconds=40)).isoformat(), "source": "notification"}
    r = client.post("/api/sms-paiements/lot", headers=super_h, json={"sms": [sms, notif]}).json()
    assert r["gardes"] == 1 and r["doublons"] == 1
