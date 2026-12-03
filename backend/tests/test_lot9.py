"""Lot 9 : modules accordés par le super-administrateur, rejeu sans doublon (hors connexion)."""
from .test_lot5 import _sejour_entreprise


def test_modules_a_la_carte(client, super_h):
    cat = client.get("/api/modes", headers=super_h).json()
    assert not cat["personnalise"] and cat["fonctions"]["vehicules"]["actif"]  # mode Business par défaut
    # Souscription PRO + change seulement : la sélection l'emporte sur le mode
    assert client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp", "change"]}).status_code == 200
    cat = client.get("/api/modes", headers=super_h).json()
    assert cat["personnalise"] and cat["fonctions"]["change"]["actif"] and not cat["fonctions"]["vehicules"]["actif"] and not cat["fonctions"]["pawapay"]["actif"]
    assert client.get("/api/change/taux", headers=super_h).status_code == 200
    assert client.get("/api/vehicules", headers=super_h).status_code == 403
    assert "vehicules" not in [m for m, d in client.get("/api/moi", headers=super_h).json()["droits"].items() if d["lecture"]]
    assert client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["inconnu"]}).status_code == 400
    assert client.put("/api/parametres", headers=super_h, json={"modules_accordes": None}).status_code == 200  # retour au mode
    assert client.get("/api/vehicules", headers=super_h).status_code == 200


def test_rejeu_sans_doublon(client, super_h):
    corps = {"devise": "GHS", "achat": 650, "vente": 660}
    h = {**super_h, "X-Cle-Idempotence": "cle-hors-ligne-0001"}
    a = client.post("/api/change/taux", headers=h, json=corps)
    b = client.post("/api/change/taux", headers=h, json=corps)  # rejeu après coupure
    assert a.status_code == b.status_code == 200 and a.json() == b.json() and b.headers.get("x-rejeu") == "1"
    from app import db
    assert db.compter("taux_change", {"devise": "GHS"}) == 1
    assert client.post("/api/change/taux", headers={**super_h, "X-Cle-Idempotence": "cle-hors-ligne-0002"}, json=corps).status_code == 200
    assert db.compter("taux_change", {"devise": "GHS"}) == 2
    assert client.post("/api/change/taux", headers={**super_h, "X-Cle-Idempotence": "!!"}, json=corps).status_code == 400
    # Un échec n'est pas mémorisé : après correction, le même envoi passe
    ko = client.post("/api/change/taux", headers={**super_h, "X-Cle-Idempotence": "cle-hors-ligne-0003"}, json={**corps, "vente": 600})
    assert ko.status_code == 400
    assert client.post("/api/change/taux", headers={**super_h, "X-Cle-Idempotence": "cle-hors-ligne-0003"}, json=corps).status_code == 200
