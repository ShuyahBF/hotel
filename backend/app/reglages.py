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
    "hotel_categorie": "",  # catégorie / classement affiché sur la fiche de police (ex. « 3 étoiles »)
    "hotel_ifu": "",
    "hotel_rccm": "",
    "facture_pied": "Merci de votre confiance. Les taxes indiquées sont comprises dans le montant net à payer.",
    "impression_format": "A4",  # A4 | A5 | ticket80 | ticket58
    # Taxes COMPRISES dans le prix : déduites du montant net et détaillées sur chaque facture (valeur 0 = non appliquée)
    "taxes": [
        {"code": "tva", "nom": "TVA", "type": "pourcentage", "valeur": 18, "actif": True},
        {"code": "tdt", "nom": "Taxe de développement touristique", "type": "par_nuit_personne", "valeur": 0, "actif": False},
    ],
    "heure_arrivee": "14:00",
    "heure_depart": "12:00",
    "acompte_pourcentage": 30,
    "delai_option_heures": 24,  # une réservation du site non payée est libérée après ce délai
    "roles_identites_visibles": ["super_admin", "admin", "gerant"],
    "modules_accordes": None,           # liste de fonctions cochées par le super-administrateur (None = selon le mode)
    "mode_fonctionnement": "business",  # basic | pro | business (super-administrateur)
    "tv_modele_wa": "",  # modèle Meta du code TV (variables : chambre, code, adresse) ; vide = texte libre
    "tv_modele_langue": "fr",
    "responsable_nom": "",
    "responsable_whatsapp": "",  # contact prévenu par les automations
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


def taxes_actives() -> list[dict]:
    """Taxes à appliquer aux nouvelles factures : liste des Paramètres ; à défaut, la TVA au taux enregistré (`tva_taux`)."""
    if db.col("parametres").find_one({"_id": "taxes"}) is None:
        return [{"code": "tva", "nom": "TVA", "type": "pourcentage", "valeur": tout().get("tva_taux", 18), "actif": True}]
    return [t for t in lire("taxes") if t.get("actif", True) and float(t.get("valeur") or 0) > 0]
