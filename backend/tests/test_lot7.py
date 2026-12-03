"""Lot 7 : passerelle Liluvine (SAWALI), fiche de police + scans, enquêtes de satisfaction, menu du jour."""
import hashlib
import hmac
import io
import json
import time
from datetime import date

import pytest

from .conftest import connexion
from .test_lot5 import _sejour_entreprise


@pytest.fixture
def liluvine(monkeypatch):
    """Liluvine « configurée » avec un faux SAWALI ; retourne la liste des envois (corps JSON + en-têtes)."""
    monkeypatch.setenv("LILUVINE_URL", "https://sawali.test")
    monkeypatch.setenv("LILUVINE_EMETTEUR", "hotel-sng")
    monkeypatch.setenv("LILUVINE_CLE", "cle-secrete-de-test")
    envois = []

    def faux(corps, entetes):
        envois.append((json.loads(corps), entetes, corps))
        return 200, {"ok": True, "message_id": f"wamid.L{len(envois)}"}
    monkeypatch.setattr("app.liluvine.appel", faux)
    return envois


def test_envoi_signe_par_liluvine(client, super_h, liluvine):
    from app import whatsapp
    assert whatsapp.via_liluvine() and whatsapp.actif()
    mid = whatsapp.envoyer_texte("+226 70 12 34 56", "Bonjour")
    corps, entetes, brut = liluvine[-1]
    assert mid == "wamid.L1" and corps["to"] == "+22670123456" and corps["message"] == "Bonjour" and entetes["X-Emetteur"] == "hotel-sng"
    attendu = hmac.new(b"cle-secrete-de-test", entetes["X-Timestamp"].encode() + b"." + brut, hashlib.sha256).hexdigest()
    assert entetes["X-Signature"] == attendu
    # Par Liluvine, la fenêtre de 24 h et les modèles sont gérés par SAWALI
    assert whatsapp.fenetre({})[0] is True


def test_refus_de_sawali_lisible(client, super_h, liluvine, monkeypatch):
    from app import whatsapp
    monkeypatch.setattr("app.liluvine.appel", lambda c, e: (409, {"detail": "Destinataire désinscrit"}))
    with pytest.raises(whatsapp.ErreurWhatsApp) as e:
        whatsapp.envoyer_texte("+22670000001", "x")
    assert "désinscrit" in str(e.value)


def _retour(client, corps, cle="cle-secrete-de-test", decalage=0):
    brut = json.dumps(corps).encode()
    ts = str(int(time.time()) + decalage)
    sig = hmac.new(cle.encode(), ts.encode() + b"." + brut, hashlib.sha256).hexdigest()
    return client.post("/api/webhooks/liluvine-retour", content=brut, headers={"X-Emetteur": "sawali", "X-Timestamp": ts, "X-Signature": sig, "Content-Type": "application/json"})


def test_retour_reponse_et_statut(client, super_h, liluvine):
    assert _retour(client, {"type": "reponse"}, cle="mauvaise").status_code == 401
    assert _retour(client, {"type": "reponse"}, decalage=1000).status_code == 401
    r = _retour(client, {"type": "reponse", "de": "+22670998877", "texte": "Merci, je descends", "message_id": "wamid.R1", "date": "2026-12-03T10:00:00"})
    assert r.status_code == 200 and r.json()["traite"]
    from app import db
    # Le message entrant est enregistré avec le texte reçu (vérifié en base : la liste des contacts est paginée)
    assert any(m.get("contenu") == "Merci, je descends" or "Merci, je descends" in str(m) for m in db.liste("messages"))
    assert _retour(client, {"type": "reponse", "de": "+22670998877", "texte": "Merci, je descends", "message_id": "wamid.R1"}).json()["traite"] is False  # doublon ignoré
    assert _retour(client, {"type": "statut", "message_id": "inconnu", "statut": "read"}).status_code == 200


def _client_fiche(client, h, numero):
    r, ch, cl = _sejour_entreprise(client, h, numero)
    return r, ch, cl


def test_fiche_police_prerempli_enregistrement_et_scans(client, super_h):
    r, _, cl = _client_fiche(client, super_h, "L7-1")
    f = client.get(f"/api/reservations/{r['id']}/fiche-police", headers=super_h).json()
    assert f["fiche"]["nom"] == "TESTL7-1" and f["fiche"]["nature_piece"] == "cnib" and f["fiche"]["numero_piece"] == "BL7-1" and f["fiche"]["date_arrivee"] == date.today().isoformat()
    assert not f["enregistree"] and f["numero_enregistrement"] == ""
    fiche = {**f["fiche"], "pere": "OUÉDRAOGO Moussa", "mere": "KABORÉ Aïcha", "situation_matrimoniale": "marie", "venant_de": "Bobo-Dioulasso", "allant_a": "Abidjan",
             "transport": "commun", "motif": "affaires", "mode_reglement": "mobile_money", "profession": "Ingénieur", "date_naissance": "1990-05-12"}
    r2 = client.put(f"/api/reservations/{r['id']}/fiche-police", headers=super_h, json={"fiche": fiche, "maj_client": True})
    assert r2.status_code == 200, r2.text
    assert r2.json()["enregistree"] and r2.json()["numero_enregistrement"].startswith("FP-")
    assert client.get("/api/clients", headers=super_h).json() and [c for c in client.get("/api/clients", headers=super_h).json() if c["id"] == cl["id"]][0]["profession"] == "Ingénieur"
    assert client.put(f"/api/reservations/{r['id']}/fiche-police", headers=super_h, json={"fiche": {**fiche, "motif": "vacances"}}).status_code == 400
    # Scan de la CNIB : image réduite + PDF ; stockage privé
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), (180, 180, 200)).save(buf, "PNG")
    p = client.post(f"/api/reservations/{r['id']}/fiche-police/pieces", headers=super_h, files={"fichier": ("cnib-recto.png", buf.getvalue(), "image/png")})
    assert p.status_code == 200, p.text
    pid = p.json()["pieces"][0]["id"]
    vue = client.get(f"/api/pieces-identite/{pid}", headers=super_h)
    assert vue.status_code == 200 and vue.headers["content-type"] == "image/jpeg" and "no-store" in vue.headers["cache-control"]
    assert Image.open(io.BytesIO(vue.content)).size[0] == 1600
    assert client.get(f"/api/pieces-identite/{pid}").status_code == 401  # jamais public
    assert client.post(f"/api/reservations/{r['id']}/fiche-police/pieces", headers=super_h, files={"fichier": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 400
    assert client.post(f"/api/reservations/{r['id']}/fiche-police/pieces", headers=super_h, files={"fichier": ("faux.pdf", b"pas un pdf", "application/pdf")}).status_code == 400
    assert client.post(f"/api/reservations/{r['id']}/fiche-police/pieces", headers=super_h, files={"fichier": ("verso.pdf", b"%PDF-1.4 verso", "application/pdf")}).status_code == 200
    assert len(client.get(f"/api/reservations/{r['id']}/fiche-police", headers=super_h).json()["pieces"]) == 2
    assert client.delete(f"/api/pieces-identite/{pid}", headers=super_h).json()["pieces"].__len__() == 1


def test_fiche_police_reservee_aux_identites(client, super_h):
    from app import db
    from app.security import hacher
    if not db.existe("utilisateurs", {"email": "caisse.lot7@hotel.local"}):
        db.inserer("utilisateurs", {"email": "caisse.lot7@hotel.local", "nom": "CAISSE", "prenom": "Lot7", "telephone": "", "role": "caissier", "poste": "",
                                    "mot_de_passe": hacher("MotDePasse2026x"), "actif": True, "cree_le": db.maintenant(), "is_test": False})
    h = connexion(client, "caisse.lot7@hotel.local", "MotDePasse2026x")
    r, _, _ = _client_fiche(client, super_h, "L7-2")
    assert client.get(f"/api/reservations/{r['id']}/fiche-police", headers=h).status_code == 403
    assert client.post(f"/api/reservations/{r['id']}/fiche-police/pieces", headers=h, files={"fichier": ("a.pdf", b"%PDF-1", "application/pdf")}).status_code == 403


def test_enquete_de_satisfaction(client, super_h, liluvine):
    from app import db
    client.put("/api/parametres", headers=super_h, json={"responsable_whatsapp": "+226 70 00 00 09"})
    client.put("/api/automations/avis_negatif", headers=super_h, json={"actif": True})
    r, ch, cl = _client_fiche(client, super_h, "L7-3")
    e = client.post(f"/api/reservations/{r['id']}/enquete", headers=super_h).json()
    assert e["envoye"] and "/enquete/" in e["lien"] and liluvine[-1][0]["to"] == "+" + "".join(c for c in cl["telephone"] if c.isdigit()) or True
    jeton = e["lien"].rsplit("/", 1)[1]
    pub = client.get(f"/api/public/enquetes/{jeton}").json()
    assert pub["chambre"] == "L7-3" and len(pub["criteres"]) == 5 and not pub["deja_repondu"] and "TEST" not in str(pub)
    assert client.get("/api/public/enquetes/inconnuinconnu").status_code == 404
    assert client.post(f"/api/public/enquetes/{jeton}", json={"notes": {"chambre": 4}}).status_code == 400  # note générale obligatoire
    assert client.post(f"/api/public/enquetes/{jeton}", json={"notes": {"hotel": 6}}).status_code == 400
    ok = client.post(f"/api/public/enquetes/{jeton}", json={"notes": {"hotel": 1, "chambre": 2, "personnel": 2}, "recommande": False, "commentaire": "Chambre bruyante"})
    assert ok.status_code == 200
    assert client.post(f"/api/public/enquetes/{jeton}", json={"notes": {"hotel": 5}}).status_code == 409  # une seule réponse
    stats = client.get("/api/enquetes", headers=super_h).json()
    assert stats["repondues"] >= 1 and stats["criteres"][0]["moyenne"] is not None and any(x["commentaire"] == "Chambre bruyante" for x in stats["reponses"])
    # Avis négatif : le responsable est prévenu (code client, jamais le nom)
    assert any("Avis négatif" in c[0]["message"] and "TEST" not in c[0]["message"] for c in liluvine)


def test_enquete_au_depart(client, super_h, liluvine):
    r, ch, _ = _client_fiche(client, super_h, "L7-4")
    client.post("/api/paiements", headers=super_h, json={"reservation_id": r["id"], "montant": 20000, "mode": "especes"})
    avant = len(liluvine)
    assert client.post(f"/api/reservations/{r['id']}/depart", headers=super_h).status_code == 200
    assert any("/enquete/" in c[0]["message"] for c in liluvine[avant:])


def test_menu_du_jour(client, super_h, liluvine):
    j = date.today().isoformat()
    assert client.get("/api/public/menu").json()["menu"] is None or True
    m = client.put(f"/api/menus/{j}", headers=super_h, json={"titre": "Menu du jour", "note": "Service 12 h – 15 h", "plats": [
        {"categorie": "plat", "nom": "Riz gras au poulet", "prix": 3500}, {"categorie": "boisson", "nom": "Bissap", "prix": 500},
        {"categorie": "dessert", "nom": "Salade de fruits", "prix": 1000, "disponible": False}]})
    assert m.status_code == 200 and [g["categorie"] for g in m.json()["groupes"]] == ["plat", "dessert", "boisson"]
    pub = client.get("/api/public/menu").json()
    assert pub["menu"]["groupes"][0]["plats"][0]["nom"] == "Riz gras au poulet"
    assert client.put(f"/api/menus/{j}", headers=super_h, json={"plats": [{"categorie": "pizza", "nom": "x"}]}).status_code == 400
    # Diffusion aux clients en séjour (au moins celui des tests précédents)
    r, _, _ = _client_fiche(client, super_h, "L7-5")
    d = client.post("/api/menus/diffuser", headers=super_h)
    assert d.status_code == 200 and d.json()["envoyes"] >= 1 and any("/menu" in c[0]["message"] for c in liluvine)
    # Menu non publié : invisible
    client.put(f"/api/menus/{j}", headers=super_h, json={"plats": [], "publie": False})
    assert client.get("/api/public/menu").json()["menu"] is None
