"""Envoi de fichiers (photos de chambres, pièces jointes de la messagerie) : types et taille contrôlés.

Les fichiers sont gardés DANS MONGODB (collection `fichiers`) : aucun disque n'est nécessaire sur Render et rien n'est perdu
à un redéploiement. Les photos sont RÉDUITES à l'envoi (1280 px au plus, JPEG allégé) et une miniature de 480 px est créée :
les pages chargent la miniature, la grande image n'est téléchargée que dans la galerie (connexions lentes)."""
import io
import secrets
from pathlib import Path

from bson import Binary
from fastapi import HTTPException, UploadFile

from . import db

# Extensions autorisées par catégorie (le SVG est refusé : il peut contenir du code)
IMAGES = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
DOCUMENTS = {".pdf"}
AUDIO = {".mp3", ".m4a", ".ogg", ".wav", ".webm"}
TAILLE_MAX = 12 * 1024 * 1024  # 12 Mo (un document MongoDB ne dépasse pas 16 Mo)
TYPES_MIME = {".jpg": "image/jpeg", ".pdf": "application/pdf", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg",
              ".wav": "audio/wav", ".webm": "audio/webm"}

# Signatures de début de fichier : on vérifie le contenu réel, pas seulement l'extension
_SIGNATURES = {
    ".jpg": [b"\xff\xd8\xff"], ".jpeg": [b"\xff\xd8\xff"], ".png": [b"\x89PNG"], ".gif": [b"GIF8"],
    ".webp": [b"RIFF"], ".pdf": [b"%PDF"],
}


def _reduire(contenu: bytes, cote: int, qualite: int) -> bytes:
    """Image → JPEG dont le grand côté fait `cote` pixels au plus (fond blanc pour les images transparentes)."""
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(contenu)))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        fond = Image.new("RGB", im.size, (255, 255, 255))
        fond.paste(im, mask=im.split()[-1])
        im = fond
    else:
        im = im.convert("RGB")
    im.thumbnail((cote, cote))
    sortie = io.BytesIO()
    im.save(sortie, "JPEG", quality=qualite, optimize=True, progressive=True)
    return sortie.getvalue()


async def enregistrer(fichier: UploadFile, autorises: set[str]) -> dict:
    """Enregistre le fichier sous un nom aléatoire dans MongoDB et retourne son URL, son type et son nom d'origine."""
    ext = Path(fichier.filename or "").suffix.lower()
    if ext not in autorises:
        raise HTTPException(400, f"Type de fichier non autorisé ({', '.join(sorted(autorises))}).")
    contenu = await fichier.read(TAILLE_MAX + 1)
    if len(contenu) > TAILLE_MAX:
        raise HTTPException(413, "Fichier trop volumineux (12 Mo au plus).")
    sigs = _SIGNATURES.get(ext)
    if sigs and not any(contenu.startswith(s) for s in sigs):
        raise HTTPException(400, "Le contenu du fichier ne correspond pas à son type.")
    genre = "image" if ext in IMAGES else "document" if ext in DOCUMENTS else "audio"
    doc = {"nom_origine": (fichier.filename or "fichier")[:160], "cree_le": db.maintenant()}
    if genre == "image":
        try:
            doc["contenu"] = Binary(_reduire(contenu, 1280, 78))
            doc["mini"] = Binary(_reduire(contenu, 480, 70))
        except Exception:
            raise HTTPException(400, "Image illisible ou corrompue.")
        doc["type_mime"], ext = "image/jpeg", ".jpg"
    else:
        doc["contenu"] = Binary(contenu)
        doc["type_mime"] = TYPES_MIME.get(ext, "application/octet-stream")
    nom = f"{secrets.token_hex(12)}{ext}"
    db.col("fichiers").insert_one({"_id": nom, **doc})
    return {"url": f"/uploads/{nom}", "type": genre, "nom": doc["nom_origine"]}


def supprimer(url: str) -> None:
    """Supprime un fichier envoyé (par son URL « /uploads/nom »)."""
    if url.startswith("/uploads/"):
        db.col("fichiers").delete_one({"_id": url[len("/uploads/"):]})
