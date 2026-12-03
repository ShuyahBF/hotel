"""Lien de téléchargement STABLE de l'application Android « Hôtel Caisse » (terminal POS).

L'adresse /api/caisse.apk ne change jamais : elle renvoie vers la dernière version PUBLIÉE dans ShuyahStore.
Le terminal (navigateur ancien, Android 5.1) peut donc toujours réinstaller avec le même lien."""
import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import RedirectResponse

router = APIRouter(tags=["telechargement"])

BOUTIQUE = "https://shuyahstore-api.onrender.com"
PAQUET = "bf.shuyah.hotel.caisse"


@router.get("/api/caisse.apk")
def caisse_apk():
    """Redirige vers le fichier APK de la version courante (publiée) de l'application caisse."""
    try:
        r = httpx.get(f"{BOUTIQUE}/api/apps/{PAQUET}", timeout=15)
        r.raise_for_status()
        version = (r.json().get("app") or {}).get("version_courante") or {}
        vid = version.get("id")
    except Exception:
        raise HTTPException(502, "ShuyahStore ne répond pas : réessayez dans un instant.")
    if not vid:
        raise HTTPException(404, "Aucune version publiée de l'application caisse.")
    return RedirectResponse(f"{BOUTIQUE}/api/versions/{vid}/apk", status_code=302)
