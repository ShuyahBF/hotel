"""Lot 12 : salles de conférence (superficie, commodités, disponibilité, conflits, facturation)."""
from datetime import date, timedelta

from .test_lot5 import _sejour_entreprise

DEMAIN = (date.today() + timedelta(days=1)).isoformat()


def _salle(client, h, nom, m2, **kw):
    corps = {"nom": nom, "superficie": m2, "commodites": ["videoprojecteur", "wifi"], "tarif_heure": 20000, "tarif_demi_journee": 60000, "tarif_journee": 100000,
             "options": [{"code": "traduction", "libelle": "Cabine de traduction", "prix": 50000}], **kw}
    return client.post("/api/salles", headers=h, json=corps)


def _client(client, h, tel):
    return client.post("/api/clients", headers=h, json={"nom": "SALLE", "prenom": "Test", "telephone": tel}).json()


def test_capacite_deduite_de_la_superficie(client, super_h):
    s = _salle(client, super_h, "Salle Bobo", 90).json()
    cap = s["capacites_calculees"]
    assert cap["theatre"] == 100 and cap["classe"] == 50 and cap["u"] == 30 and cap["banquet"] == 56 and cap["cocktail"] == 128
    # Correction manuelle d'une disposition
    s2 = _salle(client, super_h, "Salle Salon", 40, capacites={"banquet": 20}).json()
    assert s2["capacites_calculees"]["banquet"] == 20 and s2["capacites_calculees"]["theatre"] == 44
    assert _salle(client, super_h, "Salle Bobo", 10).status_code == 409
    assert _salle(client, super_h, "Salle X", 10, commodites=["laser"]).status_code == 400


def test_recherche_par_participants_et_commodites(client, super_h):
    _salle(client, super_h, "Petite", 30, commodites=["wifi"])
    _salle(client, super_h, "Moyenne", 90, commodites=["videoprojecteur", "wifi", "sono"])
    _salle(client, super_h, "Grande", 300, commodites=["videoprojecteur", "wifi", "sono", "visio"])
    r = client.get("/api/salles/disponibles", headers=super_h, params={"date": DEMAIN, "debut": "09:00", "fin": "12:00", "participants": 80, "disposition": "theatre", "commodites": "sono"}).json()
    assert [s["nom"] for s in r["disponibles"]][:2] == ["Moyenne", "Grande"]  # la mieux ajustée d'abord
    raisons = {e["nom"]: e["raison"] for e in r["ecartees"]}
    assert "Trop petite" in raisons["Petite"]
    r2 = client.get("/api/salles/disponibles", headers=super_h, params={"date": DEMAIN, "debut": "09:00", "fin": "12:00", "participants": 20, "commodites": "visio"}).json()
    assert [s["nom"] for s in r2["disponibles"]] == ["Grande"] and "Commodités manquantes" in {e["nom"]: e["raison"] for e in r2["ecartees"]}["Moyenne"]


def test_reservation_conflit_capacite_tarif_et_facture(client, super_h):
    s = _salle(client, super_h, "Salle Événement", 90).json()
    cl = _client(client, super_h, "+22670554433")
    base = {"salle_id": s["id"], "client_id": cl["id"], "titre": "Séminaire annuel", "date": DEMAIN, "debut": "09:00", "fin": "12:00", "participants": 40,
            "options": ["traduction"], "restauration": [{"libelle": "Pause-café", "par_personne": True, "pu": 2500}]}
    r = client.post("/api/salles/reservations", headers=super_h, json=base).json()
    assert r["location"] == 60000 and r["total"] == 60000 + 50000 + 100000 and r["statut"] == "option"  # 3 h : demi-journée 60 000 < 3 × 20 000
    # Chevauchement refusé, créneau voisin accepté
    assert client.post("/api/salles/reservations", headers=super_h, json={**base, "debut": "11:00", "fin": "13:00"}).status_code == 409
    assert client.post("/api/salles/reservations", headers=super_h, json={**base, "debut": "12:00", "fin": "14:00", "options": [], "restauration": []}).status_code == 200
    # Capacité dépassée en classe (50 max)
    assert client.post("/api/salles/reservations", headers=super_h, json={**base, "date": (date.today() + timedelta(days=2)).isoformat(), "disposition": "classe", "participants": 60}).status_code == 409
    assert client.post("/api/salles/reservations", headers=super_h, json={**base, "date": "2020-01-01"}).status_code == 400
    # Une option se confirme avant facturation définitive
    assert client.post(f"/api/salles/reservations/{r['id']}/facturer", headers=super_h, json={"type": "facture"}).status_code == 409
    client.post(f"/api/salles/reservations/{r['id']}/confirmer", headers=super_h)
    f = client.post(f"/api/salles/reservations/{r['id']}/facturer", headers=super_h, json={"type": "facture"}).json()
    libs = " | ".join(l["libelle"] for l in f["lignes"])
    assert "Location Salle Événement" in libs and "Cabine de traduction" in libs and "Pause-café × 40" in libs
    # Annulation libère le créneau
    r2 = client.post("/api/salles/reservations", headers=super_h, json={**base, "debut": "15:00", "fin": "17:00", "options": [], "restauration": []}).json()
    client.post(f"/api/salles/reservations/{r2['id']}/annuler", headers=super_h)
    assert client.post("/api/salles/reservations", headers=super_h, json={**base, "debut": "15:00", "fin": "17:00", "options": [], "restauration": []}).status_code == 200


def test_salles_hors_offre(client, super_h):
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp"]})
    assert client.get("/api/salles", headers=super_h).status_code == 403
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": None})
