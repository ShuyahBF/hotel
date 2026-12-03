"""Lot 10 : carte, commandes de restauration, room service imputé au séjour, résumé du jour."""
from .test_lot5 import _sejour_entreprise


def _plat(client, h, nom="Riz gras", prix=3500, cat="plat", **kw):
    return client.post("/api/restauration/carte", headers=h, json={"nom": nom, "categorie": cat, "prix": prix, **kw}).json()


def test_carte_et_commande_room_service(client, super_h):
    riz, jus = _plat(client, super_h), _plat(client, super_h, "Jus de bissap", 800, "boisson")
    assert client.post("/api/restauration/carte", headers=super_h, json={"nom": "Pizza", "categorie": "pizza", "prix": 1}).status_code == 400
    r, _, _ = _sejour_entreprise(client, super_h, "L10-1")
    # Hors séjour : refusé
    assert client.post("/api/restauration/commandes", headers=super_h, json={"type": "room_service", "lignes": [{"plat_id": riz["id"]}]}).status_code == 409
    c = client.post("/api/restauration/commandes", headers=super_h, json={"type": "room_service", "reservation_id": r["id"],
                    "lignes": [{"plat_id": riz["id"], "quantite": 2}, {"plat_id": jus["id"], "quantite": 1, "remarque": "sans glace"}]}).json()
    assert c["montant"] == 7800 and c["statut"] == "nouvelle" and c["numero"] >= 1
    # Le prix de la commande est figé
    client.put(f"/api/restauration/carte/{riz['id']}", headers=super_h, json={"nom": "Riz gras", "categorie": "plat", "prix": 9999})
    assert client.get("/api/restauration/commandes", headers=super_h).json()[0]["montant"] == 7800
    assert client.post(f"/api/restauration/commandes/{c['id']}/servir", headers=super_h).status_code == 409  # il faut d'abord la préparer
    for a in ("preparer", "prete", "servir"):
        assert client.post(f"/api/restauration/commandes/{c['id']}/{a}", headers=super_h).status_code == 200
    assert client.post(f"/api/restauration/commandes/{c['id']}/annuler", headers=super_h).status_code == 409  # déjà servie
    res = client.get("/api/restauration/resume", headers=super_h).json()
    assert res["total"] == 7800 and res["plats_populaires"][0]["plat"] == "Riz gras" and res["en_cours"] == 0
    # Imputée sur la chambre : la facture du séjour contient la commande, une seule fois
    f = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "proforma"}).json()
    assert any("Restauration n°" in l["libelle"] and l["pu"] == 7800 for l in f["lignes"])
    # Rattachée à la première facture (comme les autres prestations) : jamais facturée deux fois
    f3 = client.post("/api/factures", headers=super_h, json={"reservation_id": r["id"], "type": "proforma"}).json()
    assert not any("Restauration n°" in l["libelle"] for l in f3["lignes"])


def test_plat_indisponible_et_suppression(client, super_h):
    p = _plat(client, super_h, "Brochettes", 2500, disponible=False)
    r, _, _ = _sejour_entreprise(client, super_h, "L10-2")
    assert client.post("/api/restauration/commandes", headers=super_h, json={"type": "room_service", "reservation_id": r["id"], "lignes": [{"plat_id": p["id"]}]}).status_code == 409
    assert client.delete(f"/api/restauration/carte/{p['id']}", headers=super_h).json()["supprime"] is True
    q = _plat(client, super_h, "Thiéboudienne", 4000)
    client.post("/api/restauration/commandes", headers=super_h, json={"type": "room_service", "reservation_id": r["id"], "lignes": [{"plat_id": q["id"]}]})
    assert client.delete(f"/api/restauration/carte/{q['id']}", headers=super_h).json() == {"supprime": False, "indisponible": True}


def test_restauration_hors_offre(client, super_h):
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": ["whatsapp"]})
    assert client.get("/api/restauration/carte", headers=super_h).status_code == 403
    client.put("/api/parametres", headers=super_h, json={"modules_accordes": None})
    assert client.get("/api/restauration/carte", headers=super_h).status_code == 200
