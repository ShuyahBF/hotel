"""Réservations, arrivées (check-in), départs (check-out) et plan des chambres (collection MongoDB `reservations`)."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import automations, db, modes, reglages, tarifs
from ..anonymisation import nom_client
from ..db import Cache
from ..security import exiger, voit_identites
from ..serial import iso, s_factures, s_paiements, s_reservation, s_reservations, s_services
from .auth import audit
from .. import tv
from . import enquetes
from .factures import facturer_sejour_entreprise
from .services import creer_service

router = APIRouter(prefix="/api", tags=["reservations"])


class AcompteIn(BaseModel):
    montant: int = Field(gt=0)
    mode: str
    reference: str = ""


class ReservationIn(BaseModel):
    client_id: int
    chambre_id: int
    type_sejour: str = "nuit"
    date_arrivee: date
    date_depart: date | None = None
    nombre: int | None = Field(None, ge=1, le=60)  # nombre de nuits / semaines / mois (si pas de date de départ)
    nb_adultes: int = Field(1, ge=1, le=20)
    nb_enfants: int = Field(0, ge=0, le=20)
    source: str = "reception"
    demandes: str = ""
    statut: str = "confirmee"  # confirmee | en_attente
    acompte: AcompteIn | None = None
    entreprise_id: int | None = None  # séjour facturé à une entreprise (facturation différée)


class MotifIn(BaseModel):
    motif: str = ""


MODES = ("especes", "orange_money", "moov_money", "wave", "mobile_money", "carte", "virement", "cheque")


def nouveau_code() -> str:
    """Code de réservation R-2026-00001."""
    return tarifs.prochain_numero("reservations", "code", "R", 5)


def _dates(corps_arrivee: date, corps_depart: date | None, type_sejour: str, nombre: int | None) -> date:
    """Détermine la date de départ (donnée ou calculée à partir du nombre de nuits / semaines / mois)."""
    if corps_depart:
        return corps_depart
    if not nombre:
        raise HTTPException(400, "Indiquez la date de départ ou la durée du séjour.")
    return tarifs.depart_pour(type_sejour, corps_arrivee, nombre)


def _pret(ch: dict, arrivee: date, depart: date, type_sejour: str, adultes: int, enfants: int, exclure: int | None = None) -> int:
    """Contrôles communs (dates, capacité, disponibilité) ; retourne le montant du séjour."""
    err = tarifs.verifier_dates(arrivee, depart, type_sejour)
    if err:
        raise HTTPException(400, err)
    if not ch.get("actif", True) or ch["statut"] == "hors_service":
        raise HTTPException(409, "Cette chambre n'est pas réservable (hors service).")
    if adultes + enfants > ch["capacite"]:
        raise HTTPException(400, f"Capacité dépassée : {ch['capacite']} personne(s) au plus dans cette chambre.")
    # Lot 14 : séjour minimum de la période d'arrivée (tarifs saisonniers)
    from .. import saisons
    mini, regle = saisons.sejour_minimum(ch, arrivee)
    if mini and (depart - arrivee).days < mini:
        raise HTTPException(409, f"Séjour minimum de {mini} nuits pour une arrivée le {arrivee:%d/%m/%Y} (période « {regle['nom']} »).")
    tarifs.expirer_options()
    autre = tarifs.conflit(ch["id"], arrivee, depart, exclure)
    if autre:
        a, d = date.fromisoformat(autre["date_arrivee"]), date.fromisoformat(autre["date_depart"])
        raise HTTPException(409, f"La chambre est déjà réservée du {a:%d/%m/%Y} au {d:%d/%m/%Y}.")
    return tarifs.prix_sejour(ch, type_sejour, arrivee, depart)


def enregistrer_paiement(montant: int, mode: str, ref: str, user: dict | None, source: str = "caisse",
                         reservation_id: int | None = None, facture_id: int | None = None, test: bool = False) -> dict:
    """Crée ET enregistre un paiement réussi ; retourne le document (avec `id`)."""
    return db.inserer("paiements", {
        "montant": montant, "mode": mode, "reference": ref, "statut": "reussi", "source": source,
        "reservation_id": reservation_id, "facture_id": facture_id, "encaisse_par_id": user["id"] if user else None,
        "cree_le": db.maintenant(), "is_test": test})


def _acompte(total: int) -> int:
    """Acompte demandé : pourcentage réglé dans les Paramètres, arrondi à la centaine supérieure."""
    pct = int(reglages.lire("acompte_pourcentage") or 30)
    return -(-total * pct // 100 // 100) * 100


@router.get("/reservations")
def liste(statut: str | None = None, q: str | None = None, du: date | None = None, au: date | None = None,
          type_sejour: str | None = None, source: str | None = None, chambre_id: int | None = None,
          client_id: int | None = None, limite: int = 500, u: dict = Depends(exiger("reservations"))):
    """Liste filtrée des réservations (la recherche par nom n'existe que pour les rôles qui voient les identités)."""
    tarifs.expirer_options()
    f: dict = {}
    if statut:
        f["statut"] = {"$in": statut.split(",")}
    if du:
        f["date_depart"] = {"$gte": du.isoformat()}
    if au:
        f["date_arrivee"] = {"$lte": au.isoformat()}
    if type_sejour:
        f["type_sejour"] = type_sejour
    if source:
        f["source"] = source
    if chambre_id:
        f["chambre_id"] = chambre_id
    if client_id:
        f["client_id"] = client_id
    if q:
        # Code de réservation, code client ; et nom / prénom seulement pour les rôles qui voient les identités
        rx = db.regex(q.strip())
        crit_client = [{"code": rx}]
        if voit_identites(u):
            crit_client += [{"nom": rx}, {"prenom": rx}]
        ids = [c["id"] for c in db.liste("clients", {"$or": crit_client})]
        f["$or"] = [{"code": rx}, {"client_id": {"$in": ids}}]
    resas = db.liste("reservations", f, [("date_arrivee", db.DESC), ("_id", db.DESC)], limite=min(limite, 2000))
    return s_reservations(resas, u)


@router.get("/reservations/plan")
def plan(debut: date | None = None, jours: int = 14, u: dict = Depends(exiger("reservations"))):
    """Plan des chambres : pour chaque chambre, ses séjours sur la fenêtre de dates (vue calendrier)."""
    jours = max(7, min(jours, 62))
    debut = debut or date.today() - timedelta(days=2)
    fin = debut + timedelta(days=jours)
    tarifs.expirer_options()
    resas = db.liste("reservations", {"statut": {"$in": ["en_attente", "confirmee", "arrivee", "depart"]},
                                      "date_arrivee": {"$lt": fin.isoformat()}, "date_depart": {"$gt": debut.isoformat()}})
    cache = Cache()
    cache.charger("clients", [r["client_id"] for r in resas])
    par_chambre: dict[int, list] = {}
    for r in resas:
        par_chambre.setdefault(r["chambre_id"], []).append(
            {"id": r["id"], "code": r["code"], "client": nom_client(cache.get("clients", r["client_id"]), u),
             "arrivee": r["date_arrivee"], "depart": r["date_depart"], "statut": r["statut"], "type_sejour": r["type_sejour"],
             "personnes": r["nb_adultes"] + r.get("nb_enfants", 0), "solde_du": r["montant_total"]})
    chambres = db.liste("chambres", {"actif": True}, [("numero", db.ASC)])
    return {"debut": iso(debut), "fin": iso(fin), "jours": jours,
            "chambres": [{"id": c["id"], "numero": c["numero"], "nom": c["nom"], "type": c.get("type", "chambre"),
                          "statut": c["statut"], "categorie": c.get("categorie", ""), "etage": c.get("etage", 0), "meuble": c.get("meuble", True),
                          "capacite": c.get("capacite", 2), "sejours": par_chambre.get(c["id"], [])} for c in chambres]}


@router.get("/arrivees-departs")
def arrivees_departs(jour: date | None = None, u: dict = Depends(exiger("reservations"))):
    """Tableau du jour : arrivées attendues, départs attendus, clients en séjour, retards."""
    jour = jour or date.today()
    j = jour.isoformat()
    tarifs.expirer_options()

    def liste_resas(filtre: dict) -> list[dict]:
        """Réservations qui répondent au filtre, triées par code, avec client / chambre chargés en lot."""
        return s_reservations(db.liste("reservations", filtre, [("code", db.ASC)]), u)

    return {
        "jour": j,
        "arrivees": liste_resas({"date_arrivee": j, "statut": {"$in": ["confirmee", "en_attente", "arrivee"]}}),
        "departs": liste_resas({"date_depart": j, "statut": {"$in": ["arrivee", "depart"]}}),
        "en_sejour": liste_resas({"statut": "arrivee"}),
        "arrivees_en_retard": liste_resas({"date_arrivee": {"$lt": j}, "date_depart": {"$gt": j},
                                           "statut": {"$in": ["confirmee", "en_attente"]}}),
        "departs_en_retard": liste_resas({"date_depart": {"$lt": j}, "statut": "arrivee"}),
    }


@router.get("/reservations/{rid}")
def detail(rid: int, u: dict = Depends(exiger("reservations"))):
    """Détail : réservation + prestations + factures + paiements."""
    r = db.get("reservations", rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    cache = Cache()
    d = s_reservation(r, u, cache)
    d["services"] = s_services(db.liste("services", {"reservation_id": rid}, [("_id", db.ASC)]), u, cache)
    d["factures"] = s_factures(db.liste("factures", {"reservation_id": rid}, [("_id", db.ASC)]), u, cache)
    d["paiements"] = s_paiements(db.liste("paiements", {"reservation_id": rid}, [("cree_le", db.ASC)]), u, cache)
    return d


@router.post("/reservations")
def creer(corps: ReservationIn, u: dict = Depends(exiger("reservations", True))):
    """Crée une réservation : contrôle capacité et disponibilité, calcule le tarif, enregistre l'acompte éventuel."""
    ch, cl = db.get("chambres", corps.chambre_id), db.get("clients", corps.client_id)
    if not ch or not cl:
        raise HTTPException(404, "Chambre ou client introuvable.")
    if corps.statut not in ("confirmee", "en_attente"):
        raise HTTPException(400, "Statut initial : confirmée ou en attente.")
    if corps.acompte and corps.acompte.mode not in MODES:
        raise HTTPException(400, "Mode de paiement inconnu.")
    _verifier_entreprise(corps.entreprise_id)
    depart = _dates(corps.date_arrivee, corps.date_depart, corps.type_sejour, corps.nombre)
    total = _pret(ch, corps.date_arrivee, depart, corps.type_sejour, corps.nb_adultes, corps.nb_enfants)
    r = db.inserer("reservations", {"entreprise_id": corps.entreprise_id, "accompagnants": [],
        "code": nouveau_code(), "chambre_id": ch["id"], "client_id": cl["id"], "type_sejour": corps.type_sejour,
        "date_arrivee": corps.date_arrivee.isoformat(), "date_depart": depart.isoformat(), "nb_adultes": corps.nb_adultes,
        "nb_enfants": corps.nb_enfants, "statut": corps.statut, "source": corps.source, "demandes": corps.demandes,
        "montant_total": total, "acompte_demande": _acompte(total), "checkin_at": None, "checkout_at": None,
        "checkin_par_id": None, "checkout_par_id": None, "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    if corps.acompte:
        enregistrer_paiement(corps.acompte.montant, corps.acompte.mode, corps.acompte.reference, u, "caisse", r["id"])
    audit(u["id"], "reservation_creee", r["code"])
    automations.declencher("reservation_creee", **_ctx(r, cl, ch))
    return s_reservation(r, u)


def _ctx(r: dict, cl: dict | None = None, ch: dict | None = None) -> dict:
    """Variables des notifications : code du séjour, code client (jamais le nom), chambre, dates, montant."""
    cl = cl or db.get("clients", r["client_id"])
    ch = ch or db.get("chambres", r["chambre_id"])
    return {"code": r["code"], "client": f"Client {cl['code']}", "chambre": ch["numero"], "arrivee": r["date_arrivee"], "depart": r["date_depart"],
            "montant": r["montant_total"]}


def _verifier_entreprise(eid: int | None) -> None:
    """Une entreprise choisie doit exister et être active."""
    if eid:
        modes.exiger_fonction("entreprises")  # comptes sociétés : mode Business
        e = db.get("entreprises", eid)
        if not e or not e.get("actif", True):
            raise HTTPException(400, "Entreprise introuvable ou inactive.")


def _charger(rid: int) -> dict:
    """Réservation par identifiant (404 si introuvable)."""
    r = db.get("reservations", rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    return r


@router.put("/reservations/{rid}")
def modifier(rid: int, corps: ReservationIn, u: dict = Depends(exiger("reservations", True))):
    """Modifie dates, chambre, personnes ou demandes (séjour déjà commencé : seulement le départ et les personnes)."""
    r = _charger(rid)
    if r["statut"] in ("depart", "annulee", "no_show"):
        raise HTTPException(409, "Cette réservation est terminée ou annulée : elle ne peut plus être modifiée.")
    ch = db.get("chambres", corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    if r["statut"] == "arrivee" and (corps.chambre_id != r["chambre_id"] or corps.date_arrivee.isoformat() != r["date_arrivee"]):
        raise HTTPException(409, "Séjour en cours : seule la date de départ peut être prolongée ou réduite.")
    depart = _dates(corps.date_arrivee, corps.date_depart, corps.type_sejour, corps.nombre)
    total = _pret(ch, corps.date_arrivee, depart, corps.type_sejour, corps.nb_adultes, corps.nb_enfants, rid)
    champs = {"montant_total": total, "chambre_id": ch["id"], "type_sejour": corps.type_sejour,
              "date_arrivee": corps.date_arrivee.isoformat(), "date_depart": depart.isoformat(),
              "nb_adultes": corps.nb_adultes, "nb_enfants": corps.nb_enfants, "demandes": corps.demandes}
    if corps.entreprise_id != r.get("entreprise_id"):
        _verifier_entreprise(corps.entreprise_id)
        champs["entreprise_id"] = corps.entreprise_id
    db.maj("reservations", rid, champs)
    r.update(champs)
    audit(u["id"], "reservation_modifiee", r["code"])
    return s_reservation(r, u)


@router.post("/reservations/{rid}/confirmer")
def confirmer(rid: int, u: dict = Depends(exiger("reservations", True))):
    """Confirme une réservation en attente."""
    r = _charger(rid)
    if r["statut"] != "en_attente":
        raise HTTPException(409, "Seule une réservation en attente peut être confirmée.")
    db.maj("reservations", rid, {"statut": "confirmee"})
    r["statut"] = "confirmee"
    return s_reservation(r, u)


@router.post("/reservations/{rid}/annuler")
def annuler(rid: int, corps: MotifIn, u: dict = Depends(exiger("reservations", True))):
    """Annule une réservation (le motif est tracé dans le journal)."""
    r = _charger(rid)
    if r["statut"] not in ("en_attente", "confirmee"):
        raise HTTPException(409, "Seule une réservation en attente ou confirmée peut être annulée.")
    db.maj("reservations", rid, {"statut": "annulee"})
    r["statut"] = "annulee"
    audit(u["id"], "reservation_annulee", f"{r['code']} — {corps.motif}")
    automations.declencher("reservation_annulee", **_ctx(r))
    return s_reservation(r, u)


@router.post("/reservations/{rid}/no-show")
def no_show(rid: int, u: dict = Depends(exiger("reservations", True))):
    """Marque un client qui ne s'est pas présenté (la chambre est libérée)."""
    r = _charger(rid)
    if r["statut"] not in ("en_attente", "confirmee") or r["date_arrivee"] > date.today().isoformat():
        raise HTTPException(409, "Marquage possible seulement pour une réservation dont la date d'arrivée est passée.")
    db.maj("reservations", rid, {"statut": "no_show"})
    r["statut"] = "no_show"
    return s_reservation(r, u)


@router.post("/reservations/{rid}/arrivee")
def arrivee(rid: int, u: dict = Depends(exiger("reservations", True))):
    """Enregistre l'ARRIVÉE du client (check-in) : fiche de renseignements complète exigée, chambre prête."""
    r = _charger(rid)
    if r["statut"] not in ("confirmee", "en_attente"):
        raise HTTPException(409, "Arrivée impossible : la réservation n'est ni confirmée ni en attente.")
    if r["date_arrivee"] > date.today().isoformat():
        a = date.fromisoformat(r["date_arrivee"])
        raise HTTPException(409, f"Arrivée prévue le {a:%d/%m/%Y} : pas d'arrivée anticipée enregistrée avant cette date.")
    c = db.get("clients", r["client_id"])
    if not (c.get("nom") and c.get("type_piece") and c.get("numero_piece") and c.get("nationalite") and c.get("telephone")):
        raise HTTPException(409, "La fiche de renseignements du client est incomplète (nom, pièce d'identité, nationalité, téléphone).")
    ch = db.get("chambres", r["chambre_id"])
    if ch["statut"] in ("occupee", "maintenance", "hors_service") or db.existe(
            "reservations", {"chambre_id": ch["id"], "statut": "arrivee"}):
        raise HTTPException(409, "La chambre n'est pas disponible (occupée, en maintenance ou hors service).")
    if ch["statut"] == "nettoyage":
        raise HTTPException(409, "La chambre est en cours de nettoyage : attendez la fin du ménage.")
    champs = {"statut": "arrivee", "checkin_at": db.maintenant(), "checkin_par_id": u["id"]}
    db.maj("reservations", rid, champs)
    db.maj("chambres", ch["id"], {"statut": "occupee"})
    r.update(champs)
    audit(u["id"], "arrivee", r["code"])
    automations.declencher("arrivee", **_ctx(r, c, ch))
    res = s_reservation(r, u)
    res["tv"] = tv.preparer_acces(r, c, ch)  # code d'accès au compte sur le téléviseur (envoyé par WhatsApp)
    return res


@router.post("/reservations/{rid}/depart")
def depart(rid: int, forcer: bool = False, u: dict = Depends(exiger("reservations", True))):
    """Enregistre le DÉPART (check-out) : solde exigé (sauf direction avec `forcer`), chambre en nettoyage,
    création automatique des fiches de ménage et d'inventaire du mini-bar affectées au personnel d'étage."""
    r = _charger(rid)
    if r["statut"] != "arrivee":
        raise HTTPException(409, "Le client n'est pas en séjour.")
    # Le solde tient compte des prestations facturables non encore réglées
    d = s_reservation(r, u)
    # Séjour facturé à une entreprise : le solde est reporté sur son compte (facture émise au départ), pas exigé du client
    if d["solde"] > 0 and not r.get("entreprise_id") and not (forcer and u["role"] in ("super_admin", "admin", "gerant")):
        raise HTTPException(409, f"Solde à régler avant le départ : {d['solde']:,} FCFA.".replace(",", " "))
    champs = {"statut": "depart", "checkout_at": db.maintenant(), "checkout_par_id": u["id"]}
    db.maj("reservations", rid, champs)
    r.update(champs)
    ch = db.get("chambres", r["chambre_id"])
    db.maj("chambres", ch["id"], {"statut": "nettoyage"})
    creees = [creer_service(ch, "menage", date.today(), r["id"], notes="Remise en état après départ")]
    if "minibar" in (ch.get("commodites") or []):
        creees.append(creer_service(ch, "minibar", date.today(), r["id"], notes="Inventaire du mini-bar après départ"))
    audit(u["id"], "depart", r["code"])
    if r.get("entreprise_id"):
        f = facturer_sejour_entreprise(r, u)
        audit(u["id"], "facture_entreprise", f["numero"])
    res = s_reservation(r, u)
    automations.declencher("depart", **{**_ctx(r), "solde": res["solde"]})
    enquetes.creer_et_envoyer(r, "fin")  # lien d'enquête de satisfaction envoyé au client (WhatsApp si actif)
    res["services_crees"] = s_services(creees, u)
    return res


class AccompagnantIn(BaseModel):
    nom: str = Field(min_length=1, max_length=120)
    prenom: str = Field("", max_length=120)
    date_naissance: date | None = None
    nationalite: str = Field("", max_length=80)
    type_piece: str = Field("", max_length=40)
    numero_piece: str = Field("", max_length=60)
    lien: str = Field("", max_length=60)  # lien avec le client (conjoint, enfant, collègue…)


class AccompagnantsIn(BaseModel):
    accompagnants: list[AccompagnantIn] = Field(default_factory=list, max_length=10)


@router.put("/reservations/{rid}/accompagnants")
def definir_accompagnants(rid: int, corps: AccompagnantsIn, u: dict = Depends(exiger("reservations", True))):
    """Enregistre la liste des personnes qui accompagnent le client (10 au plus) : elles figurent sur la fiche d'enregistrement."""
    r = _charger(rid)
    if r["statut"] in ("annulee", "no_show"):
        raise HTTPException(409, "Réservation annulée : modification impossible.")
    liste_ = [{**a.model_dump(), "date_naissance": a.date_naissance.isoformat() if a.date_naissance else None} for a in corps.accompagnants]
    db.maj("reservations", rid, {"accompagnants": liste_})
    audit(u["id"], "accompagnants", f"{r['code']} : {len(liste_)}")
    return {"accompagnants": liste_}


@router.get("/reservations/{rid}/fiche-enregistrement")
def fiche_enregistrement(rid: int, u: dict = Depends(exiger("reservations"))):
    """FICHE D'ENREGISTREMENT (GRC — Guest Registration Card) imprimable : établissement, identité complète du client, séjour,
    accompagnants, agent d'accueil. Elle contient des données personnelles : réservée aux rôles autorisés à voir les identités."""
    if not voit_identites(u):
        raise HTTPException(403, "La fiche d'enregistrement contient des données personnelles : accès réservé à la direction.")
    r = _charger(rid)
    c, ch = db.get("clients", r["client_id"]), db.get("chambres", r["chambre_id"])
    agent = db.get("utilisateurs", r["checkin_par_id"]) if r.get("checkin_par_id") else None
    ent = db.get("entreprises", r["entreprise_id"]) if r.get("entreprise_id") else None
    champs_client = ("code", "nom", "prenom", "sexe", "date_naissance", "lieu_naissance", "nationalite", "profession", "type_piece", "numero_piece",
                     "adresse", "ville", "pays", "telephone", "email", "immatriculation", "motif_sejour", "entreprise")
    return {
        "hotel": {k: reglages.lire(k) for k in ("hotel_nom", "hotel_adresse", "hotel_telephone", "hotel_email", "hotel_ifu", "hotel_rccm")},
        "format_impression": reglages.lire("impression_format"),
        "reservation": {"code": r["code"], "statut": r["statut"], "type_sejour": r["type_sejour"], "date_arrivee": r["date_arrivee"],
                        "date_depart": r["date_depart"], "nuits": (date.fromisoformat(r["date_depart"]) - date.fromisoformat(r["date_arrivee"])).days,
                        "nb_adultes": r["nb_adultes"], "nb_enfants": r["nb_enfants"], "demandes": r.get("demandes", ""),
                        "checkin_at": iso(r.get("checkin_at")), "checkout_at": iso(r.get("checkout_at"))},
        "chambre": {"numero": ch["numero"], "nom": ch["nom"], "type": ch["type"], "categorie": ch.get("categorie")},
        "client": {k: c.get(k) for k in champs_client},
        "entreprise": {"code": ent["code"], "nom": ent["nom"]} if ent else None,
        "accompagnants": r.get("accompagnants") or [],
        "agent_accueil": f"{agent['prenom']} {agent['nom']}".strip() if agent else None,
        "imprime_le": iso(db.maintenant()),
    }
