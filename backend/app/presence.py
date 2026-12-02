"""Signal de présence auprès de SAWALI (règle 4 du propriétaire).

Toute plateforme déployée déclare sa présence : POST https://api.sawalismartsystems.com/api/presence-logiciel au démarrage puis toutes
les 5 minutes. Envoi en arrière-plan, JAMAIS bloquant ; aucune donnée de client ni secret dans le signal. Désactivable (HOTEL_PRESENCE_SAWALI=0)."""
import asyncio
import json
import logging
import os
import platform
import socket
import urllib.request
from datetime import datetime

import lot

log = logging.getLogger("hotel")
URL_DEFAUT = "https://api.sawalismartsystems.com/api/presence-logiciel"
INTERVALLE = 300  # 5 minutes
DEMARRE_LE = datetime.utcnow().isoformat()


def corps_signal() -> dict:
    """Contenu du signal : application, version, date de déploiement, machine (seuls application, version et machine sont obligatoires)."""
    return {
        "application": "Hôtel — gestion hôtelière (hotel-sng)", "version": lot.VERSION, "deploye_le": lot.DEPLOYE_LE,
        "machine": socket.gethostname(), "utilisateur": "service web", "site": os.getenv("RENDER_SERVICE_NAME", "hotel-sng"),
        "systeme": f"{platform.system()} {platform.release()}", "demarre_le": DEMARRE_LE,
    }


def envoyer() -> bool:
    """Envoie le signal (appel bloquant exécuté dans un thread) ; retourne False en cas d'échec, sans jamais lever d'erreur."""
    url = os.getenv("HOTEL_PRESENCE_URL", URL_DEFAUT)
    entetes = {"Content-Type": "application/json"}
    cle = os.getenv("LOOIS_SUPPORT_CLE")  # clé facultative du support (poste « vérifié »)
    if cle:
        entetes["X-Cle-Loois"] = cle
    try:
        req = urllib.request.Request(url, data=json.dumps(corps_signal()).encode(), headers=entetes, method="POST")
        with urllib.request.urlopen(req, timeout=8) as rep:
            return 200 <= rep.status < 300
    except Exception as e:  # le signal ne doit jamais gêner le site
        log.info("Signal de présence SAWALI non envoyé : %s", e)
        return False


async def boucle() -> None:
    """Tâche de fond : un signal au démarrage puis toutes les 5 minutes (sans bloquer le serveur)."""
    if os.getenv("HOTEL_PRESENCE_SAWALI", "1") != "1":
        return
    while True:
        await asyncio.to_thread(envoyer)
        await asyncio.sleep(INTERVALLE)
