"""Mode de fonctionnement de l'hôtel (réglé par le super-administrateur) : Basic, PRO ou Business.

 - Basic    : le socle (chambres, réservations, factures, caisse, services, personnel, messagerie interne, rapports).
 - PRO      : Basic + WhatsApp + paiement PawaPay + automations + code TV de la chambre.
 - Business : PRO + comptes sociétés (City Ledger), puis location de véhicules, navette aéroport, opérations de change…
Chaque fonction a un niveau minimal ; une fonction hors de l'offre est refusée par le serveur (403) et masquée dans le menu."""
from fastapi import HTTPException

from . import reglages

MODES = {"basic": ("Basic", 1), "pro": ("PRO", 2), "business": ("Business", 3)}

# Fonction → (libellé, niveau minimal)
FONCTIONS = {
    "whatsapp": ("Messagerie WhatsApp", 2),
    "pawapay": ("Paiement en ligne PawaPay", 2),
    "automations": ("Automations (notifications WhatsApp au responsable)", 2),
    "tv": ("Compte en temps réel sur le téléviseur de la chambre", 2),
    "entreprises": ("Comptes sociétés (City Ledger)", 3),
    "vehicules": ("Location de véhicules", 3),
    "navette": ("Navette aéroport", 3),
    "change": ("Opérations de change", 3),
}

# Module de droits (security.PERMS) → fonction qui doit être incluse dans l'offre
MODULE_FONCTION = {"entreprises": "entreprises", "automations": "automations", "vehicules": "vehicules", "navette": "navette", "change": "change"}


def mode() -> str:
    """Mode courant ; « business » par défaut (rien n'est retiré à un hôtel existant tant que le super-administrateur ne choisit pas)."""
    m = reglages.lire("mode_fonctionnement")
    return m if m in MODES else "business"


def niveau() -> int:
    return MODES[mode()][1]


def autorise(fonction: str) -> bool:
    """La fonction est-elle incluse dans le mode courant ?"""
    return niveau() >= FONCTIONS[fonction][1]


def exiger_fonction(fonction: str) -> None:
    """Refuse (403) une fonction hors de l'offre, avec le mode nécessaire."""
    if not autorise(fonction):
        besoin = next(n for n, (_, niv) in MODES.items() if niv == FONCTIONS[fonction][1])
        raise HTTPException(403, f"« {FONCTIONS[fonction][0]} » n'est pas incluse dans le mode {MODES[mode()][0]} : elle demande le mode {MODES[besoin][0]}.")


def catalogue() -> dict:
    """État envoyé au site : mode courant, fonctions et si elles sont actives."""
    return {"mode": mode(), "libelle": MODES[mode()][0],
            "modes": [{"cle": k, "libelle": v[0], "niveau": v[1]} for k, v in MODES.items()],
            "fonctions": {k: {"libelle": v[0], "actif": autorise(k), "mode_minimal": next(n for n, (_, niv) in MODES.items() if niv == v[1])} for k, v in FONCTIONS.items()}}
