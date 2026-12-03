"""Source unique de la version et du lot déployés (règles 1 et 2 du propriétaire).

Modifier ce fichier à CHAQUE déploiement : numéro de lot, libellé et date/heure.
Le site affiche « Version X · déployée le JJ/MM/AAAA HH:MM » (connexion + portail)
et, sur les pages d'administration, « Version X · Lot N · commit · déployée le … ».
"""

# Numéro de lot (incrémenté à chaque déploiement)
LOT = 7
# Libellé court du lot
LOT_LIBELLE = "WhatsApp via Liluvine (SAWALI), fiche de police et scan CNIB, enquêtes de satisfaction, menu du jour"
# Version = compteur de déploiements « 1.N »
VERSION = f"1.{LOT}"
# Date et heure du déploiement (heure du serveur, format JJ/MM/AAAA HH:MM)
DEPLOYE_LE = "03/12/2026 19:00"
