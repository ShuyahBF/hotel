"""Rejeu sans doublon (lot 9, travail hors connexion) : une action envoyée avec l'en-tête X-Cle-Idempotence n'est exécutée qu'UNE fois.
Le poste hors connexion garde ses actions dans une file ; au retour d'Internet il les rejoue, et une coupure en plein envoi ne
crée jamais de doublon : le serveur renvoie la réponse déjà enregistrée. La clé est propre à l'utilisateur (jeton lu sans recourir à la route)."""
import re

import jwt
from fastapi import Request, Response

from . import config, db

ENTETE = "x-cle-idempotence"
MOTIF_CLE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
METHODES = {"POST", "PUT", "DELETE", "PATCH"}


def _utilisateur(request: Request) -> str | None:
    """Identifiant de l'utilisateur d'après le jeton (sans lever d'erreur : la route fera son propre contrôle)."""
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    try:
        return jwt.decode(auth[7:], config.SECRET_KEY, algorithms=["HS256"]).get("sub")
    except jwt.PyJWTError:
        return None


async def middleware(request: Request, call_next):
    """Si la clé est déjà connue : renvoie la réponse enregistrée ; sinon exécute la route et garde sa réponse (succès seulement)."""
    cle = request.headers.get(ENTETE)
    if not cle or request.method not in METHODES or not request.url.path.startswith("/api/"):
        return await call_next(request)
    if not MOTIF_CLE.match(cle):
        return Response('{"detail":"Clé d\'idempotence invalide."}', status_code=400, media_type="application/json")
    uid = _utilisateur(request)
    if not uid:
        return await call_next(request)  # non connecté : la route répondra 401
    identifiant = f"{uid}:{cle}"
    deja = db.col("idempotence").find_one({"_id": identifiant})
    if deja:
        return Response(bytes(deja["corps"]), status_code=deja["statut"], media_type=deja.get("type", "application/json"), headers={"X-Rejeu": "1"})
    rep = await call_next(request)
    if rep.status_code < 400:  # un échec (ex. conflit) peut être corrigé puis rejoué : on ne le garde pas
        corps = b"".join([c async for c in rep.body_iterator])
        db.col("idempotence").replace_one({"_id": identifiant}, {"corps": corps, "statut": rep.status_code, "type": rep.media_type or "application/json",
                                                                  "cree_le": db.maintenant()}, upsert=True)
        return Response(corps, status_code=rep.status_code, headers={k: v for k, v in rep.headers.items() if k.lower() not in ("content-length", "content-type")},
                        media_type=rep.media_type)
    return rep
