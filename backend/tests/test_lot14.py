"""Lot 14 : tarifs saisonniers (prix par nuit, priorités, week-ends, annuel, séjour minimum, forfaits)."""
from datetime import date, timedelta

import pytest

from .test_lot5 import _sejour_entreprise


@pytest.fixture(autouse=True)
def _nettoyer_regles(client, super_h):
    """Les règles de tarif créées ici sont supprimées après chaque test : elles restaient en base pour toute la suite (client de session) et
    faussaient d'autres tests selon le jour (règle annuelle « Week-end » −10 % les vendredis et samedis, « Fêtes » +30 % fin décembre)."""
    yield
    for r in client.get("/api/tarifs/regles", headers=super_h).json()["regles"]:
        client.delete(f"/api/tarifs/regles/{r['id']}", headers=super_h)


def _regle(client, h, **kw):
    corps = {"nom": "Haute saison", "debut": "2031-12-20", "fin": "2032-01-05", "mode": "pourcentage", "valeur": 20, **kw}
    return client.post("/api/tarifs/regles", headers=h, json=corps)


def _chambre(client, h):
    return client.get("/api/chambres", headers=h).json()[0]


def _prix(client, h, cid, a, d, t="nuit"):
    return client.get("/api/tarifs/simuler", headers=h, params={"chambre_id": cid, "arrivee": a, "depart": d, "type_sejour": t}).json()


def test_majoration_par_nuit_et_priorite(client, super_h):
    ch = _chambre(client, super_h)
    base = ch["tarif_nuit"]
    assert _prix(client, super_h, ch["id"], "2031-12-19", "2031-12-22")["total"] == 3 * base  # aucune règle : inchangé
    _regle(client, super_h)                                                                      # +20 % du 20/12/2031 au 05/01/2032
    s = _prix(client, super_h, ch["id"], "2031-12-19", "2031-12-22")                             # 1 nuit normale + 2 nuits à +20 %
    assert s["total"] == base + 2 * round(base * 1.2 / 5) * 5 and s["total_base"] == 3 * base and [n["regle"] for n in s["nuits"]] == ["", "Haute saison", "Haute saison"]
    # Règle plus prioritaire sur Noël : prix fixe
    _regle(client, super_h, nom="Noël", debut="2031-12-24", fin="2031-12-25", mode="fixe", valeur=99000, priorite=10)
    n = _prix(client, super_h, ch["id"], "2031-12-23", "2031-12-26")["nuits"]
    assert [x["regle"] for x in n] == ["Haute saison", "Noël", "Noël"] and n[1]["prix"] == 99000


def test_weekend_annuel_et_ciblage(client, super_h):
    ch = _chambre(client, super_h)
    # Week-ends (vendredi=4, samedi=5) en promotion −10 %, chaque année, uniquement pour cette catégorie
    assert _regle(client, super_h, nom="Week-end", annuel=True, debut="01-01", fin="12-31", valeur=-10, jours_semaine=[4, 5], categories=[ch["categorie"]]).status_code == 200
    _regle(client, super_h, nom="Autre catégorie", annuel=True, debut="01-01", fin="12-31", valeur=50, categories=["Inconnue"], priorite=50)  # ne concerne pas la chambre
    ven = date(2033, 1, 7)  # un vendredi
    assert ven.weekday() == 4
    cal = client.get("/api/tarifs/calendrier", headers=super_h, params={"chambre_id": ch["id"], "du": ven.isoformat(), "au": (ven + timedelta(days=3)).isoformat()}).json()["jours"]
    assert [j["regle"] for j in cal] == ["Week-end", "Week-end", "", ""] and cal[0]["prix"] < cal[0]["base"] == cal[2]["prix"]
    # Période annuelle à cheval sur le nouvel an
    _regle(client, super_h, nom="Fêtes", annuel=True, debut="12-28", fin="01-02", valeur=30, priorite=60)
    jours = client.get("/api/tarifs/calendrier", headers=super_h, params={"chambre_id": ch["id"], "du": "2034-12-27", "au": "2035-01-03"}).json()["jours"]
    assert [bool(j["regle"] == "Fêtes") for j in jours] == [False, True, True, True, True, True, True, False]


def test_sejour_minimum_et_reservation(client, super_h):
    ch = _chambre(client, super_h)
    _regle(client, super_h, nom="Pont de Pâques", debut="2036-04-10", fin="2036-04-20", valeur=15, sejour_min=3)
    s = _prix(client, super_h, ch["id"], "2036-04-12", "2036-04-14")
    assert s["sejour_min"] == 3 and s["sejour_min_respecte"] is False and s["periode_min"] == "Pont de Pâques"
    # Le serveur refuse la réservation trop courte
    cl = client.post("/api/clients", headers=super_h, json={"nom": "SAISON", "prenom": "Test", "telephone": "+22670909090"}).json()
    ref = {"chambre_id": ch["id"], "client_id": cl["id"], "date_arrivee": "2036-04-12", "date_depart": "2036-04-14", "type_sejour": "nuit", "nb_adultes": 1}
    rep = client.post("/api/reservations", headers=super_h, json=ref)
    assert rep.status_code == 409 and "Séjour minimum de 3 nuits" in rep.json()["detail"]
    ok = client.post("/api/reservations", headers=super_h, json={**ref, "date_depart": "2036-04-15"})
    assert ok.status_code == 200 and ok.json()["montant_total"] == _prix(client, super_h, ch["id"], "2036-04-12", "2036-04-15")["total"]


def test_forfait_semaine_ajuste_et_validation(client, super_h):
    ch = _chambre(client, super_h)
    forfait = ch.get("tarif_semaine") or ch["tarif_nuit"] * 7
    _regle(client, super_h, nom="Haute", debut="2037-07-01", fin="2037-08-31", valeur=10)
    s = _prix(client, super_h, ch["id"], "2037-07-05", "2037-07-12", "semaine")
    assert s["total_base"] == forfait and abs(s["total"] - forfait * 1.1) <= 5
    assert _regle(client, super_h, mode="solde").status_code == 400
    assert _regle(client, super_h, annuel=True, debut="13-45", fin="01-02").status_code == 400
    assert _regle(client, super_h, debut="2031-12-20", fin="2031-01-01").status_code == 400
    assert _regle(client, super_h, valeur=500).status_code == 400
    assert _regle(client, super_h, jours_semaine=[9]).status_code == 400


def test_module_non_accorde_ignore_les_regles(client, super_h):
    ch = _chambre(client, super_h)
    _regle(client, super_h, nom="Ignorée", debut="2038-03-01", fin="2038-03-31", valeur=100)
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp"]})
    assert client.get("/api/tarifs/regles", headers=super_h).status_code == 403
    p = client.get("/api/chambres", headers=super_h, params={"arrivee": "2038-03-10", "depart": "2038-03-12"}).json()
    assert [c for c in p if c["id"] == ch["id"]][0].get("prix_sejour", 2 * ch["tarif_nuit"]) == 2 * ch["tarif_nuit"]  # tarif de base seulement
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": None})
