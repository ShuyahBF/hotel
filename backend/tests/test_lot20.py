"""Lot 20 : cartes NFC (association par code client, lecture, retrait)."""
import uuid


def _client_facture(client, h):
    c = client.post("/api/clients", headers=h, json={"nom": "NF" + uuid.uuid4().hex[:6].upper(), "prenom": "Test", "telephone": "7" + str(uuid.uuid4().int)[:7]}).json()
    f = client.post("/api/factures", headers=h, json={"client_id": c["id"], "type": "facture", "lignes": [{"libelle": "Prestation", "quantite": 1, "pu": 30000}]}).json()
    return c, f


def test_parcours_nfc(client, super_h):
    c, f = _client_facture(client, super_h)
    uid = uuid.uuid4().hex[:14].upper()
    assert client.get(f"/api/nfc/{uid}", headers=super_h).status_code == 404            # carte inconnue
    assert client.put(f"/api/nfc/{uid}", headers=super_h, json={"code_client": "ZZZ-INCONNU"}).status_code == 404
    assert client.put(f"/api/nfc/{uid}", headers=super_h, json={"code_client": c["code"]}).status_code == 200
    # Lecture avec séparateurs et minuscules : même carte
    sep = ":".join(uid[i:i + 2] for i in range(0, len(uid), 2)).lower()
    r = client.get(f"/api/nfc/{sep}", headers=super_h).json()
    assert r["client"]["code"] == c["code"] and [x["id"] for x in r["factures"]] == [f["id"]] and r["factures"][0]["solde"] == 30000
    assert client.delete(f"/api/nfc/{uid}", headers=super_h).status_code == 200
    assert client.get(f"/api/nfc/{uid}", headers=super_h).status_code == 404


def test_identifiant_invalide(client, super_h):
    assert client.get("/api/nfc/zz", headers=super_h).status_code == 400
