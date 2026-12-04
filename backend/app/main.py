"""Point d'entrée du serveur : index MongoDB, données de base, routes, fichiers envoyés et site (React compilé)."""
import asyncio
import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from . import config, db, donnees_test, photos_demo, presence, seed_base
from . import idempotence
from .routes import (admin_test, auth, automations, business, pressing, salles, telephonie, saisonnier, telechargement, terminaux, sms_paiements, nfc, restauration, enquetes, menus, police, tv, chambres, clients, entreprises, factures, integrations, messagerie, paiements, parametres, personnel, public,
                     rapports, reservations, services, stats, webhooks, caisse, acces)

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
    donnees_test.attacher_entreprises()  # entreprises fictives pour une base de test créée avant le lot 5 (sans effet sinon)
    photos_demo.attacher_photos()  # photos des chambres de test déjà créées (une seule fois par chambre)
    tache = asyncio.create_task(presence.boucle())  # signal de présence à SAWALI (règle 4), en arrière-plan
    yield
    tache.cancel()


app = FastAPI(title="Gestion hôtelière", version="1.0", lifespan=cycle_de_vie)
for module in (auth, public, chambres, clients, reservations, factures, paiements, services, personnel, messagerie,
               stats, parametres, admin_test, webhooks, integrations, entreprises, rapports, automations, tv, police, enquetes, menus, business, restauration, pressing, salles, telephonie, saisonnier, telechargement, terminaux, sms_paiements, nfc, caisse, acces):
    app.include_router(module.router)

@app.get("/uploads/{nom}", include_in_schema=False)
def fichier_envoye(nom: str, v: str = ""):
    """Fichier envoyé (photo, pièce jointe) lu dans MongoDB. `?v=mini` = miniature légère des photos.
    Les noms sont aléatoires et ne changent jamais : le navigateur garde le fichier un an."""
    doc = db.col("fichiers").find_one({"_id": nom})
    if not doc:
        raise HTTPException(404, "Fichier introuvable.")
    contenu = doc.get("mini") if v == "mini" and doc.get("mini") else doc["contenu"]
    return Response(bytes(contenu), media_type=doc.get("type_mime", "application/octet-stream"),
                    headers={"Cache-Control": "public, max-age=31536000, immutable",
                             "Content-Disposition": f'inline; filename="{nom}"'})


# Compression gzip des réponses (JSON de l'API, fichiers du site) : 3 à 5 fois moins de données à transférer
app.add_middleware(GZipMiddleware, minimum_size=500)
app.middleware("http")(terminaux.middleware)  # terminal désactivé refusé partout (lot 17)
app.middleware("http")(idempotence.middleware)  # rejeu sans doublon des actions faites hors connexion (lot 9)


@app.middleware("http")
async def en_tetes_securite(request, call_next):
    """En-têtes de sécurité de base sur toutes les réponses, et cache navigateur du site compilé."""
    rep = await call_next(request)
    # Fichiers du dossier /assets : leur nom change à chaque compilation, le navigateur peut les garder 1 an
    if request.url.path.startswith("/assets/"):
        rep.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")

    rep.headers.setdefault("X-Content-Type-Options", "nosniff")
    rep.headers.setdefault("Referrer-Policy", "same-origin")
    rep.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    return rep


# Le manifeste de l'application installable (PWA) doit être servi avec son type officiel
import mimetypes  # noqa: E402
mimetypes.add_type("application/manifest+json", ".webmanifest")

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
