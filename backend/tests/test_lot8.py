"""Lot 8 : véhicules, navette aéroport, change (mode Business), facturation sur le séjour."""
from datetime import date, timedelta

from .test_lot5 import _sejour_entreprise


def _v(client, h, imm="BF-1234-A", **kw):
    corps = {"immatriculation": imm, "marque": "Toyota", "modele": "Hilux", "places": 5, "tarif_jour": 40000, "caution": 100000, **kw}
    return client.post("/api/vehicules", headers=h, json=corps)


def test_location_vehicule_cycle_et_chevauchement(client, super_h):
    v = _v(client, super_h).json()
    assert _v(client, super_h).status_code == 409  # immatriculation unique
    j = date.today()
    corps = {"vehicule_id": v["id"], "date_debut": j.isoformat(), "date_fin": (j + timedelta(days=3)).isoformat()}
    loc = client.post("/api/locations", headers=super_h, json=corps).json()
    assert loc["montant"] == 120000 and loc["statut"] == "reservee"
    assert client.post("/api/locations", headers=super_h, json={**corps, "date_debut": (j + timedelta(days=1)).isoformat()}).status_code == 409
    assert client.post(f"/api/locations/{loc['id']}/depart", headers=super_h).json()["statut"] == "en_cours"
    assert [x for x in client.get("/api/vehicules", headers=super_h).json() if x["id"] == v["id"]][0]["statut"] == "loue"
    assert client.post(f"/api/locations/{loc['id']}/retour", headers=super_h, json={"km_retour": 10, "supplement": 5000}).status_code == 200
    ok = client.get("/api/locations", headers=super_h).json()[0]
    assert ok["statut"] == "terminee" and ok["montant"] == 125000
    assert client.get("/api/vehicules", headers=super_h).json()[0]["statut"] == "disponible"


def test_navette_et_facturation_au_sejour(client, super_h):
    r, _, _ = _sejour_entreprise(client, super_h, "L8-1")
    v = _v(client, super_h, "BF-9999-B").json()
    j = date.today()
    loc = client.post("/api/locations", headers=super_h, json={"vehicule_id": v["id"], "reservation_id": r["id"], "date_debut": j.isoformat(), "date_fin": (j + timedelta(days=1)).isoformat()}).json()
    client.post(f"/api/locations/{loc['id']}/depart", headers=super_h)
    client.post(f"/api/locations/{loc['id']}/retour", headers=super_h, json={"km_retour": 5})
    n = client.post("/api/navettes", headers=super_h, json={"sens": "arrivee", "date_heure": f"{j}T14:30:00", "vol": "AF123", "passagers": 2, "reservation_id": r["id"], "tarif": 15000}).json()
    assert client.post(f"/api/navettes/{n['id']}/terminer", headers=super_h).status_code == 409  # pas encore confirmée
    for a in ("confirmer", "demarrer", "terminer"):
        assert client.post(f"/api/navettes/{n['id']}/{a}", headers=super_h).status_code == 200
    assert client.post("/api/navettes", headers=super_h, json={"sens": "ailleurs", "date_heure": f"{j}T10:00:00"}).status_code == 400
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "proforma"}).json()
    libs = " | ".join(l["libelle"] for l in f["lignes"])
    assert "Location de véhicule" in libs and "Navette aéroport" in libs


def test_change_taux_seuil_et_resume(client, super_h):
    assert client.post("/api/change/operations", headers=super_h, json={"sens": "achat", "devise": "EUR", "montant_devise": 10}).status_code == 409  # sans taux
    assert client.post("/api/change/taux", headers=super_h, json={"devise": "EUR", "achat": 650, "vente": 660}).status_code == 200
    assert client.post("/api/change/taux", headers=super_h, json={"devise": "EUR", "achat": 670, "vente": 660}).status_code == 400
    assert client.post("/api/change/taux", headers=super_h, json={"devise": "XXX", "achat": 1, "vente": 2}).status_code == 400
    op = client.post("/api/change/operations", headers=super_h, json={"sens": "achat", "devise": "EUR", "montant_devise": 100}).json()
    assert op["montant_fcfa"] == 65000
    assert client.post("/api/change/operations", headers=super_h, json={"sens": "vente", "devise": "EUR", "montant_devise": 1000}).status_code == 400  # > seuil, sans pièce
    v = client.post("/api/change/operations", headers=super_h, json={"sens": "vente", "devise": "EUR", "montant_devise": 1000, "piece_nature": "passeport", "piece_numero": "P123"}).json()
    assert v["montant_fcfa"] == 660000 and v["marge"] == 10000
    res = client.get("/api/change/resume", headers=super_h).json()
    assert res["marge"] == 10000 and res["devises"][0]["position"] == -900


def test_modules_business_refuses_hors_mode(client, super_h):
    client.put("/api/parametres", headers=super_h, json={"mode_fonctionnement": "pro"})
    for url in ("/api/vehicules", "/api/navettes", "/api/change/taux"):
        assert client.get(url, headers=super_h).status_code == 403
    client.put("/api/parametres", headers=super_h, json={"mode_fonctionnement": "business"})
    assert client.get("/api/vehicules", headers=super_h).status_code == 200
