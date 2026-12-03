"""Factures et proforma : création depuis une réservation, émission, annulation, facturation des prestations (MongoDB)."""
import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import automations, comptes, db, reglages, tarifs
from ..db import Cache
from ..security import DIRECTION, exiger, voit_identites
from ..serial import s_facture, s_factures
from .auth import audit
from .services import TYPES as TYPES_SERVICE

router = APIRouter(prefix="/api", tags=["factures"])


class LigneIn(BaseModel):
    libelle: str = Field(min_length=1, max_length=200)
    quantite: int = Field(1, ge=1, le=10000)
    pu: int = Field(ge=0)  # prix unitaire TTC
    service_id: int | None = None


class FactureIn(BaseModel):
    reservation_id: int | None = None
    client_id: int | None = None
    type: str = "proforma"  # proforma | facture
    lignes: list[LigneIn] = []
    remise: int = Field(0, ge=0)
    notes: str = ""
    inclure_services: bool = True
    entreprise_id: int | None = None  # facture à une entreprise (compte City Ledger)


def ligne_service(s: dict, chambre: dict | None = None) -> dict:
    """Ligne de facture d'une prestation (mini-bar : détail des articles consommés)."""
    chambre = chambre or db.get("chambres", s["chambre_id"])
    jour = date.fromisoformat(s["date_prevue"])
    lib = f"{TYPES_SERVICE.get(s['type'], s['type'])} — chambre {chambre['numero']} ({jour:%d/%m/%Y})"
    if s["type"] == "minibar":
        conso = [f"{max(0, l['qte_avant'] - l['qte_apres'])} × {l['article']}" for l in (s.get("lignes") or []) if l["qte_avant"] > l["qte_apres"]]
        lib += " : " + ", ".join(conso)
    return {"libelle": lib, "quantite": 1, "pu": s["montant"], "service_id": s["id"]}


def lignes_reservation(r: dict, inclure_services: bool) -> tuple[list[dict], list[dict]]:
    """Lignes d'une facture de séjour : hébergement et prestations terminées non encore facturées (les taxes sont COMPRISES dans les prix).
    Retourne (lignes, prestations concernées) ; `r` est le document de la réservation."""
    ch = db.get("chambres", r["chambre_id"])
    arrivee, depart = date.fromisoformat(r["date_arrivee"]), date.fromisoformat(r["date_depart"])
    k = tarifs.nb_periodes(r["type_sejour"], arrivee, depart)
    unite = {"nuit": "nuit(s)", "semaine": "semaine(s)", "mois": "mois"}[r["type_sejour"]]
    detail = f"Hébergement {ch['nom']} (n° {ch['numero']}) — {k} {unite}, du {arrivee:%d/%m/%Y} au {depart:%d/%m/%Y}"
    if r["montant_total"] % k == 0:
        lignes = [{"libelle": detail, "quantite": k, "pu": r["montant_total"] // k}]
    else:
        lignes = [{"libelle": detail, "quantite": 1, "pu": r["montant_total"]}]
    services: list[dict] = []
    if inclure_services:
        services = db.liste("services", {"reservation_id": r["id"], "statut": "termine", "montant": {"$gt": 0}, "facture_id": None},
                            [("_id", db.ASC)])
        for s in services:
            lignes.append(ligne_service(s, ch))
        # Lot 8 : locations de véhicules et navettes terminées rattachées au séjour (mode Business)
        for loc in db.liste("locations", {"reservation_id": r["id"], "statut": "terminee", "montant": {"$gt": 0}, "facture_id": None}):
            lignes.append({"libelle": f"Location de véhicule du {date.fromisoformat(loc['date_debut']):%d/%m/%Y} au {date.fromisoformat(loc['date_fin']):%d/%m/%Y}",
                           "quantite": 1, "pu": loc["montant"], "location_id": loc["id"]})
        for nv in db.liste("navettes", {"reservation_id": r["id"], "statut": "terminee", "tarif": {"$gt": 0}, "facture_id": None}):
            lignes.append({"libelle": f"Navette aéroport ({nv['jour'][8:]}/{nv['jour'][5:7]})", "quantite": 1, "pu": nv["tarif"], "navette_id": nv["id"]})
        # Lot 10 : commandes de restauration servies, imputées sur la chambre et non encore facturées
        for cmd in db.liste("commandes_resto", {"reservation_id": r["id"], "statut": "servie", "mode_paiement": "chambre", "facture_id": None}):
            detail = ", ".join(f"{l['quantite']} × {l['nom']}" for l in cmd["lignes"])
            lignes.append({"libelle": f"Restauration n° {cmd['numero']} ({cmd['jour'][8:]}/{cmd['jour'][5:7]}) : {detail}"[:200], "quantite": 1, "pu": cmd["montant"], "commande_id": cmd["id"]})
        # Lot 11 : linge du pressing remis au client de l'hôtel, imputé sur la chambre et non encore facturé
        for tk in db.liste("tickets_pressing", {"reservation_id": r["id"], "statut": "remis", "mode_paiement": "chambre", "facture_id": None}):
            lignes.append({"libelle": f"Blanchisserie / pressing ticket {tk['numero']} ({sum(l['quantite'] for l in tk['lignes'])} pièce(s))", "quantite": 1, "pu": tk["total"], "ticket_id": tk["id"]})
        # Lot 13 : appels téléphoniques de la chambre, regroupés par catégorie, non encore facturés
        appels: dict = {}
        for ap in db.liste("appels", {"reservation_id": r["id"], "montant": {"$gt": 0}, "facture_id": None}):
            g = appels.setdefault(ap["categorie"], {"n": 0, "min": 0, "montant": 0, "ids": []})
            g["n"] += 1; g["min"] += -(-ap["duree_s"] // 60); g["montant"] += ap["montant"]; g["ids"].append(ap["id"])
        for cat, g in appels.items():
            lignes.append({"libelle": f"Téléphone ({cat}) : {g['n']} appel(s), {g['min']} min", "quantite": 1, "pu": g["montant"], "appel_ids": g["ids"]})
    return lignes, services


def recalculer_statut(f: dict) -> None:
    """Statut d'une facture selon les paiements : émise, partiellement payée ou payée (proforma et annulée inchangés).
    Le nouveau statut est enregistré en base ET mis à jour dans le dictionnaire reçu."""
    if f["type"] == "proforma" or f["statut"] == "annulee":
        return
    tot = tarifs.total_facture(f.get("lignes") or [], f.get("remise", 0), f.get("tva_taux", 18))["total_ttc"]
    paye = db.somme("paiements", "montant", {"facture_id": f["id"], "statut": "reussi"})
    f["statut"] = "payee" if tot > 0 and paye >= tot else "partielle" if paye > 0 else "emise"
    db.maj("factures", f["id"], {"statut": f["statut"]})


def _facture(fid: int) -> dict:
    """Facture par identifiant (404 si absente)."""
    f = db.get("factures", fid)
    if not f:
        raise HTTPException(404, "Facture introuvable.")
    return f


@router.get("/factures")
def liste(type: str | None = None, statut: str | None = None, q: str | None = None, du: date | None = None,
          au: date | None = None, client_id: int | None = None, reservation_id: int | None = None, limite: int = 500,
          u: dict = Depends(exiger("factures"))):
    """Liste des factures et proforma avec filtres."""
    f: dict = {}
    if type:
        f["type"] = type
    if statut:
        f["statut"] = {"$in": statut.split(",")}
    if du or au:
        f["date_emission"] = {**({"$gte": du.isoformat()} if du else {}), **({"$lte": au.isoformat()} if au else {})}
    if client_id:
        f["client_id"] = client_id
    if reservation_id:
        f["reservation_id"] = reservation_id
    if q:
        t = q.strip()
        crit = [{"numero": db.regex(t)}]
        # Recherche par code client ; par nom seulement pour les rôles qui voient les identités
        cl_crit = [{"code": db.regex(t)}]
        if voit_identites(u):
            cl_crit += [{"nom": db.regex(t)}, {"prenom": db.regex(t)}]
        ids = [c["_id"] for c in db.col("clients").find({"$or": cl_crit}, {"_id": 1})]
        if ids:
            crit.append({"client_id": {"$in": ids}})
        f["$or"] = crit
    docs = db.liste("factures", f, [("date_emission", db.DESC), ("_id", db.DESC)], limite=min(limite, 2000))
    return s_factures(docs, u)


@router.get("/factures/{fid}")
def detail(fid: int, u: dict = Depends(exiger("factures"))):
    """Facture complète (lignes, paiements) prête pour l'impression."""
    f = _facture(fid)
    d = s_facture(f, u, detail=True)
    d["hotel"] = {k: reglages.lire(k) for k in ("hotel_nom", "hotel_adresse", "hotel_telephone", "hotel_email", "devise", "hotel_ifu", "hotel_rccm", "facture_pied")}
    d["format_impression"] = reglages.lire("impression_format")
    return d


@router.post("/factures")
def creer(corps: FactureIn, u: dict = Depends(exiger("factures", True))):
    """Crée un proforma ou une facture ; le plafond de crédit d'une entreprise ne peut être dépassé que par la direction."""
    return _creer(corps, u, forcer_plafond=u["role"] in DIRECTION)


def _creer(corps: FactureIn, u: dict, forcer_plafond: bool = False) -> dict:
    """Crée un proforma ou une facture, depuis une réservation (lignes générées) ou en saisie libre.
    L'entreprise facturée est celle de la réservation (sinon celle indiquée) ; pour une facture, le plafond de crédit est contrôlé."""
    if corps.type not in ("proforma", "facture"):
        raise HTTPException(400, "Type : proforma ou facture.")
    tva = int(reglages.lire("tva_taux") or 18)
    nuits = personnes = 0  # servent aux taxes par nuit et par personne
    services: list[dict] = []
    lignes = [l.model_dump() for l in corps.lignes]
    r = db.get("reservations", corps.reservation_id) if corps.reservation_id else None
    if corps.reservation_id and not r:
        raise HTTPException(404, "Réservation introuvable.")
    if r:
        if not lignes:
            lignes, services = lignes_reservation(r, corps.inclure_services)
        client_id = r["client_id"]
        nuits = tarifs.nb_nuits(date.fromisoformat(r["date_arrivee"]), date.fromisoformat(r["date_depart"]))
        personnes = r["nb_adultes"]
    else:
        client_id = corps.client_id
        if not client_id or not db.get("clients", client_id):
            raise HTTPException(400, "Choisissez un client ou une réservation.")
        if not lignes:
            raise HTTPException(400, "Ajoutez au moins une ligne.")
    entreprise_id = (r or {}).get("entreprise_id") or corps.entreprise_id
    ent = db.get("entreprises", entreprise_id) if entreprise_id else None
    if entreprise_id and not ent:
        raise HTTPException(404, "Entreprise introuvable.")
    if ent and corps.type == "facture":
        total = tarifs.total_facture(lignes, corps.remise, tva)["total_ttc"]
        comptes.verifier_plafond(ent, total, u, forcer_plafond)
    f = db.inserer("factures", {
        "entreprise_id": entreprise_id,
        "numero": tarifs.numero_facture(corps.type), "type": corps.type,
        "statut": "proforma" if corps.type == "proforma" else "emise", "reservation_id": r["id"] if r else None,
        "client_id": client_id, "date_emission": db.aujourdhui(), "lignes": lignes, "remise": corps.remise, "tva_taux": tva,
        # Instantané des taxes au moment de la facture : un changement de taux plus tard ne modifie pas les factures déjà établies
        "taxes": reglages.taxes_actives(), "nuits": nuits, "personnes": personnes,
        "notes": corps.notes, "emis_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    # Les prestations facturées sont rattachées à cette facture
    for s in services:
        db.maj("services", s["id"], {"facture_id": f["id"]})
    # Locations et navettes facturées : rattachées à la facture pour ne jamais être facturées deux fois
    for l in lignes:
        if l.get("location_id"):
            db.maj("locations", l["location_id"], {"facture_id": f["id"]})
        if l.get("navette_id"):
            db.maj("navettes", l["navette_id"], {"facture_id": f["id"]})
        for aid in l.get("appel_ids") or []:
            db.maj("appels", aid, {"facture_id": f["id"]})
        if l.get("ticket_id"):
            db.maj("tickets_pressing", l["ticket_id"], {"facture_id": f["id"]})
        if l.get("commande_id"):
            db.maj("commandes_resto", l["commande_id"], {"facture_id": f["id"]})
    if corps.type == "facture":
        _rattacher_acomptes(f)
        recalculer_statut(f)
    audit(u["id"], f"{corps.type}_cree", f["numero"])
    if corps.type == "facture":
        cl = db.get("clients", client_id)
        automations.declencher("facture_emise", numero=f["numero"], client=f"Client {cl['code']}", montant=tarifs.total_facture(lignes, corps.remise, tva)["total_ttc"])
    return s_facture(f, u, detail=True)


def _rattacher_acomptes(f: dict) -> None:
    """Les acomptes versés à la réservation (sans facture) sont rattachés à la facture émise."""
    if f.get("reservation_id"):
        db.maj_plusieurs("paiements", {"reservation_id": f["reservation_id"], "facture_id": None}, {"facture_id": f["id"]})


@router.put("/factures/{fid}")
def modifier(fid: int, corps: FactureIn, u: dict = Depends(exiger("factures", True))):
    """Modifie les lignes, la remise et les notes d'un proforma (ou d'une facture sans aucun paiement)."""
    f = _facture(fid)
    if f["statut"] == "annulee":
        raise HTTPException(409, "Facture annulée : modification impossible.")
    if f["type"] == "facture" and db.existe("paiements", {"facture_id": fid}):
        raise HTTPException(409, "Facture déjà encaissée (en tout ou partie) : modification impossible.")
    if not corps.lignes:
        raise HTTPException(400, "Ajoutez au moins une ligne.")
    champs = {"lignes": [l.model_dump() for l in corps.lignes], "remise": corps.remise, "notes": corps.notes}
    db.maj("factures", fid, champs)
    f.update(champs)
    return s_facture(f, u, detail=True)


@router.post("/factures/{fid}/emettre")
def emettre(fid: int, u: dict = Depends(exiger("factures", True))):
    """Transforme un proforma en facture (nouveau numéro FAC, acomptes rattachés)."""
    f = db.get("factures", fid)
    if not f or f["type"] != "proforma" or f["statut"] == "annulee":
        raise HTTPException(409, "Seul un proforma non annulé peut être transformé en facture.")
    ancien = f["numero"]
    champs = {"numero": tarifs.numero_facture("facture"), "type": "facture", "statut": "emise",
              "date_emission": db.aujourdhui(), "emis_par_id": u["id"]}
    db.maj("factures", fid, champs)
    f.update(champs)
    _rattacher_acomptes(f)
    recalculer_statut(f)
    audit(u["id"], "facture_emise", f"{ancien} → {f['numero']}")
    return s_facture(f, u, detail=True)


class MotifIn(BaseModel):
    motif: str = ""


@router.post("/factures/{fid}/annuler")
def annuler(fid: int, corps: MotifIn, u: dict = Depends(exiger("factures", True))):
    """Annule une facture ou un proforma sans paiement ; les prestations redeviennent facturables."""
    f = db.get("factures", fid)
    if not f or f["statut"] == "annulee":
        raise HTTPException(404, "Facture introuvable ou déjà annulée.")
    if db.existe("paiements", {"facture_id": fid, "statut": "reussi"}):
        raise HTTPException(409, "Des paiements sont enregistrés : remboursez-les d'abord.")
    db.maj("factures", fid, {"statut": "annulee"})
    f["statut"] = "annulee"
    db.maj_plusieurs("services", {"facture_id": fid}, {"facture_id": None})
    audit(u["id"], "facture_annulee", f"{f['numero']} — {corps.motif}")
    return s_facture(f, u, detail=True)


@router.post("/services/{sid}/facturer")
def facturer_service(sid: int, u: dict = Depends(exiger("factures", True))):
    """Ajoute la prestation à la facture ouverte du séjour (ou crée un proforma du séjour s'il n'y en a pas)."""
    s = db.get("services", sid)
    if not s or s["statut"] != "termine" or s.get("montant", 0) <= 0:
        raise HTTPException(409, "Seule une prestation terminée avec un montant peut être facturée.")
    if s.get("facture_id"):
        raise HTTPException(409, "Prestation déjà facturée.")
    if not s.get("reservation_id"):
        raise HTTPException(409, "Cette prestation n'est rattachée à aucun séjour.")
    ouverte = db.un("factures", {"reservation_id": s["reservation_id"], "statut": {"$in": ["proforma", "emise", "partielle"]}},
                    [("_id", db.DESC)])
    if ouverte:
        ouverte["lignes"] = [*(ouverte.get("lignes") or []), ligne_service(s)]
        db.maj("factures", ouverte["id"], {"lignes": ouverte["lignes"]})
        db.maj("services", s["id"], {"facture_id": ouverte["id"]})
        recalculer_statut(ouverte)
        return s_facture(ouverte, u, detail=True)
    return creer(FactureIn(reservation_id=s["reservation_id"], type="proforma"), u)


def facturer_sejour_entreprise(r: dict, u: dict) -> dict:
    """Facturation DIFFÉRÉE d'un séjour d'entreprise (au départ) : la facture du séjour est émise au nom de l'entreprise, sans exiger de solde.
    Une facture déjà existante est rattachée à l'entreprise ; un proforma est transformé en facture ; les prestations non facturées sont ajoutées."""
    existantes = db.liste("factures", {"reservation_id": r["id"], "statut": {"$ne": "annulee"}}, [("_id", db.ASC)])
    reelles = [f for f in existantes if f["type"] == "facture"]
    if not reelles:
        proformas = [f for f in existantes if f["type"] == "proforma"]
        if proformas:
            f = proformas[-1]
            champs = {"numero": tarifs.numero_facture("facture"), "type": "facture", "statut": "emise", "date_emission": db.aujourdhui(), "emis_par_id": u["id"]}
            db.maj("factures", f["id"], champs)
            f.update(champs)
            _rattacher_acomptes(f)
            recalculer_statut(f)
            reelles = [f]
        else:
            res = _creer(FactureIn(reservation_id=r["id"], type="facture"), u, forcer_plafond=True)
            return db.get("factures", res["id"])
    for f in reelles:
        db.maj("factures", f["id"], {"entreprise_id": r["entreprise_id"]})
        f["entreprise_id"] = r["entreprise_id"]
    # Prestations terminées pas encore facturées : ajoutées à la dernière facture
    cible = reelles[-1]
    for s in db.liste("services", {"reservation_id": r["id"], "statut": "termine", "montant": {"$gt": 0}, "facture_id": None}, [("_id", db.ASC)]):
        cible["lignes"] = [*(cible.get("lignes") or []), ligne_service(s)]
        db.maj("factures", cible["id"], {"lignes": cible["lignes"]})
        db.maj("services", s["id"], {"facture_id": cible["id"]})
    recalculer_statut(cible)
    return cible
