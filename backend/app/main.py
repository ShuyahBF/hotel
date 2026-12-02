"""Point d'entrée du serveur : index MongoDB, données de base, routes, fichiers envoyés et site (React compilé)."""
import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db, donnees_test, seed_base
from .routes import (admin_test, auth, chambres, clients, factures, messagerie, paiements, parametres, personnel, public,
                     reservations, services, stats)

log = logging.getLogger("hotel")


@asynccontextmanager
async def cycle_de_vie(_: FastAPI):
    """Au démarrage : crée les index, les données de base et (première fois seulement) les données de test."""
    db.creer_index()
    seed_base.creer_base()
    if config.SEED_TEST_AU_DEMARRAGE and db.compter("chambres") == 0:
        mdp = "Demo" + secrets.token_urlsafe(7) + "5"
        donnees_test.generer(mdp)
        log.warning("=== Données de test générées. Mot de passe des comptes @hotel-demo.test : %s ===", mdp)
    yield


app = FastAPI(title="Gestion hôtelière", version="1.0", lifespan=cycle_de_vie)
for module in (auth, public, chambres, clients, reservations, factures, paiements, services, personnel, messagerie,
               stats, parametres, admin_test):
    app.include_router(module.router)

# Fichiers envoyés (photos, pièces jointes) : types contrôlés à l'envoi
app.mount("/uploads", StaticFiles(directory=config.UPLOADS_DIR), name="uploads")


# Compression gzip des réponses (JSON de l'API, fichiers du site) : 3 à 5 fois moins de données à transférer
app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def en_tetes_securite(request, call_next):
    """En-têtes de sécurité de base sur toutes les réponses, et cache navigateur du site compilé."""
    rep = await call_next(request)
    # Fichiers du dossier /assets : leur nom change à chaque compilation, le navigateur peut les garder 1 an
    if request.url.path.startswith("/assets/"):
        rep.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
    elif request.url.path.startswith("/uploads/"):
        rep.headers.setdefault("Cache-Control", "public, max-age=86400")
    rep.headers.setdefault("X-Content-Type-Options", "nosniff")
    rep.headers.setdefault("Referrer-Policy", "same-origin")
    rep.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    return rep


# Site React compilé (dossier frontend/dist) : toute adresse inconnue renvoie index.html (navigation interne)
if (config.FRONTEND_DIST / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{chemin:path}", include_in_schema=False)
    def site(chemin: str):
        if chemin.startswith("api/"):
            raise HTTPException(404, "Route inconnue.")
        fichier = (config.FRONTEND_DIST / chemin).resolve()
        if chemin and fichier.is_file() and config.FRONTEND_DIST.resolve() in fichier.parents:
            return FileResponse(fichier)
        return FileResponse(config.FRONTEND_DIST / "index.html")
