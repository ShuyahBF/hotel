"""Lot 29 : clôture de caisse de fin de service ; connexion par code OTP et par clé d'accès."""
import base64
import uuid

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app import liluvine


def _agent(client, h, role="caissier", tel="+22670000000"):
    e = "c" + uuid.uuid4().hex[:8] + "@test.bf"
    client.post("/api/personnel", headers=h, json={"email": e, "nom": "Caisse", "prenom": "Cathy", "role": role, "telephone": tel, "mot_de_passe": "Motdepasse#2026ab"})
    return e, client.post("/api/auth/connexion", json={"email": e, "mot_de_passe": "Motdepasse#2026ab"}).json()["jeton"]


def test_cloture_caisse(client, super_h):
    e, jeton = _agent(client, super_h)
    h = {"Authorization": f"Bearer {jeton}"}
    uid = client.get("/api/moi", headers=h).json()["id"]
    from app import db
    for mode, m in (("especes", 10000), ("especes", 5000), ("orange_money", 7000)):
        db.inserer("paiements", {"montant": m, "mode": mode, "statut": "reussi", "encaisse_par_id": uid, "cree_le": db.maintenant()})
    s = client.get("/api/caisse/mon-service", headers=h).json()
    assert s["especes_attendues"] == 15000 and s["total"] == 22000
    rc = client.post("/api/caisse/cloture", headers=h, json={"especes_comptees": s["especes_attendues"] - 500, "note": "fin de matinée"})
    assert rc.status_code == 200, rc.text
    c = rc.json()
    assert c["ecart"] == -500 and c["numero"].startswith("C-")
    # le service suivant repart de zéro
    assert client.get("/api/caisse/mon-service", headers=h).json()["total"] == 0
    assert any(x["numero"] == c["numero"] for x in client.get("/api/caisse/clotures", headers=super_h).json())


def test_otp(client, super_h, monkeypatch):
    envoyes = []
    monkeypatch.setattr(liluvine, "configure", lambda: True)
    monkeypatch.setattr(liluvine, "envoyer", lambda tel, msg, **k: envoyes.append(msg) or "id")
    e, _ = _agent(client, super_h, "gerant")
    assert client.post("/api/auth/otp/demander", json={"email": "inconnu@test.bf"}).json()["ok"]   # même réponse
    assert not envoyes
    client.post("/api/auth/otp/demander", json={"email": e})
    code = envoyes[-1].split(": ")[1][:6]
    assert client.post("/api/auth/otp/verifier", json={"email": e, "code": "000000" if code != "000000" else "111111"}).status_code == 401
    r = client.post("/api/auth/otp/verifier", json={"email": e, "code": code})
    assert r.status_code == 200 and r.json()["jeton"]
    assert client.post("/api/auth/otp/verifier", json={"email": e, "code": code}).status_code == 401   # usage unique


def test_cle_acces(client, super_h):
    e, jeton = _agent(client, super_h, "gerant")
    h = {"Authorization": f"Bearer {jeton}"}
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = base64.b64encode(priv.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
    assert client.post("/api/moi/cles-acces", headers=h, json={"cle_publique": "A" * 60}).status_code == 422
    cid = client.post("/api/moi/cles-acces", headers=h, json={"cle_publique": pub, "appareil": "Tablette"}).json()["id"]
    d = client.post("/api/auth/cle-acces/defi", json={"email": e}).json()
    assert cid in d["cles"]
    sig = base64.b64encode(priv.sign(d["defi"].encode(), ec.ECDSA(hashes.SHA256()))).decode()
    r = client.post("/api/auth/cle-acces/verifier", json={"email": e, "defi": d["defi"], "cle_id": cid, "signature": sig})
    assert r.status_code == 200 and r.json()["jeton"]
    assert client.post("/api/auth/cle-acces/verifier", json={"email": e, "defi": d["defi"], "cle_id": cid, "signature": sig}).status_code == 401  # défi déjà utilisé
    autre = ec.generate_private_key(ec.SECP256R1())
    d2 = client.post("/api/auth/cle-acces/defi", json={"email": e}).json()
    mauvaise = base64.b64encode(autre.sign(d2["defi"].encode(), ec.ECDSA(hashes.SHA256()))).decode()
    assert client.post("/api/auth/cle-acces/verifier", json={"email": e, "defi": d2["defi"], "cle_id": cid, "signature": mauvaise}).status_code == 401
    assert client.delete(f"/api/moi/cles-acces/{cid}", headers=h).json()["ok"]


def test_gestion_cles_acces(client, super_h):
    """Lot 30 : un agent voit et retire ses clés ; l'administrateur voit toutes les clés et en retire une ; un agent n'a pas la vue d'ensemble."""
    e, jeton = _agent(client, super_h)
    h = {"Authorization": f"Bearer {jeton}"}
    k = ec.generate_private_key(ec.SECP256R1())
    pub = base64.b64encode(k.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
    cid = client.post("/api/moi/cles-acces", headers=h, json={"cle_publique": pub, "appareil": "Tablette bureau"}).json()["id"]
    assert client.get("/api/admin/cles-acces", headers=h).status_code == 403
    toutes = client.get("/api/admin/cles-acces", headers=super_h).json()
    assert any(c["id"] == cid and c["appareil"] == "Tablette bureau" and c["email"] == e for c in toutes)
    assert client.delete(f"/api/admin/cles-acces/{cid}", headers=super_h).status_code == 200
    assert client.get("/api/moi/cles-acces", headers=h).json() == []
    assert client.delete(f"/api/admin/cles-acces/{cid}", headers=super_h).status_code == 404
