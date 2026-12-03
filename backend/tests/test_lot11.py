"""Lot 11 : blanchisserie / pressing multi-pressings."""
from datetime import date

from .test_lot5 import _sejour_entreprise


def _setup(client, h, code="PA"):
    p = client.post("/api/pressings", headers=h, json={"nom": f"Pressing {code}", "code": code}).json()
    for art, prest, prix in (("Chemise", "lavage_repassage", 1000), ("Costume", "nettoyage_sec", 5000)):
        client.post("/api/pressing/tarifs", headers=h, json={"pressing_id": p["id"], "article": art, "prestation": prest, "prix": prix, "delai_heures": 48})
    return p


def test_ticket_client_de_passage_acompte_solde_remise(client, super_h):
    p = _setup(client, super_h, "PA")
    assert client.post("/api/pressings", headers=super_h, json={"nom": "Autre", "code": "pa"}).status_code == 409
    t = client.post("/api/pressing/tickets", headers=super_h, json={"pressing_id": p["id"], "client_nom": "OUÉDRAOGO Awa", "client_telephone": "+22670112233",
                    "lignes": [{"article": "Chemise", "prestation": "lavage_repassage", "quantite": 3}, {"article": "Costume", "prestation": "nettoyage_sec"}], "urgent": True, "acompte": 3000}).json()
    assert t["numero"] == "PA-000001" and t["total"] == 12000 and t["supplement"] == 4000 and t["mode_paiement"] == "comptoir"
    assert client.post("/api/pressing/tickets", headers=super_h, json={"pressing_id": p["id"], "client_nom": "X", "lignes": [{"article": "Robe", "prestation": "lavage"}]}).status_code == 400  # pas de tarif
    for a in ("traiter", "pret"):
        assert client.post(f"/api/pressing/tickets/{t['id']}/{a}", headers=super_h).status_code == 200
    assert client.post(f"/api/pressing/tickets/{t['id']}/remettre", headers=super_h).status_code == 409  # solde dû
    assert client.post(f"/api/pressing/tickets/{t['id']}/regler", headers=super_h, json={"mode": "especes"}).status_code == 200
    assert client.post(f"/api/pressing/tickets/{t['id']}/remettre", headers=super_h).json()["statut"] == "remis"
    r = client.get("/api/pressing/resume", headers=super_h).json()
    assert r["deposes"] >= 1 and r["encaisse_comptoir"] >= 12000 and r["par_prestation"]


def test_linge_hotel_impute_sur_la_chambre(client, super_h):
    p = _setup(client, super_h, "PB")
    r, _, _ = _sejour_entreprise(client, super_h, "L11-1")
    t = client.post("/api/pressing/tickets", headers=super_h, json={"pressing_id": p["id"], "reservation_id": r["id"], "lignes": [{"article": "Chemise", "prestation": "lavage_repassage", "quantite": 2}]}).json()
    assert t["mode_paiement"] == "chambre" and t["total"] == 2000
    assert client.post("/api/pressing/tickets", headers=super_h, json={"pressing_id": p["id"], "reservation_id": r["id"], "acompte": 500, "lignes": [{"article": "Chemise", "prestation": "lavage_repassage"}]}).status_code == 400
    for a in ("pret", "remettre"):
        assert client.post(f"/api/pressing/tickets/{t['id']}/{a}", headers=super_h).status_code == 200
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "proforma"}).json()
    assert any("pressing ticket PB-000001" in l["libelle"] and l["pu"] == 2000 for l in f["lignes"])


def test_agent_limite_a_son_pressing(client, super_h):
    from app import db
    from app.security import hacher
    from .conftest import connexion
    pa, pb = _setup(client, super_h, "PC"), _setup(client, super_h, "PD")
    u = db.inserer("utilisateurs", {"email": "agent.pc@hotel.local", "nom": "AGENT", "prenom": "PC", "telephone": "", "role": "agent_pressing", "poste": "",
                                    "mot_de_passe": hacher("MotDePasse2026x"), "actif": True, "cree_le": db.maintenant(), "is_test": False})
    assert client.put(f"/api/pressings/{pa['id']}/agents/{u['id']}", headers=super_h).status_code == 200
    h = connexion(client, "agent.pc@hotel.local", "MotDePasse2026x")
    assert [p["code"] for p in client.get("/api/pressings", headers=h).json()] == ["PC"]
    ok = client.post("/api/pressing/tickets", headers=h, json={"pressing_id": pa["id"], "client_nom": "Client", "lignes": [{"article": "Chemise", "prestation": "lavage_repassage"}]})
    assert ok.status_code == 200 and ok.json()["client_nom"] == "Client"
    assert client.post("/api/pressing/tickets", headers=h, json={"pressing_id": pb["id"], "client_nom": "Client", "lignes": [{"article": "Chemise", "prestation": "lavage_repassage"}]}).status_code == 403
    tb = client.post("/api/pressing/tickets", headers=super_h, json={"pressing_id": pb["id"], "client_nom": "Autre", "lignes": [{"article": "Chemise", "prestation": "lavage_repassage"}]}).json()
    assert client.post(f"/api/pressing/tickets/{tb['id']}/pret", headers=h).status_code == 403
    assert all(t["pressing_id"] == pa["id"] for t in client.get("/api/pressing/tickets", headers=h).json())
    assert client.post("/api/pressings", headers=h, json={"nom": "Pirate", "code": "PX"}).status_code == 403


def test_pressing_hors_offre(client, super_h):
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp"]})
    assert client.get("/api/pressings", headers=super_h).status_code == 403
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": None})
