"""Rapports de gestion : journalier, occupation, revenus et taxes, encaissements, balance âgée, entreprises, prestations, registre de police.
Chaque rapport rend {titre, periode, resume, sections:[{titre, colonnes, lignes, totaux}]} ; `?format=csv` donne un fichier ouvrable dans Excel."""
import csv
import io
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from .. import comptes, db, modes, tarifs
from ..anonymisation import nom_client, nom_personnel
from ..security import DIRECTION, exiger, voit_identites
from ..serial import iso, s_factures
from .paiements import MODES_LIBELLES

router = APIRouter(prefix="/api", tags=["rapports"])

# Catalogue : clé → (titre, description, rôles autorisés, période utile : "jour" | "periode" | "aucune")
COMPTA = DIRECTION + ["comptable", "caissier"]
CATALOGUE = {
    "journalier": ("Rapport journalier", "Arrivées, départs, occupation et encaissements d'une journée.", DIRECTION + ["comptable", "caissier", "receptionniste", "gouvernante"], "jour"),
    "occupation": ("Occupation et performance", "Taux d'occupation, prix moyen (ADR) et revenu par chambre disponible (RevPAR).", DIRECTION + ["comptable", "receptionniste"], "periode"),
    "revenus": ("Revenus et taxes collectées", "Chiffre d'affaires facturé par jour avec le détail des taxes (hors taxes, TVA, taxe de séjour…).", COMPTA, "periode"),
    "encaissements": ("Encaissements", "Paiements reçus par mode, par jour et par agent.", COMPTA, "periode"),
    "balance_agee": ("Balance âgée des créances", "Factures impayées classées par ancienneté.", COMPTA, "aucune"),
    "entreprises": ("Comptes entreprises", "Facturation, règlements et encours de chaque entreprise sur la période.", COMPTA, "periode"),
    "prestations": ("Prestations de chambre", "Ménage, repassage, mini-bar : nombre, montant et personnel affecté.", DIRECTION + ["comptable", "gouvernante"], "periode"),
    "registre_police": ("Registre de police", "Clients hébergés sur la période, avec pièce d'identité (réservé à la direction).", DIRECTION, "periode"),
}


def _periode(du: date | None, au: date | None) -> tuple[date, date]:
    """Période du rapport : par défaut le mois en cours jusqu'à aujourd'hui."""
    au = au or date.today()
    du = du or au.replace(day=1)
    if du > au:
        raise HTTPException(400, "La date de début dépasse la date de fin.")
    if (au - du).days > 800:
        raise HTTPException(400, "Période trop longue (800 jours au plus).")
    return du, au


def _jours(du: date, au: date):
    """Chaque date de la période (bornes comprises)."""
    for i in range((au - du).days + 1):
        yield du + timedelta(days=i)


def _nuits_chevauchement(r: dict, jour: date) -> bool:
    """Le séjour occupe-t-il la chambre la nuit du `jour` ? (arrivée comprise, départ exclu)."""
    return r["date_arrivee"] <= jour.isoformat() < r["date_depart"]


def _sejours_effectifs(du: date, au: date) -> list[dict]:
    """Séjours qui ont occupé (ou occupent) une chambre pendant la période : arrivés ou partis, non annulés."""
    return db.liste("reservations", {"statut": {"$in": ["arrivee", "depart"]}, "date_arrivee": {"$lte": au.isoformat()},
                                     "date_depart": {"$gt": du.isoformat()}})


def _section(titre: str, colonnes: list[dict], lignes: list[list], totaux: list | None = None) -> dict:
    """Section de tableau : colonnes = [{cle, libelle, type: texte|nombre|montant|pourcent}]."""
    return {"titre": titre, "colonnes": colonnes, "lignes": lignes, "totaux": totaux}


def _c(libelle: str, type_: str = "texte") -> dict:
    return {"libelle": libelle, "type": type_}


def r_journalier(jour: date, u: dict) -> dict:
    """Situation d'une journée : arrivées, départs, séjours en cours, encaissements."""
    j = jour.isoformat()
    nb_ch = db.compter("chambres", {"actif": True})
    en_sejour = [r for r in _sejours_effectifs(jour, jour) if _nuits_chevauchement(r, jour)]
    arr = db.liste("reservations", {"date_arrivee": j, "statut": {"$in": ["confirmee", "en_attente", "arrivee", "depart"]}})
    dep = db.liste("reservations", {"date_depart": j, "statut": {"$in": ["arrivee", "depart"]}})
    ch = db.par_ids("chambres", [r["chambre_id"] for r in arr + dep])
    cl = db.par_ids("clients", [r["client_id"] for r in arr + dep])
    paiements = _paiements_periode(jour, jour)
    total_enc = sum(p["montant"] for p in paiements)
    lig = lambda rs: [[r["code"], ch[r["chambre_id"]]["numero"], nom_client(cl[r["client_id"]], u), r["statut"]] for r in rs]
    cols = [_c("Réservation"), _c("Chambre"), _c("Client"), _c("Statut")]
    return {"titre": "Rapport journalier", "periode": f"{jour:%d/%m/%Y}",
            "resume": [{"libelle": "Chambres occupées", "valeur": len(en_sejour), "type": "nombre"},
                       {"libelle": "Taux d'occupation", "valeur": round(100 * len(en_sejour) / nb_ch, 1) if nb_ch else 0, "type": "pourcent"},
                       {"libelle": "Arrivées", "valeur": len(arr), "type": "nombre"}, {"libelle": "Départs", "valeur": len(dep), "type": "nombre"},
                       {"libelle": "Encaissé", "valeur": total_enc, "type": "montant"}],
            "sections": [_section("Arrivées du jour", cols, lig(arr)), _section("Départs du jour", cols, lig(dep)),
                         _section("Encaissements du jour", [_c("Mode"), _c("Opérations", "nombre"), _c("Montant", "montant")],
                                  [[MODES_LIBELLES.get(m, m), n, t] for m, (n, t) in _par_mode(paiements).items()], ["Total", len(paiements), total_enc])]}


def _par_mode(paiements: list[dict]) -> dict:
    """{mode: (nombre, total)} d'une liste de paiements."""
    res: dict = {}
    for p in paiements:
        n, t = res.get(p["mode"], (0, 0))
        res[p["mode"]] = (n + 1, t + p["montant"])
    return dict(sorted(res.items()))


def r_occupation(du: date, au: date, u: dict) -> dict:
    """Occupation jour par jour, ADR (prix moyen d'une nuit vendue) et RevPAR (revenu par chambre disponible)."""
    nb_ch = db.compter("chambres", {"actif": True})
    sejours = _sejours_effectifs(du, au)
    lignes, nuits_vendues, revenu = [], 0, 0
    for jour in _jours(du, au):
        actifs = [r for r in sejours if _nuits_chevauchement(r, jour)]
        rev = sum(round(r["montant_total"] / max(1, (date.fromisoformat(r["date_depart"]) - date.fromisoformat(r["date_arrivee"])).days)) for r in actifs)
        nuits_vendues += len(actifs)
        revenu += rev
        lignes.append([jour.isoformat(), len(actifs), nb_ch, round(100 * len(actifs) / nb_ch, 1) if nb_ch else 0, rev])
    dispo = nb_ch * ((au - du).days + 1)
    adr = round(revenu / nuits_vendues) if nuits_vendues else 0
    revpar = round(revenu / dispo) if dispo else 0
    taux = round(100 * nuits_vendues / dispo, 1) if dispo else 0
    return {"titre": "Occupation et performance", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Taux d'occupation", "valeur": taux, "type": "pourcent"}, {"libelle": "Nuits vendues", "valeur": nuits_vendues, "type": "nombre"},
                       {"libelle": "ADR (prix moyen)", "valeur": adr, "type": "montant"}, {"libelle": "RevPAR", "valeur": revpar, "type": "montant"},
                       {"libelle": "Revenu hébergement", "valeur": revenu, "type": "montant"}],
            "sections": [_section("Jour par jour", [_c("Date"), _c("Chambres occupées", "nombre"), _c("Chambres", "nombre"), _c("Occupation (%)", "pourcent"), _c("Revenu", "montant")],
                                  lignes, ["Total", nuits_vendues, dispo, taux, revenu])]}


def _factures_periode(du: date, au: date) -> list[dict]:
    """Factures (hors proforma et annulées) émises dans la période."""
    return db.liste("factures", {"type": "facture", "statut": {"$ne": "annulee"}, "date_emission": {"$gte": du.isoformat(), "$lte": au.isoformat()}},
                    [("date_emission", db.ASC), ("_id", db.ASC)])


def r_revenus(du: date, au: date, u: dict) -> dict:
    """Chiffre d'affaires facturé par jour, avec le détail des taxes collectées (incluses dans le net)."""
    par_jour: dict = {}
    par_taxe: dict = {}
    for f in _factures_periode(du, au):
        t = tarifs.total_facture(f.get("lignes") or [], f.get("remise", 0), f.get("tva_taux", 18), f.get("taxes"), f.get("nuits", 0), f.get("personnes", 0))
        j = par_jour.setdefault(f["date_emission"], [0, 0, 0, 0])
        j[0] += 1
        j[1] += t["total_ht"]
        j[2] += t["total_taxes"]
        j[3] += t["total_ttc"]
        for x in t["taxes"]:
            par_taxe[x["nom"]] = par_taxe.get(x["nom"], 0) + x["montant"]
    lignes = [[d, *v] for d, v in sorted(par_jour.items())]
    tot = [sum(l[i] for l in lignes) for i in range(1, 5)]
    return {"titre": "Revenus et taxes collectées", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Factures", "valeur": tot[0], "type": "nombre"}, {"libelle": "Net hors taxes", "valeur": tot[1], "type": "montant"},
                       {"libelle": "Taxes collectées", "valeur": tot[2], "type": "montant"}, {"libelle": "Total net facturé", "valeur": tot[3], "type": "montant"}],
            "sections": [_section("Par jour", [_c("Date"), _c("Factures", "nombre"), _c("Net hors taxes", "montant"), _c("Taxes", "montant"), _c("Total net", "montant")],
                                  lignes, ["Total", *tot]),
                         _section("Taxes collectées (à reverser)", [_c("Taxe"), _c("Montant", "montant")], [[k, v] for k, v in sorted(par_taxe.items())],
                                  ["Total", sum(par_taxe.values())])]}


def _paiements_periode(du: date, au: date) -> list[dict]:
    """Paiements réussis de la période."""
    return db.liste("paiements", {"statut": "reussi", "cree_le": {"$gte": db.datetime.combine(du, db.datetime.min.time()),
                                                                  "$lt": db.datetime.combine(au + timedelta(days=1), db.datetime.min.time())}},
                    [("cree_le", db.ASC)])


def r_encaissements(du: date, au: date, u: dict) -> dict:
    """Paiements reçus : par mode, par jour et par agent (alias pour les rôles non autorisés)."""
    ps = _paiements_periode(du, au)
    agents = db.par_ids("utilisateurs", [p.get("encaisse_par_id") for p in ps])
    par_jour: dict = {}
    par_agent: dict = {}
    for p in ps:
        j = iso(p["cree_le"])[:10]
        n, t = par_jour.get(j, (0, 0))
        par_jour[j] = (n + 1, t + p["montant"])
        a = nom_personnel(agents.get(p.get("encaisse_par_id")), u) or "En ligne / système"
        n, t = par_agent.get(a, (0, 0))
        par_agent[a] = (n + 1, t + p["montant"])
    total = sum(p["montant"] for p in ps)
    cols = lambda premier: [_c(premier), _c("Opérations", "nombre"), _c("Montant", "montant")]
    return {"titre": "Encaissements", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Paiements", "valeur": len(ps), "type": "nombre"}, {"libelle": "Total encaissé", "valeur": total, "type": "montant"}],
            "sections": [_section("Par mode de paiement", cols("Mode"), [[MODES_LIBELLES.get(m, m), n, t] for m, (n, t) in _par_mode(ps).items()], ["Total", len(ps), total]),
                         _section("Par jour", cols("Date"), [[d, n, t] for d, (n, t) in sorted(par_jour.items())], ["Total", len(ps), total]),
                         _section("Par agent", cols("Agent"), [[a, n, t] for a, (n, t) in sorted(par_agent.items())], ["Total", len(ps), total])]}


def r_balance_agee(u: dict) -> dict:
    """Toutes les factures impayées (entreprises et clients), classées par ancienneté."""
    fs = [f for f in s_factures(db.liste("factures", {"type": "facture", "statut": {"$in": ["emise", "partielle"]}}, [("date_emission", db.ASC)]), u) if f["solde"] > 0]
    ents = db.par_ids("entreprises", [f.get("entreprise_id") for f in fs])
    lignes = []
    for f in fs:
        a = comptes.age_jours(f["date_emission"])
        tranche = next(lib for _, lib, lo, hi in comptes.TRANCHES if lo <= a <= hi)
        lignes.append([f["numero"], f["date_emission"], (ents.get(f.get("entreprise_id")) or {}).get("nom") or f["client"], a, tranche, f["total_ttc"], f["solde"]])
    vie = comptes.vieillissement(fs)
    return {"titre": "Balance âgée des créances", "periode": f"au {date.today():%d/%m/%Y}",
            "resume": [{"libelle": t["libelle"], "valeur": t["montant"], "type": "montant"} for t in vie["tranches"]] + [{"libelle": "Total à recevoir", "valeur": vie["total"], "type": "montant"}],
            "sections": [_section("Factures impayées", [_c("Facture"), _c("Date"), _c("Débiteur"), _c("Âge (jours)", "nombre"), _c("Tranche"), _c("Montant", "montant"), _c("Solde", "montant")],
                                  lignes, ["Total", "", "", "", "", sum(l[5] for l in lignes), sum(l[6] for l in lignes)])]}


def r_entreprises(du: date, au: date, u: dict) -> dict:
    """Pour chaque entreprise : séjours, facturé et réglé sur la période, encours actuel et plafond."""
    ents = db.liste("entreprises", {}, [("nom", db.ASC)])
    ids = [e["id"] for e in ents]
    enc = comptes.encours_par_entreprise(ids, u)
    facs = db.liste("factures", {"entreprise_id": {"$in": ids}, "type": "facture", "statut": {"$ne": "annulee"},
                                 "date_emission": {"$gte": du.isoformat(), "$lte": au.isoformat()}})
    fs = s_factures(facs, u)
    sej = dict(db.compter_par("reservations", "entreprise_id", {"entreprise_id": {"$in": ids}, "statut": {"$in": ["arrivee", "depart"]},
                               "date_arrivee": {"$lte": au.isoformat()}, "date_depart": {"$gt": du.isoformat()}}))
    lignes = []
    for e in ents:
        mine = [f for f in fs if f["entreprise_id"] == e["id"]]
        facture = sum(f["total_ttc"] for f in mine)
        regle = sum(f["paye"] for f in mine)
        lignes.append([e["code"], e["nom"], sej.get(e["id"], 0), facture, regle, enc[e["id"]][0], e.get("plafond") or 0])
    tot = [sum(l[i] for l in lignes) for i in (2, 3, 4, 5)]
    return {"titre": "Comptes entreprises", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Facturé", "valeur": tot[1], "type": "montant"}, {"libelle": "Réglé", "valeur": tot[2], "type": "montant"},
                       {"libelle": "Encours total", "valeur": tot[3], "type": "montant"}],
            "sections": [_section("Par entreprise", [_c("Code"), _c("Entreprise"), _c("Séjours", "nombre"), _c("Facturé", "montant"), _c("Réglé", "montant"), _c("Encours", "montant"), _c("Plafond", "montant")],
                                  lignes, ["Total", "", *tot, ""])]}


def r_prestations(du: date, au: date, u: dict) -> dict:
    """Prestations de chambre de la période : par type et par agent affecté."""
    ss = db.liste("services", {"date_prevue": {"$gte": du.isoformat(), "$lte": au.isoformat()}})
    agents = db.par_ids("utilisateurs", [s.get("assigne_id") for s in ss])
    par_type: dict = {}
    par_agent: dict = {}
    for s in ss:
        n, t = par_type.get(s["type"], (0, 0))
        par_type[s["type"]] = (n + 1, t + (s.get("montant") or 0))
        a = nom_personnel(agents.get(s.get("assigne_id")), u) or "Non affecté"
        n, fait, t = par_agent.get(a, (0, 0, 0))
        par_agent[a] = (n + 1, fait + (1 if s["statut"] == "termine" else 0), t + (s.get("montant") or 0))
    mt = sum(s.get("montant") or 0 for s in ss)
    return {"titre": "Prestations de chambre", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Prestations", "valeur": len(ss), "type": "nombre"}, {"libelle": "Terminées", "valeur": sum(1 for s in ss if s["statut"] == "termine"), "type": "nombre"},
                       {"libelle": "Montant facturable", "valeur": mt, "type": "montant"}],
            "sections": [_section("Par type", [_c("Type"), _c("Nombre", "nombre"), _c("Montant", "montant")], [[k, n, t] for k, (n, t) in sorted(par_type.items())], ["Total", len(ss), mt]),
                         _section("Par agent", [_c("Agent"), _c("Affectées", "nombre"), _c("Terminées", "nombre"), _c("Montant", "montant")],
                                  [[a, n, f, t] for a, (n, f, t) in sorted(par_agent.items())], None)]}


def r_registre_police(du: date, au: date, u: dict) -> dict:
    """Registre des voyageurs : identité, pièce, séjour — pour les contrôles des autorités."""
    if not voit_identites(u):
        raise HTTPException(403, "Le registre de police contient des données personnelles : accès réservé à la direction.")
    rs = _sejours_effectifs(du, au)
    cl = db.par_ids("clients", [r["client_id"] for r in rs])
    ch = db.par_ids("chambres", [r["chambre_id"] for r in rs])
    lignes = []
    for r in sorted(rs, key=lambda x: x["date_arrivee"]):
        c = cl[r["client_id"]]
        lignes.append([r["date_arrivee"], r["date_depart"], ch[r["chambre_id"]]["numero"], f"{c['nom'].upper()} {c.get('prenom', '')}".strip(), c.get("date_naissance") or "",
                       c.get("nationalite") or "", c.get("profession") or "", f"{c.get('type_piece') or ''} {c.get('numero_piece') or ''}".strip(), c.get("adresse") or ""])
    return {"titre": "Registre de police", "periode": f"{du:%d/%m/%Y} au {au:%d/%m/%Y}",
            "resume": [{"libelle": "Voyageurs", "valeur": len(lignes), "type": "nombre"}],
            "sections": [_section("Voyageurs hébergés", [_c("Arrivée"), _c("Départ"), _c("Chambre"), _c("Nom et prénom"), _c("Naissance"), _c("Nationalité"), _c("Profession"), _c("Pièce d'identité"), _c("Adresse")],
                                  lignes, None)]}


def _csv(rapport: dict) -> Response:
    """Export CSV (séparateur « ; », UTF-8 avec BOM) pour Excel."""
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";")
    w.writerow([rapport["titre"], rapport["periode"]])
    for r in rapport["resume"]:
        w.writerow([r["libelle"], r["valeur"]])
    for s in rapport["sections"]:
        w.writerow([])
        w.writerow([s["titre"]])
        w.writerow([c["libelle"] for c in s["colonnes"]])
        w.writerows(s["lignes"])
        if s.get("totaux"):
            w.writerow(s["totaux"])
    nom = rapport["titre"].lower().replace(" ", "-").replace("é", "e").replace("'", "")
    return Response("﻿" + sortie.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{nom}.csv"'})


@router.get("/rapports")
def catalogue(u: dict = Depends(exiger("rapports"))):
    """Rapports accessibles au rôle de l'utilisateur."""
    return [{"cle": k, "titre": t, "description": d, "periode": p} for k, (t, d, roles, p) in CATALOGUE.items()
            if u["role"] in roles and (k != "entreprises" or modes.autorise("entreprises"))]


@router.get("/rapports/{cle}")
def rapport(cle: str, du: date | None = None, au: date | None = None, jour: date | None = None, format: str = "json", u: dict = Depends(exiger("rapports"))):
    """Calcule un rapport (JSON ou CSV) ; chaque rapport a ses propres rôles autorisés."""
    if cle not in CATALOGUE:
        raise HTTPException(404, "Rapport inconnu.")
    if cle == "entreprises":
        modes.exiger_fonction("entreprises")  # comptes sociétés : mode Business
    if u["role"] not in CATALOGUE[cle][2]:
        raise HTTPException(403, "Ce rapport n'est pas accessible à votre rôle.")
    d, a = _periode(du, au)
    res = {"journalier": lambda: r_journalier(jour or date.today(), u), "occupation": lambda: r_occupation(d, a, u), "revenus": lambda: r_revenus(d, a, u),
           "encaissements": lambda: r_encaissements(d, a, u), "balance_agee": lambda: r_balance_agee(u), "entreprises": lambda: r_entreprises(d, a, u),
           "prestations": lambda: r_prestations(d, a, u), "registre_police": lambda: r_registre_police(d, a, u)}[cle]()
    return _csv(res) if format == "csv" else res
