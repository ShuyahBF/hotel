"""Lecture / écriture des réglages de l'établissement (table `parametres`) avec valeurs par défaut."""
from sqlalchemy.orm import Session

from .models import Parametre

DEFAUTS = {
    "hotel_nom": "Hôtel Le Sahel",
    "hotel_slogan": "Votre séjour, notre engagement",
    "hotel_adresse": "Avenue de la Nation, Ouagadougou, Burkina Faso",
    "hotel_telephone": "+226 25 30 00 00",
    "hotel_email": "contact@hotel-sahel.example",
    "hotel_description": "Chambres confortables et appartements meublés ou non, à la nuit, à la semaine ou au mois, au cœur de la ville.",
    "devise": "FCFA",
    "tva_taux": 18,
    "taxe_sejour": 0,  # FCFA par personne et par nuit (0 = non appliquée)
    "heure_arrivee": "14:00",
    "heure_depart": "12:00",
    "acompte_pourcentage": 30,
    "delai_option_heures": 24,  # une réservation du site non payée est libérée après ce délai
    "roles_identites_visibles": ["super_admin", "admin", "gerant"],
    "paiement_modes_en_ligne": ["orange_money", "moov_money", "wave", "carte"],
}


def lire(db: Session, cle: str):
    """Valeur d'un réglage (valeur par défaut si jamais enregistré)."""
    p = db.get(Parametre, cle)
    return p.valeur if p is not None else DEFAUTS.get(cle)


def tout(db: Session) -> dict:
    """Tous les réglages (défauts + valeurs enregistrées)."""
    res = dict(DEFAUTS)
    for p in db.query(Parametre).all():
        res[p.cle] = p.valeur
    return res


def ecrire(db: Session, cle: str, valeur) -> None:
    """Enregistre un réglage (la validation est faite par l'appelant)."""
    p = db.get(Parametre, cle)
    if p is None:
        db.add(Parametre(cle=cle, valeur=valeur))
    else:
        p.valeur = valeur
