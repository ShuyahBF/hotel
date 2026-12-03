"""Cartes « Nouveautés » de la page Paramètres (règle 5 : une carte par lot, même numéro que lot.py)."""

NOUVEAUTES = [
    {
        "lot": 12,
        "titre": "Salles de conférence selon superficies et commodités",
        "description": "Chaque salle a sa superficie, ses commodités incluses (vidéoprojecteur, sono, visioconférence, climatisation…), ses options payantes et ses tarifs (heure, demi-journée, journée). La capacité par disposition (théâtre, classe, U, banquet, cocktail) se déduit de la superficie et peut être corrigée. La recherche classe les salles libres selon les participants, la disposition et les commodités demandées, et explique pourquoi une salle est écartée. Réservations en option puis confirmées, sans chevauchement, planning par semaine, proforma et facture (location, options, restauration) à l'entreprise ou au client.",
        "date": "03/12/2026",
        "rubrique": "Salles De Conférence",
    },
    {
        "lot": 11,
        "titre": "Blanchisserie et pressing (multi-pressings)",
        "description": "Plusieurs pressings dans un même compte : chaque pressing a son code, ses tarifs et ses tickets numérotés (ex. PA-000123) ; un agent rattaché à un pressing ne voit que lui. Dépôt de linge pour un client de l'hôtel (imputé sur la chambre, ajouté à la facture du séjour) ou un client de passage (acompte, solde réglé avant la remise), urgence +50 %, date prévue, retards signalés, client prévenu par WhatsApp quand le linge est prêt, résumé du jour. Même API pour le site et l'application Android (jeton, rejeu hors connexion sans doublon). Nouveau rôle : agent de pressing.",
        "date": "03/12/2026",
        "rubrique": "Blanchisserie",
    },
    {
        "lot": 10,
        "titre": "Restauration et room service",
        "description": "Carte du restaurant (plats par catégorie, disponibilité), commandes en room service, sur place ou à emporter suivies de la cuisine au service (nouvelle, en préparation, prête, servie), écran Cuisine qui se rafraîchit seul, imputation sur la chambre (la commande servie s'ajoute à la facture du séjour, une seule fois) ou paiement immédiat, résumé des ventes du jour. Nouveaux rôles : cuisinier et serveur. Module « restauration » accordé par souscription.",
        "date": "03/12/2026",
        "rubrique": "Restauration",
    },
    {
        "lot": 9,
        "titre": "Travail hors connexion et modules accordés par souscription",
        "description": "Quand Internet est coupé, le site s'ouvre quand même (coquille mise en cache), affiche les dernières données lues et garde les actions (réservation, client, encaissement, arrivée, départ, services, change…) dans une file d'attente sur le poste ; au retour d'Internet elles sont rejouées dans l'ordre, sans doublon, et les conflits (ex. chambre déjà prise) sont signalés au lieu d'être perdus. Le super-administrateur coche aussi les modules accordés à l'hôtel selon sa souscription (Paramètres → Mode de fonctionnement).",
        "date": "03/12/2026",
        "rubrique": "Mode De Fonctionnement",
    },
    {
        "lot": 8,
        "titre": "Modules Business : véhicules, navette aéroport et change",
        "description": "Location de véhicules (parc, réservation sans chevauchement, départ, retour avec kilométrage et supplément) ; navette aéroport (planning des courses, chauffeur, vol, tarif, confirmation et suivi) ; opérations de change (taux d'achat et de vente par devise, pièce d'identité au-delà du seuil, résumé du jour et marge). Les locations et navettes terminées rattachées à un séjour sont facturées avec le séjour. Réservés au mode Business.",
        "date": "03/12/2026",
        "rubrique": "Mode Business",
    },
    {
        "lot": 7,
        "titre": "WhatsApp via Liluvine, fiche de police, enquêtes de satisfaction et menu du jour",
        "description": "WhatsApp passe par la transmission universelle Liluvine de SAWALI (messages signés, réponses et accusés reçus en retour ; ligne privée Meta configurable plus tard). Fiche de police officielle préremplie avec scan ou photo de la CNIB (stockage privé, réservé aux rôles autorisés). Pendant ou en fin de séjour, le client reçoit un lien pour noter l'hôtel, le personnel et les services ; alerte au responsable en cas d'avis négatif. Menu du jour publié sur une page publique /menu et diffusable aux clients en séjour.",
        "date": "03/12/2026",
        "rubrique": "Clients et Qualité",
    },
    {
        "lot": 6,
        "titre": "Modes de fonctionnement, automations WhatsApp et compte sur le téléviseur",
        "description": "Le super-administrateur choisit le mode de l'hôtel : Basic, PRO (WhatsApp, PawaPay, automations, TV) ou Business (PRO + comptes sociétés, puis véhicules, navette, change). Automations : notifications WhatsApp au responsable sur les événements (réservation, arrivée, départ, paiement, plafond…). À l'arrivée, le client reçoit un code sur WhatsApp : numéro de chambre + code ouvrent son compte (dû, payé, extras) sur le téléviseur, page /tv.",
        "date": "03/12/2026",
        "rubrique": "Mode De Fonctionnement",
    },
    {
        "lot": 5,
        "titre": "Comptes entreprises, fiche d'enregistrement et rapports",
        "description": "Comptes entreprises (facturation différée, plafond de crédit, balance âgée, relevé et encaissement avec lettrage) ; fiche d'enregistrement (GRC) imprimable avec accompagnants ; rapports journalier, occupation (ADR, RevPAR), revenus et taxes, encaissements, créances, prestations et registre de police, exportables en CSV.",
        "date": "03/12/2026",
        "rubrique": "Établissement",
    },
    {
        "lot": 4,
        "titre": "Plan visuel des réservations, taxes sur factures et impression A4 / A5 / ticket",
        "description": "Diagramme de Gantt des chambres (occupation par jour, barres de séjour, création par glissement) ; taxes comprises dans le montant net (TVA, taxe de développement touristique…) détaillées sur les factures ; impression A4, A5 ou ticket de caisse 80 / 58 mm.",
        "date": "03/12/2026",
        "rubrique": "Facturation et impression",
    },
    {
        "lot": 3,
        "titre": "Paiement PawaPay et Centre de Messagerie WhatsApp",
        "description": "Paiement Mobile Money par la page sécurisée PawaPay (rappels et relecture), messagerie WhatsApp comme SAWALI : messages reçus, fenêtre de 24 h, modèles approuvés par Meta, accusés, envoi groupé.",
        "date": "02/12/2026",
        "rubrique": "Paiement en ligne",
    },
    {
        "lot": 2,
        "titre": "MongoDB, Francfort, vraies photos et règles du propriétaire",
        "description": "Données dans MongoDB (base hotel-sng), service à Francfort sans disque, photos libres de droits avec crédits, signal de présence à SAWALI, bandeau « nouvelle version » et page de confidentialité.",
        "date": "02/12/2026",
        "rubrique": "Établissement",
    },
    {
        "lot": 1,
        "titre": "Lancement de la gestion hôtelière",
        "description": "Chambres et appartements, réservations nuit / semaine / mois, factures et proforma, services de chambre, personnel, messagerie et tableau de bord.",
        "date": "02/12/2026",
        # Rubrique des Paramètres où se règle la nouveauté (jamais l'écran d'utilisation)
        "rubrique": "Établissement",
    },
]
