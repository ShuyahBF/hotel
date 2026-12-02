"""Configuration des tests : base temporaire, limites désactivées, super-administrateur connu."""
import os
import tempfile

# Variables d'environnement posées AVANT l'import de l'application
_tmp = tempfile.mkdtemp(prefix="hotel-tests-")
os.environ["HOTEL_DATA_DIR"] = _tmp
os.environ["HOTEL_SANS_LIMITE"] = "1"
os.environ["HOTEL_SUPERADMIN_PASSWORD"] = "SuperTest2026"
os.environ["HOTEL_PRESENCE_SAWALI"] = "0"  # pas de signal réel pendant les tests
os.environ["HOTEL_SEED_TEST"] = "0"  # les tests génèrent eux-mêmes les données de test

import mongomock
import pytest
from fastapi.testclient import TestClient

from app import db as mongo
from app.main import app

# Base MongoDB simulée en mémoire : aucun serveur MongoDB nécessaire pour les tests
mongo.utiliser_base(mongomock.MongoClient()["hotel-sng-test"])


@pytest.fixture(scope="session")
def client():
    """Client HTTP de test (le démarrage crée les tables et le super-administrateur)."""
    with TestClient(app) as c:
        yield c


def connexion(client, email, mdp):
    """Ouvre une session et retourne les en-têtes d'autorisation."""
    r = client.post("/api/auth/connexion", json={"email": email, "mot_de_passe": mdp})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['jeton']}"}


@pytest.fixture(scope="session")
def super_h(client):
    return connexion(client, "superadmin@hotel.local", "SuperTest2026")
