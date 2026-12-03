"""Lot 6 : modes Basic / PRO / Business, automations WhatsApp au responsable, code TV de la chambre."""
from datetime import date

import pytest

from .test_lot5 import _sejour_entreprise


@pytest.fixture
def wa(monkeypatch):
    """WhatsApp « configuré » avec un faux serveur Meta : retourne la liste des appels envoyés."""
    monkeypatch.setenv("WHATSAPP_TOKEN", "x")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "123")
    envoyes = []

    def faux(methode, chemin, corps=None, params=None):
        envoyes.append(corps)
        return 200, {"messages": [{"id": f"wamid.{len(envoyes)}"}]}
    monkeypatch.setattr("app.whatsapp.appel_graph", faux)
    return envoyes


def _mode(client, h, mode):
    r = client.put("/api/parametres", headers=h, json={"mode_fonctionnement": mode})
    assert r.status_code == 200, r.text


def test_mode_reserve_au_super_admin_et_masque_les_fonctions(client, super_h):
    from app import db
    from app.security import hacher
    from .conftest import connexion
    if not db.existe("utilisateurs", {"email": "admin.lot6@hotel.local"}):
        db.inserer("utilisateurs", {"email": "admin.lot6@hotel.local", "nom": "ADMIN", "prenom": "Lot6", "telephone": "", "role": "admin", "poste": "",
                                    "mot_de_passe": hacher("MotDePasse2026x"), "actif": True, "cree_le": db.maintenant(), "is_test": False})
    adm = connexion(client, "admin.lot6@hotel.local", "MotDePasse2026x")
    assert client.put("/api/parametres", headers=adm, json={"mode_fonctionnement": "basic"}).status_code == 403
    assert client.put("/api/parametres", headers=super_h, json={"mode_fonctionnement": "luxe"}).status_code == 400
    try:
        _mode(client, super_h, "basic")
        assert client.get("/api/entreprises", headers=super_h).status_code == 403
        assert client.get("/api/automations", headers=super_h).status_code == 403
        me = client.get("/api/moi", headers=super_h).json()
        assert me["mode"] == "basic" and not me["droits"]["entreprises"]["lecture"] and not me["droits"]["automations"]["lecture"]
        assert "entreprises" not in {c["cle"] for c in client.get("/api/rapports", headers=super_h).json()}
        _mode(client, super_h, "pro")
        assert client.get("/api/entreprises", headers=super_h).status_code == 403  # comptes sociétés : Business
        assert client.get("/api/automations", headers=super_h).status_code == 200
        _mode(client, super_h, "business")
        assert client.get("/api/entreprises", headers=super_h).status_code == 200
    finally:
        _mode(client, super_h, "business")


def test_automation_arrivee_notifie_le_responsable_sans_identite(client, super_h, wa):
    r, _, cl = _sejour_entreprise(client, super_h, "L6-1")  # l'arrivée est faite avant l'activation : pas de message
    assert not [c for c in wa if "Arrivée" in str(c)]
    client.put("/api/parametres", headers=super_h, json={"responsable_whatsapp": "+226 70 00 00 01", "responsable_nom": "Responsable"})
    assert client.put("/api/automations/arrivee", headers=super_h, json={"actif": True}).status_code == 200
    client.put("/api/automations/arrivee", headers=super_h, json={"actif": True})
    r2, ch2, cl2 = _sejour_entreprise(client, super_h, "L6-2")
    textes = [c["text"]["body"] for c in wa if c.get("type") == "text"]
    assert any("chambre L6-2" in t and cl2["code"] in t and "TEST" not in t for t in textes)  # code client, jamais le nom
    assert any(c["to"] == "22670000001" for c in wa)  # envoyé au responsable (le code TV part, lui, chez le client)
    journal = client.get("/api/automations", headers=super_h).json()["journal"]
    assert journal[0]["statut"] == "envoye"


def test_automation_inactive_ou_sans_responsable_n_envoie_rien(client, super_h, wa):
    client.put("/api/automations/depart", headers=super_h, json={"actif": False})
    r, ch, _ = _sejour_entreprise(client, super_h, "L6-3")
    client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 20000, "mode": "especes"})
    avant = len(wa)
    client.post(f"/api/reservations/{r['id']}/depart", headers=super_h)
    assert not [c for c in wa[avant:] if "Départ" in c.get("text", {}).get("body", "")]


def test_automation_panne_whatsapp_ne_bloque_rien(client, super_h, wa, monkeypatch):
    monkeypatch.setattr("app.whatsapp.appel_graph", lambda *a, **k: (400, {"error": {"message": "fenêtre fermée"}}))
    client.put("/api/automations/paiement_recu", headers=super_h, json={"actif": True})
    r, _, _ = _sejour_entreprise(client, super_h, "L6-4")
    p = client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 5000, "mode": "especes"})
    assert p.status_code == 200  # le paiement est enregistré malgré l'échec
    assert client.get("/api/automations", headers=super_h).json()["journal"][0]["statut"] == "echec"
    assert client.post("/api/automations/test", headers=super_h).status_code == 502


def test_code_tv_arrivee_connexion_et_compte(client, super_h):
    """Sans WhatsApp actif, la réception reçoit le code ; chambre + code ouvrent le compte (aucune identité), 5 échecs bloquent, nouveau code annule l'ancien."""
    r, ch, cl = _sejour_entreprise(client, super_h, "L6-5", 20000)
    arrivee = client.get(f"/api/reservations/{r['id']}", headers=super_h)
    assert arrivee.status_code == 200
    nouveau = client.post(f"/api/reservations/{r['id']}/code-tv", headers=super_h).json()
    code = nouveau["code"]
    assert nouveau["actif"] and not nouveau["envoye"] and len(code) == 6
    client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 5000, "mode": "especes"})
    c = client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": code})
    assert c.status_code == 200, c.text
    compte = c.json()["compte"]
    assert compte["total_du"] == 20000 and compte["paye"] == 5000 and compte["solde"] == 15000 and "TEST" not in str(compte) and cl["code"] not in str(compte)
    jeton = c.json()["jeton"]
    assert client.get("/api/tv/compte", headers={"X-Tv-Jeton": jeton}).json()["solde"] == 15000
    assert client.get("/api/tv/compte", headers={"X-Tv-Jeton": "faux"}).status_code == 401
    # Mauvais code / chambre inconnue : même réponse ; 5 échecs bloquent la chambre
    assert client.post("/api/tv/connexion", json={"chambre": "ZZZ", "code": code}).json()["detail"] == "Numéro de chambre ou code incorrect."
    for _ in range(5):
        assert client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": "000000"}).status_code == 401
    assert "Trop d'essais" in client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": code}).json()["detail"]
    # Nouveau code : débloque, annule l'ancien code et les sessions ouvertes
    from app import db
    db.maj("reservations", r["id"], {"tv_bloque_jusqu": None})
    code2 = client.post(f"/api/reservations/{r['id']}/code-tv", headers=super_h).json()["code"]
    assert client.get("/api/tv/compte", headers={"X-Tv-Jeton": jeton}).status_code == 401
    assert client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": code}).status_code == 401 or code == code2
    assert client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": code2}).status_code == 200
    # Départ : la session TV prend fin
    jeton2 = client.post("/api/tv/connexion", json={"chambre": "L6-5", "code": code2}).json()["jeton"]
    client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 15000, "mode": "especes"})
    client.post(f"/api/reservations/{r['id']}/depart", headers=super_h)
    assert client.get("/api/tv/compte", headers={"X-Tv-Jeton": jeton2}).status_code == 401


def test_code_tv_envoye_par_whatsapp(client, super_h, wa):
    """WhatsApp actif : le code part chez le client et n'est PAS renvoyé à la réception."""
    ch = client.post("/api/chambres", headers=super_h, json={"numero": "L6-6", "nom": "TV wa", "capacite": 2, "tarif_nuit": 10000}).json()
    cl = client.post("/api/clients", headers=super_h, json={"nom": "WATEST", "prenom": "Awa", "nationalite": "Burkinabè", "type_piece": "CNIB", "numero_piece": "B66",
                                                            "telephone": "+226 71 66 66 66"}).json()
    r = client.post("/api/reservations", headers=super_h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": date.today().isoformat(), "nombre": 1}).json()
    a = client.post(f"/api/reservations/{r['id']}/arrivee", headers=super_h).json()
    assert a["tv"]["envoye"] and a["tv"]["code"] is None
    msg = [c for c in wa if c.get("to") == "22671666666"][-1]["text"]["body"]
    assert "L6-6" in msg and "/tv" in msg
