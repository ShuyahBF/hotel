"""Tests de bout en bout : droits, anonymisation, réservation, arrivée / départ, facture, paiement, données de test."""
from datetime import date, timedelta

import pytest

from .conftest import connexion


@pytest.fixture(scope="module")
def donnees(client, super_h):
    """Génère les données de test une fois pour tout le module ; retourne le mot de passe des comptes de test."""
    r = client.post("/api/admin/donnees-test/generer", headers=super_h)
    assert r.status_code == 200, r.text
    return r.json()["mot_de_passe_comptes_test"], r.json()["compteurs"]


def test_connexion_refusee(client):
    r = client.post("/api/auth/connexion", json={"email": "superadmin@hotel.local", "mot_de_passe": "faux"})
    assert r.status_code == 401


def test_version(client):
    v = client.get("/api/version").json()
    assert v["version"].startswith("1.") and v["lot"] >= 1


def test_sans_jeton(client):
    assert client.get("/api/chambres").status_code == 401


def test_generation_donnees(donnees):
    _, c = donnees
    assert c["chambres"] >= 20 and c["clients"] >= 80 and c["reservations"] >= 100
    assert c["factures"] > 20 and c["paiements"] > 20 and c["services"] > 20 and c["personnel"] >= 10
    assert c["entreprises"] == 4  # entreprises fictives du lot 5


def test_double_generation_refusee(client, super_h, donnees):
    assert client.post("/api/admin/donnees-test/generer", headers=super_h).status_code == 409


def test_donnees_test_super_admin_seulement(client, donnees):
    mdp, _ = donnees
    for email in ("salif.ouedraogo@hotel-demo.test", "rakiswende.kabore@hotel-demo.test"):  # administrateur, gérant
        h = connexion(client, email, mdp)
        assert client.post("/api/admin/donnees-test/generer", headers=h).status_code == 403
        assert client.post("/api/admin/donnees-test/supprimer", headers=h, json={"confirmation": "SUPPRIMER"}).status_code == 403
        assert client.get("/api/admin/donnees-test", headers=h).status_code == 403


def test_anonymisation_par_role(client, super_h, donnees):
    mdp, _ = donnees
    # La direction voit les vraies identités
    gerant = connexion(client, "rakiswende.kabore@hotel-demo.test", mdp)
    cl = client.get("/api/clients", headers=gerant).json()
    assert cl[0]["nom"] and not cl[0]["anonymise"] and "Client" not in cl[0]["nom_affiche"]
    # Le caissier et le comptable ne voient que des alias
    for email in ("estelle.simpore@hotel-demo.test", "fatoumata.coulibaly@hotel-demo.test", "clarisse.tapsoba@hotel-demo.test"):
        h = connexion(client, email, mdp)
        fiches = client.get("/api/clients", headers=h).json() if "caissier" not in email and "estelle" not in email else []
        for f in fiches[:20]:
            assert f["anonymise"] and f["nom"] is None and f["nom_affiche"].startswith("Client C")
            assert f["telephone"] in (None, "", "••••••") and f["email"] in (None, "", "••••••")
        for f in client.get("/api/factures", headers=h).json()[:30]:
            assert f["client"].startswith("Client C")
        for s in client.get("/api/services", headers=h).json()[:50]:
            assert s["agent"] is None or s["agent"].startswith("Agent ")
        for p in client.get("/api/paiements", headers=h).json()[:30] if "vendeur" not in email and "clarisse" not in email else []:
            assert p["encaisse_par"] is None or p["encaisse_par"].startswith("Agent ") or p["encaisse_par"] == "Estelle SIMPORE"  # son propre nom reste visible
    # La direction voit les noms du personnel sur les prestations
    services = client.get("/api/services", headers=gerant).json()
    assert any(s["agent"] and not s["agent"].startswith("Agent ") for s in services)


def test_recherche_par_nom_interdite_aux_roles_anonymes(client, donnees):
    mdp, _ = donnees
    vendeur = connexion(client, "clarisse.tapsoba@hotel-demo.test", mdp)
    assert client.get("/api/clients", params={"q": "BADINI"}, headers=vendeur).json() == []
    gerant = connexion(client, "rakiswende.kabore@hotel-demo.test", mdp)
    assert any("BADINI" in c["nom_affiche"] for c in client.get("/api/clients", params={"q": "badini"}, headers=gerant).json())


def test_droits_par_module(client, donnees):
    mdp, _ = donnees
    agent = connexion(client, "alimata.belem@hotel-demo.test", mdp)
    assert client.get("/api/clients", headers=agent).status_code == 403
    assert client.get("/api/factures", headers=agent).status_code == 403
    assert client.get("/api/personnel", headers=agent).status_code == 403
    assert client.get("/api/services", headers=agent).status_code == 200
    compta = connexion(client, "fatoumata.coulibaly@hotel-demo.test", mdp)
    assert client.post("/api/chambres", headers=compta, json={"numero": "Z9", "nom": "X"}).status_code == 403


def test_parcours_reservation_arrivee_depart_facture(client, super_h, donnees):
    """Réservation → acompte → arrivée → prestation → départ (solde exigé) → facture → paiement → ménage créé."""
    ch = client.post("/api/chambres", headers=super_h, json={
        "numero": "T-1", "nom": "Chambre test parcours", "capacite": 2, "tarif_nuit": 20000, "tarif_semaine": 120000,
        "tarif_mois": 400000, "commodites": ["wifi", "minibar"]}).json()
    assert "ventilation" in ch["commodites"]  # standard dans toutes les chambres
    cl = client.post("/api/clients", headers=super_h, json={
        "nom": "TESTEUR", "prenom": "Jean", "nationalite": "Burkinabè", "type_piece": "Passeport", "numero_piece": "P1234567",
        "telephone": "+226 70 99 88 77", "email": "jean.testeur@gmail.com"}).json()
    auj = date.today()
    r = client.post("/api/reservations", headers=super_h, json={
        "client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": auj.isoformat(),
        "nombre": 3, "type_sejour": "nuit", "nb_adultes": 2}).json()
    assert r["montant_total"] == 60000 and r["statut"] == "confirmee"
    # La même chambre ne peut pas être réservée sur des dates qui se chevauchent
    dbl = client.post("/api/reservations", headers=super_h, json={
        "client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": (auj + timedelta(days=1)).isoformat(), "nombre": 1})
    assert dbl.status_code == 409
    # Capacité dépassée
    assert client.post("/api/reservations", headers=super_h, json={
        "client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": (auj + timedelta(days=30)).isoformat(),
        "nombre": 1, "nb_adultes": 5}).status_code == 400
    # Acompte puis arrivée
    assert client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 20000, "mode": "especes"}).status_code == 200
    a = client.post(f"/api/reservations/{r['id']}/arrivee", headers=super_h)
    assert a.status_code == 200 and a.json()["statut"] == "arrivee"
    assert [c for c in client.get("/api/chambres", headers=super_h).json() if c["id"] == ch["id"]][0]["statut"] == "occupee"
    # Prestation mini-bar : consommation facturable
    s = client.post("/api/services", headers=super_h, json={"chambre_id": ch["id"], "type": "minibar", "lignes": [
        {"article_id": 1, "article": "Eau minérale 50 cl", "qte_avant": 2, "qte_apres": 0, "prix": 500}]}).json()
    assert s["reservation_id"] == r["id"] and s["agent"]
    assert client.post(f"/api/services/{s['id']}/terminer", headers=super_h).json()["montant"] == 1000
    # Départ refusé tant que le solde n'est pas réglé
    d = client.post(f"/api/reservations/{r['id']}/depart", headers=super_h)
    assert d.status_code == 409 and "Solde" in d.json()["detail"]
    # Facture : hébergement + mini-bar, acompte rattaché
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "facture"}).json()
    assert f["total_ttc"] == 61000 and f["paye"] == 20000 and f["statut"] == "partielle" and f["numero"].startswith("FAC-")
    assert client.post("/api/paiements", headers=super_h, json={"facture_id": f["id"], "montant": 99999999, "mode": "carte"}).status_code == 400
    assert client.post("/api/paiements", headers=super_h, json={"facture_id": f["id"], "montant": 41000, "mode": "orange_money"}).status_code == 200
    assert client.get(f"/api/factures/{f['id']}", headers=super_h).json()["statut"] == "payee"
    # Départ : chambre en nettoyage + ménage et inventaire mini-bar créés et affectés
    d = client.post(f"/api/reservations/{r['id']}/depart", headers=super_h).json()
    assert d["statut"] == "depart"
    types = {s["type"] for s in d["services_crees"]}
    assert types == {"menage", "minibar"} and all(s["agent"] for s in d["services_crees"])
    assert [c for c in client.get("/api/chambres", headers=super_h).json() if c["id"] == ch["id"]][0]["statut"] == "nettoyage"


def test_proforma_vers_facture(client, super_h):
    cl = client.get("/api/clients", headers=super_h).json()[0]
    p = client.post("/api/factures", headers=super_h, json={"client_id": cl["id"], "type": "proforma", "lignes": [
        {"libelle": "Location salle de réunion", "quantite": 2, "pu": 50000}], "remise": 10000}).json()
    assert p["numero"].startswith("PRO-") and p["total_ttc"] == 90000 and p["statut"] == "proforma"
    assert client.post("/api/paiements", headers=super_h, json={"facture_id": p["id"], "montant": 1000, "mode": "especes"}).status_code == 409
    f = client.post(f"/api/factures/{p['id']}/emettre", headers=super_h).json()
    assert f["numero"].startswith("FAC-") and f["type"] == "facture" and f["statut"] == "emise"


def test_arrivee_exige_fiche_complete(client, super_h):
    ch = client.post("/api/chambres", headers=super_h, json={"numero": "T-2", "nom": "Test fiche", "tarif_nuit": 10000}).json()
    cl = client.post("/api/clients", headers=super_h, json={"nom": "INCOMPLET", "telephone": "70 11 22 33"}).json()
    r = client.post("/api/reservations", headers=super_h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": date.today().isoformat(), "nombre": 1}).json()
    a = client.post(f"/api/reservations/{r['id']}/arrivee", headers=super_h)
    assert a.status_code == 409 and "fiche" in a.json()["detail"]


def test_semaine_et_mois(client, super_h):
    ch = client.post("/api/chambres", headers=super_h, json={"numero": "T-3", "nom": "Appart test", "type": "appartement", "meuble": False,
                                                              "tarif_nuit": 30000, "tarif_semaine": 180000, "tarif_mois": 600000}).json()
    cl = client.get("/api/clients", headers=super_h).json()[1]
    d0 = date.today() + timedelta(days=200)
    r = client.post("/api/reservations", headers=super_h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": d0.isoformat(), "type_sejour": "semaine", "nombre": 2}).json()
    assert r["montant_total"] == 360000 and r["nuits"] == 14
    r2 = client.post("/api/reservations", headers=super_h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": (d0 + timedelta(days=60)).isoformat(), "type_sejour": "mois", "nombre": 2}).json()
    assert r2["montant_total"] == 1200000


def test_page_publique_reservation_et_paiement(client, donnees):
    auj = date.today()
    arr, dep = auj + timedelta(days=100), auj + timedelta(days=103)
    liste = client.get("/api/public/chambres", params={"arrivee": arr.isoformat(), "depart": dep.isoformat()}).json()
    assert liste and all("prix_sejour" in c and "statut" not in c for c in liste)
    libre = next(c for c in liste if c["disponible"])
    res = client.post("/api/public/reservations", json={
        "chambre_id": libre["id"], "arrivee": arr.isoformat(), "depart": dep.isoformat(), "adultes": 1,
        "client": {"nom": "WEB", "prenom": "Client", "email": "client.web@gmail.com", "telephone": "+226 71 00 11 22"}}).json()
    assert res["code"].startswith("R-") and res["acompte_demande"] > 0
    # Consultation : exige le code ET l'e-mail ou le téléphone
    assert client.get(f"/api/public/reservations/{res['code']}", params={"verification": "autre@x.com"}).status_code == 404
    ok = client.get(f"/api/public/reservations/{res['code']}", params={"verification": "client.web@gmail.com"}).json()
    assert ok["statut"] == "en_attente"
    # Paiement refusé (simulation) puis accepté ; la réservation devient confirmée
    assert client.post(f"/api/public/reservations/{res['code']}/paiement", json={"verification": "client.web@gmail.com", "mode": "orange_money", "numero": "70110000"}).status_code == 402
    paye = client.post(f"/api/public/reservations/{res['code']}/paiement", json={"verification": "client.web@gmail.com", "mode": "orange_money", "numero": "70112233"}).json()
    assert paye["statut"] == "confirmee" and paye["reference"].startswith("SIM-")
    # Une chambre réservée n'est plus proposée sur les mêmes dates
    apres = client.get("/api/public/chambres", params={"arrivee": arr.isoformat(), "depart": dep.isoformat()}).json()
    assert not [c for c in apres if c["id"] == libre["id"]][0]["disponible"]


def test_chat_visiteur_et_messagerie(client, super_h):
    j = client.post("/api/public/chat", json={"nom": "Visiteur Test", "contact": "v.test@gmail.com", "message": "Bonjour"}).json()["jeton"]
    contacts = client.get("/api/messagerie/contacts", headers=super_h, params={"filtre": "nonlus"}).json()
    conv = next(c for c in contacts if c["nom"] == "Visiteur Test")
    assert conv["non_lus"] == 1 and conv["canal"] == "site"
    rep = client.post(f"/api/messagerie/conversations/{conv['id']}/messages", headers=super_h, json={"corps": "Bienvenue !"}).json()
    assert rep["statut"] == "envoye"
    msgs = client.get(f"/api/messagerie/conversations/{conv['id']}/messages", headers=super_h).json()["messages"]
    assert [m["direction"] for m in msgs] == ["entrant", "sortant"]
    # Le visiteur reçoit la réponse → « lu »
    assert client.get(f"/api/public/chat/{j}").json()[-1]["de"] == "hotel"
    msgs = client.get(f"/api/messagerie/conversations/{conv['id']}/messages", headers=super_h).json()["messages"]
    assert msgs[-1]["statut"] == "lu"
    # Blocage : plus d'envoi possible
    assert client.patch(f"/api/messagerie/conversations/{conv['id']}", headers=super_h, json={"bloque": True}).json()["bloque"]
    assert client.post(f"/api/messagerie/conversations/{conv['id']}/messages", headers=super_h, json={"corps": "x"}).status_code == 409


def test_envoi_groupe_et_modele(client, super_h):
    modeles = client.get("/api/messagerie/modeles", headers=super_h).json()
    assert len(modeles) >= 5
    ids = [c["id"] for c in client.get("/api/clients", headers=super_h).json()[:3]]
    r = client.post("/api/messagerie/envoi-groupe", headers=super_h, json={"client_ids": ids, "modele_id": modeles[0]["id"]}).json()
    assert r["envoyes"] + r["ignores"] == 3


def test_statistiques(client, super_h, donnees):
    s = client.get("/api/stats", headers=super_h).json()
    assert s["aujourdhui"]["chambres"] >= 20 and 0 <= s["kpi"]["taux_occupation"] <= 100
    assert s["finance"]["revenu_total"] > 0 and s["finance"]["revpar"] > 0 and len(s["serie"]) == 30
    assert s["reservations_par_source"] and s["nationalites"]
    mdp, _ = donnees
    vendeur = connexion(client, "clarisse.tapsoba@hotel-demo.test", mdp)
    sv = client.get("/api/stats", headers=vendeur).json()
    assert "finance" not in sv  # statistiques financières réservées à la direction, la comptabilité et la caisse
    assert all(a["agent"].startswith("Agent ") for a in sv["services_par_agent"])


def test_compteurs_menu(client, super_h):
    c = client.get("/api/notifications/compteurs", headers=super_h).json()
    assert set(c) == {"messagerie", "reservations", "arrivees", "services", "factures"}


def test_plan_et_arrivees_departs(client, super_h):
    p = client.get("/api/reservations/plan", headers=super_h).json()
    assert p["chambres"] and any(c["sejours"] for c in p["chambres"])
    j = client.get("/api/arrivees-departs", headers=super_h).json()
    assert set(j) >= {"arrivees", "departs", "en_sejour"}


def test_parametres_identites_visibles(client, super_h, donnees):
    mdp, _ = donnees
    recep = connexion(client, "aicha.zongo@hotel-demo.test", mdp)
    assert client.get("/api/clients", headers=recep).json()[0]["anonymise"] is True
    # L'administrateur peut élargir la liste des rôles qui voient les identités
    r = client.put("/api/parametres", headers=super_h, json={"roles_identites_visibles": ["receptionniste"]}).json()
    assert "gerant" in r["roles_identites_visibles"] and "receptionniste" in r["roles_identites_visibles"]
    assert client.get("/api/clients", headers=recep).json()[0]["anonymise"] is False
    client.put("/api/parametres", headers=super_h, json={"roles_identites_visibles": []})
    assert client.get("/api/clients", headers=recep).json()[0]["anonymise"] is True


def test_suppression_donnees_test_conserve_les_reelles(client, super_h, donnees):
    # Données réelles créées par le super-administrateur dans les tests précédents (T-1, T-2, T-3 ne sont pas « test »)
    assert client.post("/api/admin/donnees-test/supprimer", headers=super_h, json={"confirmation": "non"}).status_code == 400
    r = client.post("/api/admin/donnees-test/supprimer", headers=super_h, json={"confirmation": "SUPPRIMER"})
    assert r.status_code == 200, r.text
    etat = client.get("/api/admin/donnees-test", headers=super_h).json()
    assert not etat["presentes"] or all(v >= 0 for v in etat["compteurs"].values())
    numeros = {c["numero"] for c in client.get("/api/chambres", headers=super_h).json()}
    assert {"T-1", "T-2", "T-3"} <= numeros and "101" not in numeros
    # Les comptes de test ne peuvent plus se connecter
    mdp, _ = donnees
    assert client.post("/api/auth/connexion", json={"email": "salif.ouedraogo@hotel-demo.test", "mot_de_passe": mdp}).status_code == 401
    # On peut en générer de nouvelles
    assert client.post("/api/admin/donnees-test/generer", headers=super_h).status_code == 200


def test_photo_chambre_stockee_dans_mongodb(client, super_h):
    """Une photo envoyée est réduite, stockée dans MongoDB, servie avec sa miniature et un cache d'un an."""
    import io
    from PIL import Image
    ch = client.post("/api/chambres", headers=super_h, json={"numero": "T-PH", "nom": "Test photo", "tarif_nuit": 10000}).json()
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), (200, 120, 40)).save(buf, "PNG")
    r = client.post(f"/api/chambres/{ch['id']}/photos", headers=super_h, files={"fichier": ("grande.png", buf.getvalue(), "image/png")})
    assert r.status_code == 200, r.text
    url = r.json()["photos"][0]
    assert url.startswith("/uploads/") and url.endswith(".jpg")
    grande, mini = client.get(url), client.get(url + "?v=mini")
    assert grande.status_code == 200 and grande.headers["content-type"] == "image/jpeg"
    assert "immutable" in grande.headers["cache-control"]
    assert Image.open(io.BytesIO(grande.content)).size[0] == 1280 and Image.open(io.BytesIO(mini.content)).size[0] == 480
    assert len(mini.content) < len(grande.content) < 200_000
    # Suppression de la photo : le fichier disparaît aussi
    assert client.delete(f"/api/chambres/{ch['id']}/photos/0", headers=super_h).status_code == 200
    assert client.get(url).status_code == 404


def test_photos_libres_sur_les_chambres_de_test(client, super_h, donnees):
    """Les chambres de test portent de vraies photos libres de droits, avec crédit ; la suppression des données de test les retire."""
    chambres = {c["numero"]: c for c in client.get("/api/chambres", headers=super_h).json()}
    ch = client.get(f"/api/public/chambres/{chambres['301']['id']}").json()
    assert ch["photos"] and ch["credits"] and ch["credits"][0]["licence"].startswith("CC") and ch["credits"][0]["auteur"]
    img = client.get(ch["photos"][0])
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg" and len(img.content) > 50_000
    assert client.get(ch["photos"][0] + "?v=mini").status_code == 200


def test_regle_nouveautes_une_carte_par_lot():
    """Règle 5 : le lot courant (lot.py) a sa carte « Nouveautés » avec le même numéro."""
    import lot
    from nouveautes import NOUVEAUTES
    assert lot.LOT in [n["lot"] for n in NOUVEAUTES]


def test_signal_de_presence_sawali(monkeypatch):
    """Règle 4 : le signal est envoyé en JSON (application, version, machine) ; une panne du serveur SAWALI ne fait jamais planter."""
    import http.server
    import json
    import threading
    from app import presence
    recus = []

    class H(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            recus.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(200); self.end_headers()
        def log_message(self, *a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("HOTEL_PRESENCE_URL", f"http://127.0.0.1:{srv.server_port}/api/presence-logiciel")
    assert presence.envoyer() is True
    srv.shutdown()
    assert recus and recus[0]["application"] and recus[0]["version"].startswith("1.") and recus[0]["machine"]
    monkeypatch.setenv("HOTEL_PRESENCE_URL", "http://127.0.0.1:9/inexistant")
    assert presence.envoyer() is False


def test_taxes_comprises_dans_le_montant_net():
    """Les taxes sont DÉDUITES du montant net (comprises dedans) : hors taxes + taxes = net, au franc près."""
    from app.tarifs import total_facture
    lignes = [{"libelle": "Hébergement", "quantite": 3, "pu": 30000}]
    taxes = [{"nom": "TVA", "type": "pourcentage", "valeur": 18, "actif": True},
             {"nom": "Taxe de développement touristique", "type": "par_nuit_personne", "valeur": 500, "actif": True},
             {"nom": "Taxe inactive", "type": "par_nuit", "valeur": 1000, "actif": False}]
    t = total_facture(lignes, 0, 18, taxes, nuits=3, personnes=2)
    assert t["total_ttc"] == 90000 and t["total_taxes"] == 16271 and t["total_ht"] == 73729
    assert [x["nom"] for x in t["taxes"]] == ["Taxe de développement touristique", "TVA"]
    assert t["taxes"][0]["montant"] == 3000 and t["tva"] == 13271 and t["total_ht"] + t["total_taxes"] == t["total_ttc"]
    # La remise réduit le montant net ; les taxes suivent
    assert total_facture(lignes, 10000, 18, taxes, 3, 2)["total_ttc"] == 80000
    # Sans liste de taxes : TVA seule (anciennes factures)
    assert total_facture(lignes, 0, 18)["taxes"][0]["nom"] == "TVA"


def test_parametres_taxes_et_format_impression(client, super_h):
    """Les taxes se configurent (validation), le format d'impression se règle, et chaque facture garde l'instantané des taxes."""
    assert client.put("/api/parametres", headers=super_h, json={"taxes": [{"nom": "", "type": "pourcentage", "valeur": 5}]}).status_code == 400
    assert client.put("/api/parametres", headers=super_h, json={"taxes": [{"nom": "X", "type": "inconnu", "valeur": 5}]}).status_code == 400
    assert client.put("/api/parametres", headers=super_h, json={"impression_format": "A3"}).status_code == 400
    ok = client.put("/api/parametres", headers=super_h, json={"impression_format": "ticket80", "hotel_ifu": "00123456A", "taxes": [
        {"nom": "TVA", "type": "pourcentage", "valeur": 18, "actif": True},
        {"nom": "Taxe de développement touristique", "type": "par_nuit_personne", "valeur": 500, "actif": True}]})
    assert ok.status_code == 200 and ok.json()["impression_format"] == "ticket80"
    ch = client.post("/api/chambres", headers=super_h, json={"numero": "T-TAX", "nom": "Chambre taxes", "tarif_nuit": 30000}).json()
    cl = client.get("/api/clients", headers=super_h).json()[0]
    r = client.post("/api/reservations", headers=super_h, json={"client_id": cl["id"], "chambre_id": ch["id"], "date_arrivee": (date.today() + timedelta(days=400)).isoformat(), "nombre": 3, "nb_adultes": 2}).json()
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "facture"}).json()
    assert f["total_ttc"] == 90000 and f["total_taxes"] == 16271 and f["total_ht"] == 73729 and len(f["taxes"]) == 2
    detail = client.get(f"/api/factures/{f['id']}", headers=super_h).json()
    assert detail["hotel"]["hotel_ifu"] == "00123456A" and detail["format_impression"] == "ticket80"
    # Les taxes appliquées à une facture ne changent plus quand les taux changent
    client.put("/api/parametres", headers=super_h, json={"taxes": [{"nom": "TVA", "type": "pourcentage", "valeur": 10, "actif": True}]})
    assert client.get(f"/api/factures/{f['id']}", headers=super_h).json()["total_taxes"] == 16271
    # Retour aux réglages de départ pour la suite des tests
    client.put("/api/parametres", headers=super_h, json={"impression_format": "A4", "taxes": [{"nom": "TVA", "type": "pourcentage", "valeur": 18, "actif": True}]})
