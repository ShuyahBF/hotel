"""Conversion des documents MongoDB en JSON pour l'API, avec anonymisation selon le rôle de l'utilisateur.

Pour les LISTES, utilisez les fonctions « en lot » (s_reservations, s_factures, s_services, s_paiements) : elles chargent
chambres, clients, personnel et sommes d'un seul coup (une requête par collection, jamais une requête par ligne)."""
import re
from datetime import date, datetime

from . import db
from .anonymisation import masque, nom_client, nom_personnel
from .db import Cache
from .security import ROLES, voit_identites
from .tarifs import total_facture


def iso(v):
    """Date / date-heure au format texte ISO (None reste None ; les dates sont déjà du texte)."""
    return v.isoformat() if isinstance(v, (date, datetime)) else v


def s_chambre(c: dict) -> dict:
    """Chambre ou appartement (aucune donnée personnelle)."""
    return {
        "id": c["id"], "numero": c["numero"], "nom": c["nom"], "type": c.get("type", "chambre"), "categorie": c.get("categorie", ""),
        "meuble": c.get("meuble", True), "etage": c.get("etage", 0), "capacite": c.get("capacite", 2), "nb_lits": c.get("nb_lits", 1),
        "nb_pieces": c.get("nb_pieces", 1), "superficie": c.get("superficie", 20), "tarif_nuit": c.get("tarif_nuit", 0),
        "tarif_semaine": c.get("tarif_semaine", 0), "tarif_mois": c.get("tarif_mois", 0), "statut": c.get("statut", "libre"),
        "description": c.get("description", ""), "commodites": c.get("commodites") or [], "photos": c.get("photos") or [],
        "style": c.get("style", 0), "actif": c.get("actif", True), "credits": c.get("credits_photos") or [],
    }


def s_client(c: dict, viewer: dict) -> dict:
    """Fiche client : coordonnées et pièce d'identité masquées pour les rôles non autorisés."""
    vis = voit_identites(viewer)
    return {
        "id": c["id"], "code": c["code"], "nom_affiche": nom_client(c, viewer),
        "nom": c["nom"] if vis else None, "prenom": c.get("prenom") if vis else None,
        "sexe": c.get("sexe", ""), "date_naissance": c.get("date_naissance") if vis else None,
        "lieu_naissance": masque(c.get("lieu_naissance", ""), viewer), "nationalite": c.get("nationalite", ""),
        "profession": c.get("profession", ""), "type_piece": c.get("type_piece", ""),
        "numero_piece": masque(c.get("numero_piece", ""), viewer), "adresse": masque(c.get("adresse", ""), viewer),
        "ville": c.get("ville", ""), "pays": c.get("pays", ""), "telephone": masque(c.get("telephone", ""), viewer),
        "email": masque(c.get("email", ""), viewer), "immatriculation": masque(c.get("immatriculation", ""), viewer),
        "motif_sejour": c.get("motif_sejour", ""), "entreprise": masque(c.get("entreprise", ""), viewer),
        "notes": masque(c.get("notes", ""), viewer), "cree_le": iso(c.get("cree_le")), "anonymise": not vis,
        "fiche_complete": bool(c.get("nom") and c.get("type_piece") and c.get("numero_piece") and c.get("nationalite") and c.get("telephone")),
    }


# ------------------------------------------------------------------ sommes en lot
def paye_par_reservation(ids) -> dict:
    """Total encaissé (paiements réussis) par réservation : {reservation_id: total}."""
    ids = list(ids)
    return db.somme_par("paiements", "montant", "reservation_id", {"reservation_id": {"$in": ids}, "statut": "reussi"}) if ids else {}


def paye_reservation(rid: int) -> int:
    """Total encaissé (paiements réussis) pour une réservation."""
    return db.somme("paiements", "montant", {"reservation_id": rid, "statut": "reussi"})


def services_par_reservation(ids) -> dict:
    """Montant des prestations terminées (mini-bar, repassage…) par réservation : {reservation_id: total}."""
    ids = list(ids)
    return db.somme_par("services", "montant", "reservation_id", {"reservation_id": {"$in": ids}, "statut": "termine"}) if ids else {}


def s_entreprise(e: dict, viewer: dict, encours: int = 0, nb_impayees: int = 0) -> dict:
    """Compte entreprise : les coordonnées du responsable (personne) sont masquées pour les rôles anonymisés ; l'entreprise elle-même n'est pas une identité."""
    return {
        "id": e["id"], "code": e["code"], "nom": e["nom"], "ifu": e.get("ifu", ""), "rccm": e.get("rccm", ""), "adresse": e.get("adresse", ""),
        "telephone": e.get("telephone", ""), "email": e.get("email", ""), "contact_nom": masque(e.get("contact_nom", ""), viewer),
        "contact_telephone": masque(e.get("contact_telephone", ""), viewer), "plafond": e.get("plafond", 0), "delai_jours": e.get("delai_jours", 30),
        "remise_pct": e.get("remise_pct", 0), "notes": e.get("notes", ""), "actif": e.get("actif", True), "cree_le": iso(e.get("cree_le")),
        "encours": encours, "nb_impayees": nb_impayees, "is_test": e.get("is_test", False),
    }


def s_reservation(r: dict, viewer: dict, cache: Cache | None = None, paye: int | None = None, services: int | None = None) -> dict:
    """Réservation avec chambre, client (anonymisé si besoin), montants et agents d'arrivée / départ.
    `paye` et `services` peuvent être fournis (calculés en lot) ; sinon ils sont lus ici."""
    cache = cache or Cache()
    ch, cl = cache.get("chambres", r["chambre_id"]), cache.get("clients", r["client_id"])
    paye = paye_reservation(r["id"]) if paye is None else paye
    services = services_par_reservation([r["id"]]).get(r["id"], 0) if services is None else services
    total_du = r["montant_total"] + services
    arr, dep = date.fromisoformat(r["date_arrivee"]), date.fromisoformat(r["date_depart"])
    return {
        "id": r["id"], "code": r["code"], "chambre_id": r["chambre_id"], "chambre": f"{ch['numero']} · {ch['nom']}",
        "chambre_numero": ch["numero"], "chambre_type": ch.get("type", "chambre"), "client_id": r["client_id"],
        "client": nom_client(cl, viewer), "client_code": cl["code"], "type_sejour": r["type_sejour"],
        "date_arrivee": r["date_arrivee"], "date_depart": r["date_depart"], "nuits": (dep - arr).days,
        "nb_adultes": r["nb_adultes"], "nb_enfants": r.get("nb_enfants", 0), "statut": r["statut"], "source": r.get("source", ""),
        "montant_total": r["montant_total"], "acompte_demande": r.get("acompte_demande", 0),
        "montant_services": services, "total_du": total_du, "paye": paye, "solde": max(0, total_du - paye),
        "demandes": r.get("demandes", ""), "checkin_at": iso(r.get("checkin_at")), "checkout_at": iso(r.get("checkout_at")),
        "checkin_par": nom_personnel(cache.get("utilisateurs", r.get("checkin_par_id")), viewer),
        "checkout_par": nom_personnel(cache.get("utilisateurs", r.get("checkout_par_id")), viewer),
        "cree_le": iso(r.get("cree_le")),
        # Facturation différée à une entreprise (City Ledger)
        "entreprise_id": r.get("entreprise_id"), "entreprise": (cache.get("entreprises", r.get("entreprise_id")) or {}).get("nom"),
    }


def s_reservations(liste: list[dict], viewer: dict, cache: Cache | None = None) -> list[dict]:
    """Plusieurs réservations d'un coup (chambres, clients, personnel et sommes chargés en lot)."""
    cache = cache or Cache()
    cache.charger("chambres", [r["chambre_id"] for r in liste])
    cache.charger("clients", [r["client_id"] for r in liste])
    cache.charger("utilisateurs", [i for r in liste for i in (r.get("checkin_par_id"), r.get("checkout_par_id"))])
    cache.charger("entreprises", [r.get("entreprise_id") for r in liste])
    ids = [r["id"] for r in liste]
    paye, serv = paye_par_reservation(ids), services_par_reservation(ids)
    return [s_reservation(r, viewer, cache, paye.get(r["id"], 0), serv.get(r["id"], 0)) for r in liste]


def s_paiement(p: dict, viewer: dict, cache: Cache | None = None) -> dict:
    """Paiement avec le nom (ou l'alias) de l'agent qui a encaissé."""
    cache = cache or Cache()
    return {
        "id": p["id"], "facture_id": p.get("facture_id"), "reservation_id": p.get("reservation_id"), "montant": p["montant"],
        "mode": p["mode"], "reference": p.get("reference", ""), "statut": p.get("statut", "reussi"), "source": p.get("source", "caisse"),
        "encaisse_par": nom_personnel(cache.get("utilisateurs", p.get("encaisse_par_id")), viewer), "cree_le": iso(p.get("cree_le")),
        "hors_ligne": bool(p.get("hors_ligne")),
    }


def s_paiements(liste: list[dict], viewer: dict, cache: Cache | None = None) -> list[dict]:
    """Plusieurs paiements d'un coup."""
    cache = cache or Cache()
    cache.charger("utilisateurs", [p.get("encaisse_par_id") for p in liste])
    return [s_paiement(p, viewer, cache) for p in liste]


def paye_par_facture(ids) -> dict:
    """Total encaissé par facture : {facture_id: total}."""
    ids = list(ids)
    return db.somme_par("paiements", "montant", "facture_id", {"facture_id": {"$in": ids}, "statut": "reussi"}) if ids else {}


def s_facture(f: dict, viewer: dict, detail: bool = False, cache: Cache | None = None, paye: int | None = None) -> dict:
    """Facture / proforma avec totaux, montant payé et solde."""
    cache = cache or Cache()
    cl = cache.get("clients", f["client_id"])
    tot = total_facture(f.get("lignes") or [], f.get("remise", 0), f.get("tva_taux", 18), f.get("taxes"), f.get("nuits", 0), f.get("personnes", 0))
    paye = db.somme("paiements", "montant", {"facture_id": f["id"], "statut": "reussi"}) if paye is None else paye
    res = {
        "id": f["id"], "numero": f["numero"], "type": f["type"], "statut": f["statut"], "reservation_id": f.get("reservation_id"),
        "client_id": f["client_id"], "client": nom_client(cl, viewer), "client_code": cl["code"],
        "entreprise_id": f.get("entreprise_id"), "entreprise": (cache.get("entreprises", f.get("entreprise_id")) or {}).get("nom"),
        "date_emission": f["date_emission"], "total_ttc": tot["total_ttc"], "total_ht": tot["total_ht"],
        "tva": tot["tva"], "tva_taux": tot["tva_taux"], "taxes": tot["taxes"], "total_taxes": tot["total_taxes"], "remise": f.get("remise", 0), "paye": paye,
        "solde": max(0, tot["total_ttc"] - paye) if f["statut"] != "annulee" else 0,
    }
    if detail:
        res["lignes"] = f.get("lignes") or []
        res["sous_total"] = tot["sous_total"]
        res["notes"] = f.get("notes", "")
        res["emis_par"] = nom_personnel(cache.get("utilisateurs", f.get("emis_par_id")), viewer)
        res["client_detail"] = {
            "adresse": masque(cl.get("adresse", ""), viewer), "telephone": masque(cl.get("telephone", ""), viewer),
            "email": masque(cl.get("email", ""), viewer), "entreprise": masque(cl.get("entreprise", ""), viewer),
        }
        res["paiements"] = s_paiements(db.liste("paiements", {"facture_id": f["id"]}, [("cree_le", db.ASC)]), viewer, cache)
    return res


def s_factures(liste: list[dict], viewer: dict, cache: Cache | None = None) -> list[dict]:
    """Plusieurs factures d'un coup (clients et montants payés chargés en lot)."""
    cache = cache or Cache()
    cache.charger("clients", [f["client_id"] for f in liste])
    cache.charger("entreprises", [f.get("entreprise_id") for f in liste])
    paye = paye_par_facture([f["id"] for f in liste])
    return [s_facture(f, viewer, False, cache, paye.get(f["id"], 0)) for f in liste]


def s_service(s: dict, viewer: dict, cache: Cache | None = None) -> dict:
    """Fiche de service : chaque prestation porte le nom (ou l'alias) du personnel affecté."""
    cache = cache or Cache()
    ch = cache.get("chambres", s["chambre_id"])
    return {
        "id": s["id"], "chambre_id": s["chambre_id"], "chambre": f"{ch['numero']} · {ch['nom']}",
        "reservation_id": s.get("reservation_id"), "type": s["type"], "statut": s["statut"], "assigne_id": s.get("assigne_id"),
        "agent": nom_personnel(cache.get("utilisateurs", s.get("assigne_id")), viewer),
        "lignes": s.get("lignes") or [], "montant": s.get("montant", 0), "notes": s.get("notes", ""),
        "date_prevue": s["date_prevue"], "debut_at": iso(s.get("debut_at")), "fin_at": iso(s.get("fin_at")),
        "facture_id": s.get("facture_id"), "cree_le": iso(s.get("cree_le")),
    }


def s_services(liste: list[dict], viewer: dict, cache: Cache | None = None) -> list[dict]:
    """Plusieurs prestations d'un coup (chambres et agents chargés en lot)."""
    cache = cache or Cache()
    cache.charger("chambres", [s["chambre_id"] for s in liste])
    cache.charger("utilisateurs", [s.get("assigne_id") for s in liste])
    return [s_service(s, viewer, cache) for s in liste]


def s_personnel(u: dict, viewer: dict) -> dict:
    """Fiche du personnel (nom réel ou alias selon le rôle de celui qui regarde)."""
    visible = voit_identites(viewer) or viewer["id"] == u["id"]
    return {
        "id": u["id"], "nom_affiche": nom_personnel(u, viewer), "nom": u["nom"] if visible else None,
        "prenom": u.get("prenom") if visible else None, "email": u["email"] if visible else None,
        "telephone": u.get("telephone") if visible else None, "role": u["role"], "role_libelle": ROLES.get(u["role"], u["role"]),
        "poste": u.get("poste", ""), "actif": u.get("actif", True), "date_embauche": u.get("date_embauche") if visible else None,
        "is_test": u.get("is_test", False), "anonymise": not visible,
    }


def nom_conversation(c: dict, viewer: dict, cache: Cache | None = None) -> str:
    """Titre d'une conversation : client (ou alias), visiteur du site, ou canal d'équipe."""
    if c["type"] == "equipe":
        return c.get("titre", "")
    if c.get("client_id"):
        cache = cache or Cache()
        return nom_client(cache.get("clients", c["client_id"]), viewer)
    return c.get("titre", "") if voit_identites(viewer) else f"Visiteur {c['id']:04d}"


def _masquer_noms(texte: str, client: dict | None, viewer: dict) -> str:
    """Pour un rôle anonymisé, le nom et le prénom du client cités dans un message sont remplacés par des points."""
    if not texte or client is None or voit_identites(viewer):
        return texte
    for mot in {client.get("nom"), client.get("prenom")}:
        if mot and len(mot.strip()) >= 3:
            texte = re.sub(re.escape(mot.strip()), "••••", texte, flags=re.IGNORECASE)
    return texte


def s_message(m: dict, viewer: dict, conv: dict | None = None, cache: Cache | None = None) -> dict:
    """Message : nom de l'agent expéditeur anonymisé si besoin ; statut d'envoi (envoyé / distribué / lu)."""
    cache = cache or Cache()
    statut = "echec" if m.get("echec_at") else "lu" if m.get("lu_at") else "distribue" if m.get("distribue_at") else "envoye"
    auteur = None
    if m.get("auteur_id"):
        auteur = nom_personnel(cache.get("utilisateurs", m["auteur_id"]), viewer)
    elif m["direction"] == "entrant" and conv is not None:
        auteur = nom_conversation(conv, viewer, cache)
    client = cache.get("clients", conv["client_id"]) if conv is not None and conv.get("client_id") else None
    return {
        "id": m["id"], "conversation_id": m["conversation_id"], "direction": m["direction"], "auteur": auteur,
        "corps": _masquer_noms(m.get("corps", ""), client, viewer), "media_url": m.get("media_url", ""),
        "media_type": m.get("media_type", ""), "media_nom": m.get("media_nom", ""), "reponse_a_id": m.get("reponse_a_id"),
        "modele": m.get("modele", ""), "transfere": m.get("transfere", False), "envoye_at": iso(m.get("envoye_at")),
        "statut": statut, "erreur": m.get("erreur"), "mon_message": bool(m.get("auteur_id") and m["auteur_id"] == viewer["id"]),
    }
