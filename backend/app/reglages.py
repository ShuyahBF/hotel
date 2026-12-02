"""Lecture / écriture des réglages de l'établissement (collection `parametres`, un document par réglage) avec valeurs par défaut."""
from . import cache, db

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


def tout() -> dict:
    """Tous les réglages (défauts + valeurs enregistrées) : une seule requête, mémorisée 20 secondes."""
    def lecture():
        res = dict(DEFAUTS)
        for p in db.col("parametres").find({}):
            res[p["_id"]] = p["valeur"]
        return res
    return dict(cache.memo("reglages", 20, lecture))


def lire(cle: str):
    """Valeur d'un réglage (valeur par défaut si jamais enregistré)."""
    return tout().get(cle)


def ecrire(cle: str, valeur) -> None:
    """Enregistre un réglage (la validation est faite par l'appelant) et vide le cache."""
    db.col("parametres").replace_one({"_id": cle}, {"valeur": valeur}, upsert=True)
    cache.vider("reglages")
    cache.vider("public")
