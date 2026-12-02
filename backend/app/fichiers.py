"""Envoi de fichiers (photos de chambres, pièces jointes de la messagerie) : types et taille contrôlés."""
import secrets
from pathlib import Path

from fastapi import HTTPException, UploadFile

from .config import UPLOADS_DIR

# Extensions autorisées par catégorie (le SVG est refusé : il peut contenir du code)
IMAGES = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
DOCUMENTS = {".pdf"}
AUDIO = {".mp3", ".m4a", ".ogg", ".wav", ".webm"}
TAILLE_MAX = 16 * 1024 * 1024  # 16 Mo

# Signatures de début de fichier : on vérifie le contenu réel, pas seulement l'extension
_SIGNATURES = {
    ".jpg": [b"\xff\xd8\xff"], ".jpeg": [b"\xff\xd8\xff"], ".png": [b"\x89PNG"], ".gif": [b"GIF8"],
    ".webp": [b"RIFF"], ".pdf": [b"%PDF"],
}


async def enregistrer(fichier: UploadFile, autorises: set[str]) -> dict:
    """Enregistre le fichier sous un nom aléatoire et retourne son URL, son type et son nom d'origine."""
    ext = Path(fichier.filename or "").suffix.lower()
    if ext not in autorises:
        raise HTTPException(400, f"Type de fichier non autorisé ({', '.join(sorted(autorises))}).")
    contenu = await fichier.read(TAILLE_MAX + 1)
    if len(contenu) > TAILLE_MAX:
        raise HTTPException(413, "Fichier trop volumineux (16 Mo au plus).")
    sigs = _SIGNATURES.get(ext)
    if sigs and not any(contenu.startswith(s) for s in sigs):
        raise HTTPException(400, "Le contenu du fichier ne correspond pas à son type.")
    nom = f"{secrets.token_hex(12)}{ext}"
    (UPLOADS_DIR / nom).write_bytes(contenu)
    genre = "image" if ext in IMAGES else "document" if ext in DOCUMENTS else "audio"
    return {"url": f"/uploads/{nom}", "type": genre, "nom": (fichier.filename or nom)[:160]}
