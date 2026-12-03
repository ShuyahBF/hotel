"""Calcul des tarifs (nuit / semaine / mois), disponibilité des chambres, numérotation.

Les dates reçues et renvoyées par les fonctions sont des objets `date` ; en base elles sont du texte ISO (voir db.py)."""
import calendar
from datetime import date, datetime, timedelta

from . import db, reglages

# Statuts qui occupent une chambre sur les dates du séjour
STATUTS_BLOQUANTS = ("en_attente", "confirmee", "arrivee")
TYPES_SEJOUR = ("nuit", "semaine", "mois")


def ajouter_mois(d: date, n: int) -> date:
    """Ajoute n mois calendaires (le jour est ramené à la fin du mois si besoin : 31 janv. + 1 mois = 28 févr.)."""
    m = d.month - 1 + n
    annee, mois = d.year + m // 12, m % 12 + 1
    return date(annee, mois, min(d.day, calendar.monthrange(annee, mois)[1]))


def nb_nuits(arrivee: date, depart: date) -> int:
    """Nombre de nuits d'un séjour."""
    return (depart - arrivee).days


def nb_periodes(type_sejour: str, arrivee: date, depart: date) -> int:
    """Nombre de périodes facturées : nuits, semaines (7 nuits) ou mois calendaires entamés."""
    n = nb_nuits(arrivee, depart)
    if type_sejour == "nuit":
        return n
    if type_sejour == "semaine":
        return max(1, -(-n // 7))
    k = 0
    while ajouter_mois(arrivee, k) < depart:
        k += 1
    return max(1, k)


def depart_pour(type_sejour: str, arrivee: date, nombre: int) -> date:
    """Date de départ d'un séjour de `nombre` périodes (utilisé par le formulaire de réservation)."""
    if type_sejour == "semaine":
        return arrivee + timedelta(days=7 * nombre)
    if type_sejour == "mois":
        return ajouter_mois(arrivee, nombre)
    return arrivee + timedelta(days=nombre)


def prix_sejour(ch: dict, type_sejour: str, arrivee: date, depart: date) -> int:
    """Montant TTC de l'hébergement pour la chambre (dictionnaire), le type de séjour et les dates."""
    from . import saisons  # import tardif : saisons dépend des modes et de la base
    if type_sejour == "nuit":
        # Lot 14 : chaque nuit a son prix (tarif de base ou règle saisonnière) ; sans règle, résultat identique à avant
        return sum(p for _, p, _ in saisons.prix_nuits(ch, arrivee, depart))
    k = nb_periodes(type_sejour, arrivee, depart)
    tarif = {"semaine": ch.get("tarif_semaine") or ch["tarif_nuit"] * 7, "mois": ch.get("tarif_mois") or ch["tarif_nuit"] * 30}[type_sejour]
    # Forfaits semaine / mois : ajustés du rapport saisonnier moyen sur les nuits du séjour (arrondi à 5 FCFA)
    return saisons._arrondi5(k * tarif * saisons.coefficient(ch, arrivee, depart))


def verifier_dates(arrivee: date, depart: date, type_sejour: str) -> str | None:
    """Message d'erreur si les dates ou le type de séjour sont incohérents, sinon None."""
    if type_sejour not in TYPES_SEJOUR:
        return "Type de séjour inconnu (nuit, semaine ou mois)."
    if depart <= arrivee:
        return "La date de départ doit être après la date d'arrivée."
    if (depart - arrivee).days > 366:
        return "Un séjour ne peut pas dépasser un an."
    return None


def expirer_options() -> int:
    """Libère les réservations du site restées « en attente » sans aucun paiement au-delà du délai d'option."""
    delai = int(reglages.lire("delai_option_heures") or 24)
    limite = datetime.utcnow() - timedelta(hours=delai)
    n = 0
    for r in db.liste("reservations", {"statut": "en_attente", "source": "site", "cree_le": {"$lt": limite}}):
        if not db.existe("paiements", {"reservation_id": r["id"], "statut": "reussi"}):
            db.maj("reservations", r["id"], {"statut": "annulee"})
            n += 1
    return n


def conflit(chambre_id: int, arrivee: date, depart: date, exclure_id: int | None = None) -> dict | None:
    """Réservation qui chevauche [arrivée, départ[ sur cette chambre (None si la chambre est libre)."""
    f = {"chambre_id": chambre_id, "statut": {"$in": list(STATUTS_BLOQUANTS)},
         "date_arrivee": {"$lt": depart.isoformat()}, "date_depart": {"$gt": arrivee.isoformat()}}
    if exclure_id:
        f["_id"] = {"$ne": exclure_id}
    return db.un("reservations", f)


def chambres_libres(arrivee: date, depart: date, type_chambre: str | None = None, personnes: int | None = None,
                    exclure_resa: int | None = None) -> list[dict]:
    """Chambres réservables sur la période (actives, non hors service, sans chevauchement), triées par numéro."""
    f = {"statut": {"$in": list(STATUTS_BLOQUANTS)}, "date_arrivee": {"$lt": depart.isoformat()},
         "date_depart": {"$gt": arrivee.isoformat()}}
    if exclure_resa:
        f["_id"] = {"$ne": exclure_resa}
    occupees = {r["chambre_id"] for r in db.col("reservations").find(f, {"chambre_id": 1})}
    q = {"actif": True, "statut": {"$ne": "hors_service"}}
    if type_chambre:
        q["type"] = type_chambre
    if personnes:
        q["capacite"] = {"$gte": personnes}
    return [c for c in db.liste("chambres", q, [("numero", db.ASC)]) if c["id"] not in occupees]


def prochain_numero(collection: str, champ: str, prefixe: str, largeur: int) -> str:
    """Numéro séquentiel : prefixe + année + compteur (ex. FAC-2026-0007) en repartant de 1 chaque année."""
    base = f"{prefixe}-{date.today().year}-"
    dernier = db.maximum(collection, champ, {champ: {"$regex": f"^{base}"}})
    n = int(dernier.rsplit("-", 1)[1]) + 1 if dernier else 1
    return f"{base}{n:0{largeur}d}"


def numero_facture(type_doc: str) -> str:
    """Numéro de facture (FAC) ou de proforma (PRO)."""
    return prochain_numero("factures", "numero", "FAC" if type_doc == "facture" else "PRO", 4)


TYPES_TAXE = {
    "pourcentage": "Pourcentage du montant hors taxes",
    "par_nuit_personne": "Montant par nuit et par personne",
    "par_nuit": "Montant par nuit",
    "par_sejour": "Montant fixe par séjour",
}


def total_facture(lignes: list[dict], remise: int, tva_taux: int = 18, taxes: list[dict] | None = None, nuits: int = 0, personnes: int = 0) -> dict:
    """Totaux d'une facture. Les prix des lignes sont TTC et les taxes y sont COMPRISES : le montant net à payer (`total_ttc`) ne change
    pas, les taxes sont simplement DÉDUITES du montant pour être détaillées sur la facture.

    Règle de calcul (dans cet ordre) :
      1. taxes à montant fixe (par nuit et par personne, par nuit, par séjour) : retirées en premier (elles ne portent pas de TVA) ;
      2. taxes en pourcentage (TVA…) : extraites du reste, sur la même base hors taxes : base = reste / (1 + somme des taux) ;
      3. l'écart d'arrondi est ajouté à la dernière taxe en pourcentage : base + taxes = montant net, au franc près.
    `taxes` = [{nom, type, valeur, actif}] ; sans liste, seule la TVA au taux `tva_taux` est appliquée."""
    brut = sum(int(l.get("quantite", 1)) * int(l.get("pu", 0)) for l in lignes)
    net = max(0, brut - int(remise or 0))
    if taxes is None:
        taxes = [{"nom": "TVA", "type": "pourcentage", "valeur": tva_taux, "actif": True}]
    actives = [t for t in taxes if t.get("actif", True) and float(t.get("valeur") or 0) > 0]
    detail: list[dict] = []
    reste = net
    for t in (x for x in actives if x["type"] != "pourcentage"):
        facteur = {"par_nuit_personne": nuits * personnes, "par_nuit": nuits, "par_sejour": 1}.get(t["type"], 0)
        montant = min(reste, round(float(t["valeur"]) * facteur))
        reste -= montant
        detail.append({"nom": t["nom"], "type": t["type"], "valeur": t["valeur"], "base": None, "montant": montant})
    pct = [x for x in actives if x["type"] == "pourcentage"]
    somme_taux = sum(float(x["valeur"]) for x in pct) / 100
    hors_taxes = round(reste / (1 + somme_taux)) if pct else reste
    lignes_pct = [{"nom": x["nom"], "type": "pourcentage", "valeur": x["valeur"], "base": hors_taxes,
                   "montant": round(hors_taxes * float(x["valeur"]) / 100)} for x in pct]
    if lignes_pct:
        lignes_pct[-1]["montant"] += reste - hors_taxes - sum(x["montant"] for x in lignes_pct)  # écart d'arrondi
    detail += lignes_pct
    total_taxes = sum(x["montant"] for x in detail)
    tva = sum(x["montant"] for x in lignes_pct)
    return {"sous_total": brut, "remise": int(remise or 0), "total_ttc": net, "total_ht": net - total_taxes, "tva": tva,
            "tva_taux": float(pct[0]["valeur"]) if pct else 0, "taxes": detail, "total_taxes": total_taxes}
