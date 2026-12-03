"""Lot 13 : téléphone — classement et tarification des appels, imputation sur la chambre, réveils, messages."""
from datetime import date, datetime, timedelta

from .test_lot5 import _sejour_entreprise


def test_classement_masquage_et_tarif():
    from app.routes.telephonie import classer, masquer
    assert classer("102") == "interne" and classer("70123456") == "mobile" and classer("+226 25 30 60 70") == "local"
    assert classer("0033123456789") == "international" and classer("+33 1 23 45 67 89") == "international" and classer("0022670123456") == "mobile"
    assert masquer("70123456") == "7012••••56" and masquer("102") == "102"


def test_appel_impute_sur_la_chambre_et_facture(client, super_h):
    r, ch, _ = _sejour_entreprise(client, super_h, "L13-1")
    assert client.post("/api/telephonie/postes", headers=super_h, json={"numero": "1301", "libelle": "Chambre L13-1", "chambre_id": ch["id"]}).status_code == 200
    assert client.post("/api/telephonie/postes", headers=super_h, json={"numero": "1301", "libelle": "Doublon"}).status_code == 409
    assert client.put("/api/telephonie/tarifs/international", headers=super_h, json={"prix_minute": 700, "franchise": 5}).status_code == 200
    maintenant = datetime.now().isoformat()
    imp = client.post("/api/telephonie/appels/import", headers=super_h, json={"appels": [
        {"poste": "1301", "numero_compose": "+33 1 23 45 67 89", "debut": maintenant, "duree_s": 125, "reference": "pbx-1"},   # 3 min × 700
        {"poste": "1301", "numero_compose": "70123456", "debut": maintenant, "duree_s": 8, "reference": "pbx-2"},             # sous la franchise
        {"poste": "9999", "numero_compose": "70123456", "debut": maintenant, "duree_s": 60, "reference": "pbx-3"}]}).json()      # poste inconnu : pas imputé
    assert imp["enregistres"] == 3 and imp["imputes"] == 2 and imp["montant_impute"] == 2100
    assert client.post("/api/telephonie/appels/import", headers=super_h, json={"appels": [{"poste": "1301", "numero_compose": "70123456", "debut": maintenant, "duree_s": 60, "reference": "pbx-1"}]}).json()["doublons"] == 1
    liste = client.get("/api/telephonie/appels", headers=super_h).json()
    assert all("•" in a["numero_masque"] for a in liste if len(a["numero_masque"]) > 4) and "123456" not in str(liste)
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "proforma"}).json()
    assert any("Téléphone (international) : 1 appel(s), 3 min" in l["libelle"] and l["pu"] == 2100 for l in f["lignes"])
    assert client.get("/api/telephonie/resume", headers=super_h).json()["appels"] >= 3


def test_reveils_et_messages(client, super_h, monkeypatch):
    r, _, _ = _sejour_entreprise(client, super_h, "L13-2")
    demain = (date.today() + timedelta(days=1)).isoformat()
    rv = client.post("/api/telephonie/reveils", headers=super_h, json={"reservation_id": r["id"], "jour": demain, "heure": "05:30"}).json()
    assert rv["statut"] == "programme" and rv["chambre"] == "L13-2"
    assert client.post("/api/telephonie/reveils", headers=super_h, json={"reservation_id": r["id"], "jour": demain, "heure": "05:30"}).status_code == 409
    assert client.post("/api/telephonie/reveils", headers=super_h, json={"reservation_id": r["id"], "jour": demain, "heure": "25:61"}).status_code == 400
    assert client.post(f"/api/telephonie/reveils/{rv['id']}/fait", headers=super_h).json()["statut"] == "fait"
    assert client.post(f"/api/telephonie/reveils/{rv['id']}/annuler", headers=super_h).status_code == 409
    envois = []
    monkeypatch.setattr("app.whatsapp.actif", lambda: True)
    monkeypatch.setattr("app.whatsapp.envoyer_texte", lambda tel, texte, reponse_a=None: envois.append((tel, texte)) or "wamid.X")
    m = client.post("/api/telephonie/messages", headers=super_h, json={"reservation_id": r["id"], "de": "M. Traoré", "texte": "Rappelez-moi au 70 00 00 00"}).json()
    assert m["remis"] is False and m["prevenu_whatsapp"] is True and "M. Traoré" in envois[-1][1]
    assert client.post(f"/api/telephonie/messages/{m['id']}/remettre", headers=super_h).json()["remis"] is True
    assert client.post("/api/telephonie/messages", headers=super_h, json={"reservation_id": 99999, "de": "x", "texte": "y"}).status_code == 409


def test_telephonie_hors_offre(client, super_h):
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp"]})
    assert client.get("/api/telephonie/postes", headers=super_h).status_code == 403
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": None})
