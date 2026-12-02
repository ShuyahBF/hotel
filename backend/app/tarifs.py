"""Calcul des tarifs (nuit / semaine / mois), disponibilité des chambres, numérotation."""
import calendar
from datetime import date, datetime, timedelta

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from . import reglages
from .models import Chambre, Facture, Reservation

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


def prix_sejour(ch: Chambre, type_sejour: str, arrivee: date, depart: date) -> int:
    """Montant TTC de l'hébergement pour la chambre, le type de séjour et les dates."""
    k = nb_periodes(type_sejour, arrivee, depart)
    tarif = {"nuit": ch.tarif_nuit, "semaine": ch.tarif_semaine or ch.tarif_nuit * 7, "mois": ch.tarif_mois or ch.tarif_nuit * 30}[type_sejour]
    return k * tarif


def verifier_dates(arrivee: date, depart: date, type_sejour: str) -> str | None:
    """Message d'erreur si les dates ou le type de séjour sont incohérents, sinon None."""
    if type_sejour not in TYPES_SEJOUR:
        return "Type de séjour inconnu (nuit, semaine ou mois)."
    if depart <= arrivee:
        return "La date de départ doit être après la date d'arrivée."
    if (depart - arrivee).days > 366:
        return "Un séjour ne peut pas dépasser un an."
    return None


def expirer_options(db: Session) -> int:
    """Libère les réservations du site restées « en attente » sans aucun paiement au-delà du délai d'option."""
    from .models import Paiement  # import tardif : évite les imports circulaires

    delai = int(reglages.lire(db, "delai_option_heures") or 24)
    limite = datetime.utcnow() - timedelta(hours=delai)
    n = 0
    for r in db.query(Reservation).filter(
        Reservation.statut == "en_attente", Reservation.source == "site", Reservation.cree_le < limite
    ):
        paye = db.query(func.count(Paiement.id)).filter(Paiement.reservation_id == r.id, Paiement.statut == "reussi").scalar()
        if not paye:
            r.statut = "annulee"
            n += 1
    if n:
        db.commit()
    return n


def conflit(db: Session, chambre_id: int, arrivee: date, depart: date, exclure_id: int | None = None) -> Reservation | None:
    """Réservation qui chevauche [arrivée, départ[ sur cette chambre (None si la chambre est libre)."""
    q = db.query(Reservation).filter(
        Reservation.chambre_id == chambre_id,
        Reservation.statut.in_(STATUTS_BLOQUANTS),
        Reservation.date_arrivee < depart,
        Reservation.date_depart > arrivee,
    )
    if exclure_id:
        q = q.filter(Reservation.id != exclure_id)
    return q.first()


def chambres_libres(db: Session, arrivee: date, depart: date, type_chambre: str | None = None,
                    personnes: int | None = None, exclure_resa: int | None = None) -> list[Chambre]:
    """Chambres réservables sur la période (actives, non hors service, sans chevauchement)."""
    occupees = db.query(Reservation.chambre_id).filter(
        Reservation.statut.in_(STATUTS_BLOQUANTS),
        Reservation.date_arrivee < depart,
        Reservation.date_depart > arrivee,
    )
    if exclure_resa:
        occupees = occupees.filter(Reservation.id != exclure_resa)
    q = db.query(Chambre).filter(Chambre.actif.is_(True), Chambre.statut != "hors_service", ~Chambre.id.in_(occupees))
    if type_chambre:
        q = q.filter(Chambre.type == type_chambre)
    if personnes:
        q = q.filter(Chambre.capacite >= personnes)
    return q.order_by(Chambre.numero).all()


def prochain_numero(db: Session, modele, colonne, prefixe: str, largeur: int) -> str:
    """Numéro séquentiel : prefixe + année + compteur (ex. FAC-2026-0007) en repartant de 1 chaque année."""
    base = f"{prefixe}-{date.today().year}-"
    dernier = db.query(func.max(colonne)).filter(colonne.like(base + "%")).scalar()
    n = int(dernier.rsplit("-", 1)[1]) + 1 if dernier else 1
    return f"{base}{n:0{largeur}d}"


def numero_facture(db: Session, type_doc: str) -> str:
    """Numéro de facture (FAC) ou de proforma (PRO)."""
    return prochain_numero(db, Facture, Facture.numero, "FAC" if type_doc == "facture" else "PRO", 4)


def total_facture(lignes: list[dict], remise: int, tva_taux: int) -> dict:
    """Totaux d'une facture : les prix des lignes sont TTC ; HT et TVA sont déduits."""
    brut = sum(int(l.get("quantite", 1)) * int(l.get("pu", 0)) for l in lignes)
    ttc = max(0, brut - int(remise or 0))
    ht = round(ttc / (1 + tva_taux / 100))
    return {"sous_total": brut, "remise": int(remise or 0), "total_ttc": ttc, "total_ht": ht, "tva": ttc - ht, "tva_taux": tva_taux}
