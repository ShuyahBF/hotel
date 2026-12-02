# Gestion hôtelière — chambres et appartements (meublés ou non)

Application web complète : site public (réservation et paiement en ligne, photos et détails des chambres),
portail du personnel (réservations, arrivées / départs, clients, factures et proforma, caisse, services de chambre,
personnel, **Centre de Messagerie** calqué sur SAWALI, tableau de bord) — séjours **à la nuit, à la semaine ou au mois**.
Charte graphique SAWALI (bleu nuit `#0E1F3D`, bleu électrique `#1E90FF`), interface 100 % française, montants en FCFA.

## Ce que fait l'application
| Domaine | Fonctions |
|---|---|
| **Page d'accueil** | Recherche par dates / type de séjour / personnes / meublé ; photos (galerie) et détails de chaque chambre ; réservation en ligne en 4 étapes ; paiement de l'acompte ; « Ma réservation » (consulter, payer, annuler) ; chat avec la réception |
| **Chambres** | Chambre ou appartement, meublé ou non, étage, capacité, 3 tarifs (nuit / semaine / mois), 40 commodités : ventilation (standard), climatisation, wifi, télévision nationale ou satellite, mini-bar, coffre-fort, piscine, navette aéroport… ; photos envoyées ou illustrations |
| **Réservations** | Contrôle de disponibilité (aucun chevauchement) et de capacité, plan des chambres, acompte, confirmation, annulation, absence |
| **Arrivées / départs** | Fiche de renseignements du client exigée à l'arrivée ; solde exigé au départ ; au départ, fiches de **ménage** et d'**inventaire du mini-bar** créées et affectées automatiquement |
| **Factures** | Proforma → facture (FAC-AAAA-NNNN), lignes hébergement + taxe de séjour + prestations, TVA, remise, acomptes rattachés, impression |
| **Services de chambre** | Ménage, repassage, mini-bar (avant / après / consommé), blanchisserie, room service, maintenance ; **chaque prestation porte le nom du personnel affecté** |
| **Personnel** | Comptes et rôles, planning hebdomadaire, pointage arrivée / départ, charge de travail |
| **Messagerie** | Contacts, conversations (coches envoyé / distribué / lu), modèles de messages, envoi groupé, transfert, blocage, groupes, pièces jointes, canaux d'équipe, chat visiteur du site |
| **Tableau de bord** | Occupation, ADR, RevPAR, revenus, encaissements, impayés, durée moyenne de séjour, annulations, nationalités, sources, top chambres… |

## Anonymisation des identités
Seuls le **super-administrateur**, l'**administrateur** et le **gérant** voient les vraies identités.
Pour tous les autres rôles (vendeur, caissier, comptable, réceptionniste, personnel d'étage…), **c'est le serveur** qui remplace les noms :
« Client C0042 », « Agent 7F3A », et masque téléphones, e-mails, pièces d'identité (même dans les messages, les factures et les statistiques ;
la recherche par nom est désactivée pour eux, sinon elle permettrait de deviner les identités).
L'administrateur peut élargir la liste des rôles autorisés dans *Paramètres → Identités visibles*.

## Photos
Les chambres de test portent de vraies photos libres de droits (Wikimedia Commons, licences CC BY / CC BY-SA, crédits affichés sous chaque photo et dans `backend/app/photos_demo/CREDITS.md`). Pour votre vrai hôtel, envoyez vos propres photos depuis *Chambres et appartements* : elles remplacent celles de démonstration.

## Données de test
Au tout premier démarrage, le site est rempli de données de démonstration (27 chambres et appartements, 84 clients, ~150 séjours, factures, paiements,
prestations, conversations, personnel de 15 comptes `@hotel-demo.test`). **Seul le super-administrateur** peut les générer ou les supprimer
(*Paramètres → Données de test*) ; la suppression ne touche jamais aux données réelles. Le mot de passe des comptes de test est tiré au hasard
à chaque génération et n'est affiché qu'une fois (à l'écran, et dans le journal du serveur au premier démarrage).

## Lancer en local (Windows, Mac ou Linux)
Prérequis : Python 3.11+ et Node.js 20+.
```bash
# 1) Le site
cd hotel-management/frontend
npm install
npm run build            # crée frontend/dist

# 2) Le serveur
cd ../backend
pip install -r requirements.txt
set HOTEL_SUPERADMIN_PASSWORD=ChoisissezUnMotDePasse2026     # Windows (Linux/Mac : export …)
python -m uvicorn app.main:app --port 8000
```
Ouvrir <http://localhost:8000> (site public) et <http://localhost:8000/connexion> (personnel).
Sans `HOTEL_SUPERADMIN_PASSWORD`, un mot de passe est généré et écrit **une seule fois** dans le journal du serveur.
Compte super-administrateur : `superadmin@hotel.local` (ou `HOTEL_SUPERADMIN_EMAIL`).
Développement du site avec rechargement : `npm run dev` (port 5173, appels /api redirigés vers le port 8000).

## Variables d'environnement (aucun secret dans le dépôt)
| Variable | Rôle |
|---|---|
| `MONGO_URL` | Adresse du cluster MongoDB (la même que SAWALI) — obligatoire |
| `DB_NAME` | Nom de la base (défaut `hotel-sng`) |
| `HOTEL_SECRET_KEY` | Clé de signature des sessions (sinon générée dans `backend/data/secret.key`) |
| `HOTEL_SUPERADMIN_PASSWORD` / `_EMAIL` | Super-administrateur créé au premier démarrage |
| `HOTEL_SEED_TEST` | `1` (défaut) = données de test au premier démarrage ; `0` = base vide |
| `HOTEL_DATA_DIR` | Dossier local (clé de signature de secours) ; les fichiers envoyés sont dans MongoDB |
| `HOTEL_PAIEMENT_FOURNISSEUR` | `simulation` (défaut) : **aucun argent n'est débité** |

## Déploiement Render
`render.yaml` + `Dockerfile` : un service web (site + serveur) (les données sont dans MongoDB). Saisir dans Render `MONGO_URL` (la même que SAWALI) et `HOTEL_SUPERADMIN_PASSWORD`
(secret). Aucun disque n'est nécessaire : les photos et pièces jointes sont gardées dans MongoDB (photos réduites à 1280 px, miniatures de 480 px pour les pages). À CHAQUE déploiement, mettre à jour `backend/lot.py`
(version, lot, date) et ajouter la carte correspondante dans `backend/nouveautes.py` (règles 1, 2 et 5 du propriétaire).

## Paiement en ligne (PawaPay) et WhatsApp
Voir *Paramètres → Paiement en ligne* et *Paramètres → WhatsApp* : variables à poser dans Render, adresses à coller dans PawaPay et Meta, et guide pas à pas. Variables : `HOTEL_PAIEMENT_FOURNISSEUR=pawapay`, `PAWAPAY_API_TOKEN`, `PAWAPAY_ENV`, `PAWAPAY_CALLBACK_SECRET`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `PUBLIC_BASE_URL`.

## Paiement en ligne (ancien texte)
Le fournisseur est une **simulation** (succès immédiat ; un numéro se terminant par `0000` simule un refus). Un vrai fournisseur (Orange Money,
Moov Money, Wave, PawaPay…) se branche dans une seule fonction : `_debiter` de `backend/app/routes/public.py`.

## À propos de la base de données (HFSQL)
Les données sont dans MongoDB (pymongo) ; les tests utilisent une base simulée en mémoire (mongomock). HFSQL (OLE DB `PCSoft.HFSQL`) n'est pas utilisable depuis un serveur
Linux hébergé ; si vous voulez un jour relire ces données depuis WinDev, exportez les collections MongoDB (mongoexport) ou utilisez un connecteur ODBC/REST.

## Tests
```bash
cd hotel-management/backend && python -m pytest        # 21 tests (MongoDB simulé en mémoire) : droits, anonymisation, réservation, arrivée / départ, facture, paiement, messagerie, données de test
```

## Structure
`backend/app/` : `db.py` (accès MongoDB), `routes/` (une API par domaine), `anonymisation.py`, `security.py` (rôles et droits), `tarifs.py` (prix, disponibilité),
`donnees_test.py`, `seed_base.py`, `serial.py`. `frontend/src/` : `pages/public/` (site), `pages/portail/` (personnel), `components/` (Modal, DataTable, Champs…), `lib/`.
