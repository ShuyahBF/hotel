"""Photos libres de droits (Wikimedia Commons) rattachées aux chambres et appartements de TEST.

Les fichiers sont dans backend/app/photos_demo/ (avec index.json : auteur, licence, lien de la source). Ils sont copiés dans
MongoDB (collection `fichiers`, marqués is_test) et la chambre garde leurs crédits : la licence CC BY-SA impose de nommer
l'auteur et la licence, ce que la galerie affiche sous chaque photo. Les images ont été redimensionnées (1280 px)."""
import json
from pathlib import Path

from bson import Binary

from . import cache, db, fichiers

DOSSIER = Path(__file__).resolve().parent / "photos_demo"


def attacher_photos() -> int:
    """Associe les photos aux chambres de test qui n'en ont pas encore (une seule fois par chambre). Retourne le nombre de chambres traitées."""
    index = json.loads((DOSSIER / "index.json").read_text(encoding="utf-8"))
    traitees = 0
    for ch in db.liste("chambres", {"is_test": True, "photos_demo_posees": {"$ne": True}}):
        creds = index.get(ch["numero"])
        if not creds:
            continue
        urls, credits = [], []
        for c in creds:
            nom = "demo-" + c["fichier"]
            if not db.existe("fichiers", {"_id": nom}):
                contenu = (DOSSIER / c["fichier"]).read_bytes()
                db.col("fichiers").insert_one({
                    "_id": nom, "nom_origine": c["titre"][:160], "cree_le": db.maintenant(), "type_mime": "image/jpeg",
                    "contenu": Binary(contenu), "mini": Binary(fichiers._reduire(contenu, 480, 70)), "is_test": True})
            url = f"/uploads/{nom}"
            urls.append(url)
            credits.append({"url": url, "auteur": c["auteur"], "licence": c["licence"], "licence_url": c["licence_url"], "source": c["source"]})
        db.maj("chambres", ch["id"], {"photos": [*(ch.get("photos") or []), *urls], "credits_photos": credits, "photos_demo_posees": True})
        traitees += 1
    if traitees:
        cache.vider("public")
    return traitees
