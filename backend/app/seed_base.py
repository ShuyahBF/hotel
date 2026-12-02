"""Données de base (catalogues, super-administrateur) créées au premier démarrage.

Ce ne sont PAS des données de test : elles ne sont jamais supprimées par la purge du super-administrateur.
"""
import logging
import secrets

from . import config, db, reglages, security

log = logging.getLogger("hotel")

# (code, libellé, catégorie, icône lucide, standard)
COMMODITES = [
    # Confort et climat
    ("ventilation", "Ventilation (ventilateur)", "Confort", "fan", True),
    ("climatisation", "Climatisation", "Confort", "snowflake", False),
    ("eau_chaude", "Eau chaude", "Confort", "flame", False),
    ("moustiquaire", "Moustiquaire", "Confort", "shield", False),
    ("groupe_electrogene", "Courant secouru (groupe électrogène)", "Confort", "zap", False),
    ("non_fumeur", "Chambre non-fumeur", "Confort", "ban", False),
    # Connectivité et divertissement
    ("wifi", "Wifi haut débit", "Connectivité et divertissement", "wifi", False),
    ("tv_nationale", "Télévision (chaînes nationales)", "Connectivité et divertissement", "tv", False),
    ("tv_satellite", "Télévision satellite (bouquet international)", "Connectivité et divertissement", "satellite", False),
    ("telephone", "Téléphone direct réception", "Connectivité et divertissement", "phone", False),
    ("prises_usb", "Prises USB et multiprises", "Connectivité et divertissement", "plug", False),
    # Restauration
    ("minibar", "Mini-bar", "Restauration", "wine", False),
    ("refrigerateur", "Réfrigérateur", "Restauration", "refrigerator", False),
    ("bouilloire", "Bouilloire et thé / café", "Restauration", "coffee", False),
    ("cuisine_equipee", "Cuisine équipée", "Restauration", "cooking-pot", False),
    ("micro_ondes", "Micro-ondes", "Restauration", "microwave", False),
    ("petit_dejeuner", "Petit-déjeuner inclus", "Restauration", "croissant", False),
    ("room_service", "Room service", "Restauration", "bell-ring", False),
    # Salle de bain
    ("douche", "Douche", "Salle de bain", "shower-head", False),
    ("baignoire", "Baignoire", "Salle de bain", "bath", False),
    ("seche_cheveux", "Sèche-cheveux", "Salle de bain", "wind", False),
    ("articles_toilette", "Articles de toilette offerts", "Salle de bain", "sparkles", False),
    ("peignoirs", "Peignoirs et chaussons", "Salle de bain", "shirt", False),
    # Équipements
    ("coffre_fort", "Coffre-fort", "Équipements", "lock", False),
    ("bureau", "Bureau de travail", "Équipements", "briefcase", False),
    ("fer_repasser", "Fer et table à repasser", "Équipements", "iron", False),
    ("lave_linge", "Lave-linge", "Équipements", "washing-machine", False),
    ("penderie", "Penderie et placards", "Équipements", "archive", False),
    ("salon", "Salon / coin salon", "Équipements", "sofa", False),
    ("balcon", "Balcon ou terrasse privée", "Équipements", "sun", False),
    ("vue_ville", "Belle vue", "Équipements", "mountain", False),
    # Services et accès de l'hôtel
    ("ascenseur", "Accès par ascenseur", "Services de l'hôtel", "arrow-up-down", False),
    ("parking", "Parking sécurisé", "Services de l'hôtel", "car", False),
    ("securite_24h", "Sécurité 24h/24", "Services de l'hôtel", "shield-check", False),
    ("conciergerie", "Conciergerie", "Services de l'hôtel", "concierge-bell", False),
    ("navette_aeroport", "Navette aéroport", "Services de l'hôtel", "plane", False),
    ("piscine", "Accès piscine", "Services de l'hôtel", "waves", False),
    ("salle_sport", "Salle de sport", "Services de l'hôtel", "dumbbell", False),
    ("blanchisserie", "Blanchisserie et repassage", "Services de l'hôtel", "shirt", False),
    ("accessible_pmr", "Accessible aux personnes à mobilité réduite", "Services de l'hôtel", "accessibility", False),
]

# (nom, catégorie, prix FCFA, dotation standard)
ARTICLES_MINIBAR = [
    ("Eau minérale 50 cl", "Boissons", 500, 2),
    ("Eau pétillante 50 cl", "Boissons", 800, 1),
    ("Coca-Cola 33 cl", "Boissons", 800, 2),
    ("Fanta orange 33 cl", "Boissons", 800, 1),
    ("Jus de fruit local 33 cl", "Boissons", 1000, 2),
    ("Bière locale 65 cl", "Boissons alcoolisées", 1200, 2),
    ("Vin rouge 18,7 cl", "Boissons alcoolisées", 3500, 1),
    ("Café en capsule", "Boissons chaudes", 700, 2),
    ("Cacahuètes grillées", "Snacks", 600, 2),
    ("Chips", "Snacks", 900, 1),
    ("Barre chocolatée", "Snacks", 1000, 2),
    ("Biscuits", "Snacks", 700, 1),
]

MODELES = [
    ("Confirmation de réservation",
     "Bonjour {{nom}}, votre réservation {{code}} est confirmée du {{arrivee}} au {{depart}} (chambre {{chambre}}). Merci de votre confiance. — {{hotel}}"),
    ("Rappel d'arrivée",
     "Bonjour {{nom}}, nous vous attendons le {{arrivee}} à partir de 14h00 à {{hotel}}. Pensez à votre pièce d'identité. À très bientôt !"),
    ("Bienvenue",
     "Bienvenue à {{hotel}}, {{nom}} ! Votre chambre {{chambre}} est prête. Le wifi et le petit-déjeuner sont à votre disposition ; la réception est à votre service 24h/24."),
    ("Relance d'acompte",
     "Bonjour {{nom}}, l'acompte de votre réservation {{code}} n'est pas encore reçu. Sans règlement, la chambre sera libérée. Vous pouvez payer en ligne depuis notre site."),
    ("Facture disponible",
     "Bonjour {{nom}}, votre facture pour le séjour {{code}} est disponible à la réception. Merci de votre séjour à {{hotel}}."),
    ("Remerciement après départ",
     "Merci {{nom}} d'avoir séjourné à {{hotel}}. Nous espérons vous revoir très bientôt. N'hésitez pas à nous écrire pour vos prochaines réservations."),
    ("Proposition séjour longue durée",
     "Bonjour {{nom}}, pour un séjour à la semaine ou au mois, nos appartements meublés ou non meublés bénéficient de tarifs dégressifs. Souhaitez-vous un devis proforma ?"),
]

# Canaux d'équipe (rôles autorisés ; liste vide = tout le personnel)
CANAUX_EQUIPE = [
    ("Équipe Générale", []),
    ("Réception", ["super_admin", "admin", "gerant", "receptionniste", "vendeur"]),
    ("Étages et Ménage", ["super_admin", "admin", "gerant", "gouvernante", "agent_etage", "maintenance", "receptionniste"]),
    ("Caisse et Comptabilité", ["super_admin", "admin", "gerant", "caissier", "comptable"]),
    ("Direction", ["super_admin", "admin", "gerant"]),
]


def creer_base() -> None:
    """Crée les catalogues et le super-administrateur s'ils n'existent pas encore (idempotent)."""
    if db.compter("commodites") == 0:
        db.inserer_plusieurs("commodites", [{"code": c, "libelle": lib, "categorie": cat, "icone": ico, "standard": std}
                                            for c, lib, cat, ico, std in COMMODITES])
    if db.compter("articles_minibar") == 0:
        db.inserer_plusieurs("articles_minibar", [{"nom": n, "categorie": cat, "prix": prix, "dotation": dot, "actif": True}
                                                  for n, cat, prix, dot in ARTICLES_MINIBAR])
    if db.compter("modeles_messages") == 0:
        db.inserer_plusieurs("modeles_messages", [{"nom": n, "corps": c} for n, c in MODELES])
    if db.compter("conversations", {"type": "equipe"}) == 0:
        db.inserer_plusieurs("conversations", [
            {"type": "equipe", "client_id": None, "titre": titre, "visiteur_telephone": "", "visiteur_email": "", "canal": "interne",
             "groupes": roles, "bloque": False, "alerte_gerant": True, "dernier_message_at": db.maintenant(),
             "cree_le": db.maintenant(), "is_test": False} for titre, roles in CANAUX_EQUIPE])
    # Réglage « identités visibles » rechargé en mémoire
    roles = reglages.lire("roles_identites_visibles")
    security.ROLES_IDENTITES.clear()
    security.ROLES_IDENTITES.update(roles or security.IDENTITES_PAR_DEFAUT)
    # Super-administrateur
    if db.compter("utilisateurs", {"role": "super_admin"}) == 0:
        mdp = config.SUPERADMIN_PASSWORD
        genere = not mdp
        if genere:
            mdp = "Hot" + secrets.token_urlsafe(9) + "7"
        db.inserer("utilisateurs", {
            "email": config.SUPERADMIN_EMAIL.strip().lower(), "nom": "SUPER-ADMIN", "prenom": "Hôtel", "telephone": "",
            "role": "super_admin", "poste": "Super-administrateur", "mot_de_passe": security.hacher(mdp), "actif": True,
            "date_embauche": None, "cree_le": db.maintenant(), "is_test": False})
        if genere:
            # Le mot de passe généré n'est affiché qu'ici, une seule fois, dans le journal du serveur
            log.warning("=== Compte super-administrateur créé : %s / mot de passe : %s (à changer dans Mon compte) ===",
                        config.SUPERADMIN_EMAIL, mdp)
