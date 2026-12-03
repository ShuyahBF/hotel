"""Lot 22 : apparence du 2e écran (super-admin) et cartes NFC du personnel / pointage."""
import uuid


def _agent(client, h):
    e = "p" + uuid.uuid4().hex[:8] + "@test.bf"
    r = client.post("/api/personnel", headers=h, json={"email": e, "nom": "Pointe", "prenom": "Paul", "role": "receptionniste", "mot_de_passe": "Motdepasse#2026ab"})
    return r.json()


def test_pointage_nfc(client, super_h):
    a = _agent(client, super_h)
    uid = uuid.uuid4().hex[:14].upper()
    assert client.post(f"/api/nfc/{uid}/pointer", headers=super_h).status_code == 404          # carte inconnue
    assert client.put(f"/api/nfc-personnel/{uid}", headers=super_h, json={"utilisateur_id": a["id"]}).status_code == 200
    assert client.get(f"/api/nfc/{uid}", headers=super_h).json()["type"] == "personnel"
    r = client.post(f"/api/nfc/{uid}/pointer", headers=super_h).json()
    assert r["action"] == "arrivee" and r["en_poste"]
    assert client.post(f"/api/nfc/{uid}/pointer", headers=super_h).json()["action"] == "ignore"   # rebond
    assert client.get("/api/nfc-personnel", headers=super_h).json()[str(a["id"])] == 1
    assert client.delete(f"/api/nfc-personnel/{a['id']}", headers=super_h).json()["retirees"] == 1


def test_apparence_ecran(client, super_h):
    t = client.post("/api/terminaux", headers=super_h, json={"nom": "Caisse L22"}).json()
    assert t["config"]["ecran_fond"] == "#000000"
    cfg = {**t["config"], "ecran_fond": "#101010"}
    r = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse L22", "config": cfg})
    assert r.json()["config"]["ecran_fond"] == "#101010"
    cfg["ecran_fond"] = "rouge"
    assert client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse L22", "config": cfg}).status_code == 422


def test_pin_reglages(client, super_h):
    t = client.post("/api/terminaux", headers=super_h, json={"nom": "Caisse PIN"}).json()
    assert t["pin_defini"] is False
    assert client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse PIN", "config": {**t["config"], "pin_reglages": "12"}}).status_code == 422
    r = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse PIN", "config": {**t["config"], "pin_reglages": "4821"}}).json()
    assert r["pin_defini"] and "pin_hash" not in r["config"] and "4821" not in str(r)
    # une modification sans PIN le conserve ; « supprimer » le retire
    r = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse PIN", "config": r["config"]}).json()
    assert r["pin_defini"]
    r = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Caisse PIN", "config": {**r["config"], "pin_supprimer": True}}).json()
    assert r["pin_defini"] is False


def test_sejours_en_cours(client, super_h):
    r = client.get("/api/sejours-en-cours", headers=super_h)
    assert r.status_code == 200 and isinstance(r.json(), list)
    assert client.get("/api/sejours-en-cours").status_code in (401, 403)


def test_retrait_carte_personnel(client, super_h):
    a = _agent(client, super_h)
    uid = uuid.uuid4().hex[:14].upper()
    client.put(f"/api/nfc-personnel/{uid}", headers=super_h, json={"utilisateur_id": a["id"]})
    assert client.delete(f"/api/nfc/{uid}", headers=super_h).status_code == 200      # super-admin : autorisé
    assert client.delete(f"/api/nfc/{uid}", headers=super_h).status_code == 404
