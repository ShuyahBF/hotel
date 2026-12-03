"""Lot 17 : terminaux de caisse (code d'activation à usage unique, configuration, désactivation à distance)."""
from datetime import timedelta

from app import db


def _creer(client, h, nom="Terminal Réception"):
    r = client.post("/api/terminaux", headers=h, json={"nom": nom, "config": {"largeur": 32, "modes": ["especes", "wave"], "pied_ticket": "Merci"}})
    assert r.status_code == 200, r.text
    return r.json()


def test_activation_usage_unique_et_config(client, super_h):
    t = _creer(client, super_h)
    assert t["statut"] == "en_attente" and len(t["code_activation"]) == 9
    # Le code est accepté sans tenir compte de la casse ni du tiret ; il rend le jeton et la configuration
    a = client.post("/api/terminal/activer", json={"code": t["code_activation"].lower().replace("-", ""), "version": "0.6.0"})
    assert a.status_code == 200, a.text
    assert a.json()["config"]["modes"] == ["especes", "wave"] and a.json()["jeton_terminal"]
    # Usage unique
    assert client.post("/api/terminal/activer", json={"code": t["code_activation"]}).status_code == 400
    # Signe de vie
    e = client.post("/api/terminal/etat", headers={"X-Terminal": a.json()["jeton_terminal"]}, json={"version": "0.6.0", "en_attente": 2, "refuses": 1})
    assert e.status_code == 200 and e.json()["statut"] == "actif"
    vu = [x for x in client.get("/api/terminaux", headers=super_h).json()["terminaux"] if x["id"] == t["id"]][0]
    assert vu["statut"] == "actif" and vu["en_ligne"] and vu["version_app"] == "0.6.0" and vu["en_attente_envoi"] == 2 and "code_activation" not in vu


def test_code_inconnu_ou_expire(client, super_h):
    assert client.post("/api/terminal/activer", json={"code": "ZZZZ-ZZZZ"}).status_code == 400
    t = _creer(client, super_h, "Expiré")
    db.maj("terminaux", t["id"], {"code_expire_le": db.maintenant() - timedelta(minutes=1)})
    assert client.post("/api/terminal/activer", json={"code": t["code_activation"]}).status_code == 400
    # Nouveau code : l'ancien ne marche plus, le nouveau oui
    n = client.post(f"/api/terminaux/{t['id']}/code", headers=super_h).json()
    assert client.post("/api/terminal/activer", json={"code": t["code_activation"]}).status_code == 400
    assert client.post("/api/terminal/activer", json={"code": n["code_activation"]}).status_code == 200


def test_desactivation_a_distance(client, super_h):
    t = _creer(client, super_h, "À désactiver")
    jeton = client.post("/api/terminal/activer", json={"code": t["code_activation"]}).json()["jeton_terminal"]
    h = {"X-Terminal": jeton}
    assert client.get("/api/version", headers=h).status_code == 200
    assert client.post(f"/api/terminaux/{t['id']}/desactiver", headers=super_h).json()["statut"] == "desactive"
    # Refusé sur TOUTES les routes tant que le terminal est désactivé
    assert client.get("/api/version", headers=h).status_code == 403
    assert client.post("/api/terminal/etat", headers=h, json={}).status_code == 403
    assert client.post(f"/api/terminaux/{t['id']}/reactiver", headers=super_h).json()["statut"] == "actif"
    assert client.get("/api/version", headers=h).status_code == 200
    # Nouveau code = jeton révoqué
    client.post(f"/api/terminaux/{t['id']}/code", headers=super_h)
    assert client.get("/api/version", headers=h).status_code == 403


def test_validation_et_droits(client, super_h):
    assert client.post("/api/terminaux", headers=super_h, json={"nom": "X1", "config": {"modes": ["bitcoin"]}}).status_code == 400
    assert client.post("/api/terminaux", json={"nom": "Sans jeton"}).status_code == 401
    t = _creer(client, super_h, "Modifiable")
    m = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Renommé", "config": {"largeur": 42, "modes": [], "pied_ticket": "A bientôt"}})
    assert m.status_code == 200 and m.json()["nom"] == "Renommé" and m.json()["config"]["largeur"] == 42
    assert client.post(f"/api/terminaux/{t['id']}/desactiver", headers=super_h).status_code == 409   # pas encore activé
    assert client.delete(f"/api/terminaux/{t['id']}", headers=super_h).json()["supprime"] is True


def test_config_double_ecran(client, super_h):
    """Lot 18 : la configuration porte l'écran client et ses messages (valeurs par défaut incluses)."""
    t = _creer(client, super_h, "Face client")
    a = client.post("/api/terminal/activer", json={"code": t["code_activation"]}).json()
    assert a["config"]["ecran_client"] is True and a["config"]["message_accueil"] == "Bienvenue"
    r = client.put(f"/api/terminaux/{t['id']}", headers=super_h, json={"nom": "Face client", "config": {"ecran_client": False, "message_accueil": "Soyez les bienvenus"}})
    assert r.status_code == 200, r.text
    e = client.post("/api/terminal/etat", headers={"X-Terminal": a["jeton_terminal"]}, json={"version": "0.7.0"}).json()
    assert e["config"]["ecran_client"] is False and e["config"]["message_accueil"] == "Soyez les bienvenus"
