"""Lot 21 : fichiers .apk déposés par un terminal activé, téléchargés par la direction."""
from app import db


def _terminal_actif(client, super_h):
    t = client.post("/api/terminaux", headers=super_h, json={"nom": "Dépôt " + db.maintenant().strftime("%f")}).json()
    return client.post("/api/terminal/activer", json={"code": t["code_activation"]}).json()["jeton_terminal"]


def test_depot_et_telechargement(client, super_h):
    jeton = _terminal_actif(client, super_h)
    apk = b"PK\x03\x04" + b"x" * 5000
    r = client.post("/api/terminal/depot?nom=com.smartdevice.aidl.apk", headers={"X-Terminal": jeton}, content=apk)
    assert r.status_code == 200, r.text
    assert any(d["id"] == r.json()["id"] for d in client.get("/api/terminaux-depots", headers=super_h).json())
    assert client.get(f"/api/terminaux-depots/{r.json()['id']}", headers=super_h).content == apk
    assert client.delete(f"/api/terminaux-depots/{r.json()['id']}", headers=super_h).status_code == 200


def test_depot_refuse(client, super_h):
    jeton = _terminal_actif(client, super_h)
    h = {"X-Terminal": jeton}
    assert client.post("/api/terminal/depot?nom=a.exe", headers=h, content=b"PKxx").status_code == 400
    assert client.post("/api/terminal/depot?nom=a.apk", headers=h, content=b"pas un apk").status_code == 400
    assert client.post("/api/terminal/depot?nom=a.apk", content=b"PKxx").status_code == 403        # sans jeton de terminal
