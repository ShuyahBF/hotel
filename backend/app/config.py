"""Configuration du serveur : tout vient des variables d'environnement (aucun secret dans le dépôt)."""
import os
import secrets
from pathlib import Path

# Dossier des données (base SQLite par défaut, fichiers envoyés, clé de signature)
RACINE = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("HOTEL_DATA_DIR", RACINE / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR = DATA_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

# Base de données : SQLite en local ; PostgreSQL en production (DATABASE_URL fournie par Render)
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'hotel.db'}")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)


def _cle_signature() -> str:
    """Clé de signature des jetons : variable d'environnement, sinon fichier généré une seule fois."""
    cle = os.getenv("HOTEL_SECRET_KEY")
    if cle:
        return cle
    fichier = DATA_DIR / "secret.key"
    if fichier.exists():
        return fichier.read_text().strip()
    cle = secrets.token_urlsafe(48)
    fichier.write_text(cle)
    return cle


SECRET_KEY = _cle_signature()
# Durée de validité d'une session (heures)
SESSION_HEURES = int(os.getenv("HOTEL_SESSION_HEURES", "12"))
# Mot de passe du super-administrateur à la première création (sinon généré et écrit dans le journal du serveur)
SUPERADMIN_EMAIL = os.getenv("HOTEL_SUPERADMIN_EMAIL", "superadmin@hotel.local")
SUPERADMIN_PASSWORD = os.getenv("HOTEL_SUPERADMIN_PASSWORD", "")
# Données de test générées automatiquement à la toute première mise en route (1 = oui, 0 = non)
SEED_TEST_AU_DEMARRAGE = os.getenv("HOTEL_SEED_TEST", "1") == "1"
# Fournisseur de paiement en ligne : « simulation » (démonstration, aucun débit réel)
PAIEMENT_FOURNISSEUR = os.getenv("HOTEL_PAIEMENT_FOURNISSEUR", "simulation")
# Dossier du site (React compilé) servi par le serveur
FRONTEND_DIST = Path(os.getenv("HOTEL_FRONTEND_DIST", RACINE.parent / "frontend" / "dist"))
