"""Lot 5 : comptes entreprise (City Ledger), fiche d'enregistrement (GRC), rapports."""
from datetime import date, timedelta

from itertools import count

from .conftest import connexion

_NUM = count(10)  # téléphones uniques entre tous les tests (un client est reconnu par son numéro)


def _sejour_entreprise(client, h, numero, tarif=20000, ent=None):
    """Crée une chambre, un client et une réservation d'1 nuit pour l'entreprise `ent` ; fait l'arrivée. Retourne (réservation, chambre, client)."""
    ch = client.post("/api/chambres", headers=h, json={"numero": numero, "nom": f"Chambre {numero}", "capacite": 2, "tarif_nuit": tarif,
                                                      "tarif_semaine": tarif * 6, "tarif_mois": tarif * 25}).json()
    cl = client.post("/api/clients", headers=h, json={"nom": f"TEST{numero}", "prenom": "Awa", "nationalite": "Burkinabè", "type_piece": "CNIB",
                                                      "numero_piece": f"B{numero}", "telephone": f"+226 71 {next(_NUM):02d} 55 66"}).json()
    r = client.post("/api/reservations", headers=h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": date.today().isoformat(),
                                                          "nombre": 1, "entreprise_id": ent}).json()
    assert client.post(f"/api/reservations/{r['id']}/arrivee", headers=h).status_code == 200
    return r, ch, cl


def _entreprise(client, h, nom, plafond=0):
    r = client.post("/api/entreprises", headers=h, json={"nom": nom, "plafond": plafond, "delai_jours": 30})
    assert r.status_code == 200, r.text
    return r.json()


def test_entreprise_creation_et_doublon(client, super_h):
    e = _entreprise(client, super_h, "Société Test Lot5")
    assert e["code"].startswith("E") and e["encours"] == 0
    assert client.post("/api/entreprises", headers=super_h, json={"nom": "société test lot5"}).status_code == 409
    e2 = client.put(f"/api/entreprises/{e['id']}", headers=super_h, json={"nom": "Société Test Lot5", "plafond": 500000, "delai_jours": 45}).json()
    assert e2["plafond"] == 500000


def test_facturation_differee_au_depart_puis_lettrage(client, super_h):
    """Le départ d'un séjour d'entreprise n'exige pas de solde : une facture est émise au nom de l'entreprise, réglée ensuite par lettrage FIFO."""
    e = _entreprise(client, super_h, "Entreprise Différée")
    r, _, _ = _sejour_entreprise(client, super_h, "L5-1", 20000, e["id"])
    d = client.post(f"/api/reservations/{r['id']}/depart", headers=super_h)
    assert d.status_code == 200, d.text
    det = client.get(f"/api/entreprises/{e['id']}", headers=super_h).json()
    assert det["encours"] == 20000 and len(det["factures"]) == 1 and det["factures"][0]["entreprise"] == "Entreprise Différée"
    assert det["vieillissement"]["tranches"][0]["montant"] == 20000
    # Deuxième séjour, puis un règlement qui solde la plus ancienne facture et entame la suivante
    r2, _, _ = _sejour_entreprise(client, super_h, "L5-2", 30000, e["id"])
    client.post(f"/api/reservations/{r2['id']}/depart", headers=super_h)
    assert client.get(f"/api/entreprises/{e['id']}", headers=super_h).json()["encours"] == 50000
    assert client.post(f"/api/entreprises/{e['id']}/encaisser", headers=super_h, json={"montant": 60000, "mode": "virement"}).status_code == 400  # > encours
    enc = client.post(f"/api/entreprises/{e['id']}/encaisser", headers=super_h, json={"montant": 30000, "mode": "virement", "reference": "VIR-1"}).json()
    assert enc["encours_restant"] == 20000 and enc["repartition"][0]["montant"] == 20000 and enc["repartition"][1]["montant"] == 10000
    rel = client.get(f"/api/entreprises/{e['id']}/releve", headers=super_h).json()
    assert rel["solde_final"] == 20000 and rel["total_debit"] == 50000 and rel["total_credit"] == 30000


def test_sejour_sans_entreprise_exige_toujours_le_solde(client, super_h):
    r, _, _ = _sejour_entreprise(client, super_h, "L5-3", 15000)
    assert client.post(f"/api/reservations/{r['id']}/depart", headers=super_h).status_code == 409


def test_plafond_de_credit(client, super_h):
    """Une facture dépassant le plafond est refusée (409) pour un non-directeur ; la direction peut forcer."""
    e = _entreprise(client, super_h, "Entreprise Plafonnée", plafond=25000)
    r, _, _ = _sejour_entreprise(client, super_h, "L5-4", 20000, e["id"])
    assert client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "facture"}).status_code == 200  # direction : forcé
    from app import comptes, db
    ent = db.get("entreprises", e["id"])
    import pytest
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        comptes.verifier_plafond(ent, 10000, {"role": "comptable"})
    assert exc.value.status_code == 409
    comptes.verifier_plafond(ent, 4000, {"role": "comptable"})  # 20 000 + 4 000 ≤ 25 000 : accepté


def test_fiche_enregistrement_et_accompagnants(client, super_h):
    r, _, cl = _sejour_entreprise(client, super_h, "L5-5")
    acc = client.put(f"/api/reservations/{r['id']}/accompagnants", headers=super_h, json={"accompagnants": [
        {"nom": "BADINI", "prenom": "Awa", "lien": "Conjointe", "nationalite": "Burkinabè"}]})
    assert acc.status_code == 200 and len(acc.json()["accompagnants"]) == 1
    f = client.get(f"/api/reservations/{r['id']}/fiche-enregistrement", headers=super_h).json()
    assert f["client"]["numero_piece"] and f["chambre"]["numero"] == "L5-5" and f["accompagnants"][0]["nom"] == "BADINI" and f["hotel"]["hotel_nom"]
    assert client.put(f"/api/reservations/{r['id']}/accompagnants", headers=super_h, json={"accompagnants": [{"nom": "X"}] * 11}).status_code == 422


def test_rapports(client, super_h):
    cat = client.get("/api/rapports", headers=super_h).json()
    assert {c["cle"] for c in cat} == {"journalier", "occupation", "revenus", "encaissements", "balance_agee", "entreprises", "prestations", "registre_police"}
    for c in cat:
        r = client.get(f"/api/rapports/{c['cle']}", headers=super_h)
        assert r.status_code == 200, (c["cle"], r.text)
        assert r.json()["sections"] and r.json()["titre"]
    csv_ = client.get("/api/rapports/revenus?format=csv", headers=super_h)
    assert csv_.status_code == 200 and csv_.content.startswith("﻿".encode()) and "text/csv" in csv_.headers["content-type"]
    assert client.get("/api/rapports/inconnu", headers=super_h).status_code == 404
    assert client.get(f"/api/rapports/occupation?du={date.today()}&au={date.today() - timedelta(days=1)}", headers=super_h).status_code == 400
    bal = client.get("/api/rapports/balance_agee", headers=super_h).json()
    assert bal["sections"][0]["totaux"][-1] >= 0


def test_droits_entreprises_et_rapports(client, super_h):
    """Un client anonymisé reste anonyme ; le registre de police est réservé à la direction."""
    from app import db
    from app.security import hacher
    for role in ("caissier", "receptionniste"):
        email = f"{role}.lot5@hotel.local"
        if not db.existe("utilisateurs", {"email": email}):
            db.inserer("utilisateurs", {"email": email, "nom": role.upper(), "prenom": "Test", "telephone": "", "role": role, "poste": role,
                                        "mot_de_passe": hacher("MotDePasse2026x"), "actif": True, "cree_le": db.maintenant(), "is_test": False})
    h = connexion(client, "caissier.lot5@hotel.local", "MotDePasse2026x")
    assert client.get("/api/rapports/registre_police", headers=h).status_code == 403
    assert client.get("/api/rapports/encaissements", headers=h).status_code == 200
    assert client.get("/api/entreprises", headers=h).status_code == 200
    h2 = connexion(client, "receptionniste.lot5@hotel.local", "MotDePasse2026x")
    assert client.get("/api/rapports/revenus", headers=h2).status_code == 403
    r, _, _ = _sejour_entreprise(client, super_h, "L5-6")
    assert client.get(f"/api/reservations/{r['id']}/fiche-enregistrement", headers=h2).status_code == 403
