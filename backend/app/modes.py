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
    # Lots 9 à 14 : modules à la carte (le super-administrateur les accorde selon la souscription)
    "hors_ligne": ("Travail hors connexion et synchronisation", 1),
    "restauration": ("Restauration et room service", 3),
    "blanchisserie": ("Blanchisserie et pressing", 3),
    "conferences": ("Salles de conférence", 3),
    "telephonie": ("Téléphone et communications", 3),
    "saisonnier": ("Tarifs saisonniers", 3),
}

# Module de droits (security.PERMS) → fonction qui doit être incluse dans l'offre
MODULE_FONCTION = {"entreprises": "entreprises", "automations": "automations", "vehicules": "vehicules", "navette": "navette", "change": "change", "restauration": "restauration", "blanchisserie": "blanchisserie", "conferences": "conferences", "telephonie": "telephonie", "saisonnier": "saisonnier"}


def mode() -> str:
    """Mode courant ; « business » par défaut (rien n'est retiré à un hôtel existant tant que le super-administrateur ne choisit pas)."""
    m = reglages.lire("mode_fonctionnement")
    return m if m in MODES else "business"


def niveau() -> int:
    return MODES[mode()][1]


def modules_accordes() -> list[str] | None:
    """Liste des modules cochés par le super-administrateur selon la souscription ; None = ceux du mode choisi."""
    m = reglages.lire("modules_accordes")
    return [f for f in m if f in FONCTIONS] if isinstance(m, list) else None


def autorise(fonction: str) -> bool:
    """La fonction est-elle accordée ? Une sélection du super-administrateur l'emporte sur le mode ; sinon le niveau du mode décide."""
    cochees = modules_accordes()
    if cochees is not None:
        return fonction in cochees
    return niveau() >= FONCTIONS[fonction][1]


def exiger_fonction(fonction: str) -> None:
    """Refuse (403) une fonction hors de l'offre, avec le mode nécessaire."""
    if not autorise(fonction):
        besoin = next(n for n, (_, niv) in MODES.items() if niv == FONCTIONS[fonction][1])
        raise HTTPException(403, f"« {FONCTIONS[fonction][0]} » n'est pas incluse dans le mode {MODES[mode()][0]} : elle demande le mode {MODES[besoin][0]}.")


def catalogue() -> dict:
    """État envoyé au site : mode courant, fonctions et si elles sont actives."""
    return {"mode": mode(), "libelle": MODES[mode()][0], "personnalise": modules_accordes() is not None,
            "modes": [{"cle": k, "libelle": v[0], "niveau": v[1]} for k, v in MODES.items()],
            "fonctions": {k: {"libelle": v[0], "actif": autorise(k), "mode_minimal": next(n for n, (_, niv) in MODES.items() if niv == v[1])} for k, v in FONCTIONS.items()}}
