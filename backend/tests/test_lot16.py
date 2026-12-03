"""Lot 16 : un paiement envoyé après coup garde l'heure réelle de l'encaissement (hors connexion)."""
import uuid
from datetime import datetime, timedelta, timezone


def _facture(client, h) -> int:
    """Crée un client puis une facture émise de 50 000 FCFA (ligne libre) et retourne son id."""
    c = client.post("/api/clients", headers=h, json={"nom": "HL" + uuid.uuid4().hex[:6].upper(), "prenom": "Test", "telephone": "7" + str(uuid.uuid4().int)[:7]}).json()
    f = client.post("/api/factures", headers=h, json={"client_id": c["id"], "type": "facture",
                                                       "lignes": [{"libelle": "Prestation", "quantite": 1, "pu": 50000}]})
    assert f.status_code in (200, 201), f.text
    return f.json()["id"]


def test_heure_reelle_conservee(client, super_h):
    fid = _facture(client, super_h)
    avant = datetime.now(timezone.utc) - timedelta(hours=3)
    r = client.post("/api/paiements", headers=super_h, json={"facture_id": fid, "montant": 10000, "mode": "especes", "encaisse_le": avant.isoformat()})
    assert r.status_code == 200, r.text
    assert r.json()["hors_ligne"] is True
    assert r.json()["cree_le"][:13] == avant.strftime("%Y-%m-%dT%H")


def test_date_future_ou_trop_ancienne_refusee(client, super_h):
    fid = _facture(client, super_h)
    for d in (datetime.now(timezone.utc) + timedelta(hours=2), datetime.now(timezone.utc) - timedelta(days=40)):
        r = client.post("/api/paiements", headers=super_h, json={"facture_id": fid, "montant": 1000, "mode": "especes", "encaisse_le": d.isoformat()})
        assert r.status_code == 400


def test_paiement_normal_sans_mention(client, super_h):
    fid = _facture(client, super_h)
    r = client.post("/api/paiements", headers=super_h, json={"facture_id": fid, "montant": 5000, "mode": "especes"})
    assert r.status_code == 200 and r.json()["hors_ligne"] is False
