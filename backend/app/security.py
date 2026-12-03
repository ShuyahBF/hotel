"""Authentification (mots de passe, jetons) et droits d'accès par rôle."""
import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timedelta

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from . import config
from . import db as mongo

# ------------------------------------------------------------------ rôles
ROLES = {
    "super_admin": "Super-Administrateur",
    "admin": "Administrateur",
    "gerant": "Gérant",
    "receptionniste": "Réceptionniste",
    "vendeur": "Vendeur",
    "caissier": "Caissier",
    "comptable": "Comptable",
    "gouvernante": "Gouvernante",
    "agent_etage": "Agent d'étage",
    "maintenance": "Technicien de maintenance",
    "cuisinier": "Cuisinier",
    "serveur": "Serveur",
    "agent_pressing": "Agent de pressing",
}

# Seuls ces rôles voient les identités (noms du personnel et des clients).
# Les autres voient des identités anonymisées. L'administrateur peut élargir cette liste dans les Paramètres.
IDENTITES_PAR_DEFAUT = ["super_admin", "admin", "gerant"]
ROLES_IDENTITES: set[str] = set(IDENTITES_PAR_DEFAUT)

TOUS = list(ROLES)
DIRECTION = ["super_admin", "admin", "gerant"]

# Droits par module : qui peut LIRE et qui peut ÉCRIRE
PERMS: dict[str, dict[str, list[str]]] = {
    "tableau_bord": {"lecture": TOUS, "ecriture": []},
    "chambres": {"lecture": TOUS, "ecriture": DIRECTION},
    "reservations": {
        "lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable", "gouvernante"],
        "ecriture": DIRECTION + ["receptionniste", "vendeur"],
    },
    "clients": {
        "lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable"],
        "ecriture": DIRECTION + ["receptionniste", "vendeur"],
    },
    "factures": {
        "lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable"],
        "ecriture": DIRECTION + ["receptionniste", "caissier", "comptable"],
    },
    "paiements": {
        "lecture": DIRECTION + ["receptionniste", "caissier", "comptable"],
        "ecriture": DIRECTION + ["receptionniste", "caissier"],
    },
    "services": {
        "lecture": TOUS,
        "ecriture": DIRECTION + ["receptionniste", "gouvernante", "agent_etage", "maintenance"],
    },
    "personnel": {"lecture": DIRECTION + ["gouvernante"], "ecriture": DIRECTION},
    # Comptes entreprise (City Ledger) : facturation différée ; l'encaissement est réservé à la direction, la caisse et la comptabilité (contrôlé dans la route)
    "entreprises": {"lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable"],
                    "ecriture": DIRECTION + ["comptable", "receptionniste", "vendeur"]},
    # Modules Business (lot 8)
    "vehicules": {"lecture": DIRECTION + ["receptionniste", "vendeur", "caissier"], "ecriture": DIRECTION + ["receptionniste", "vendeur"]},
    "navette": {"lecture": DIRECTION + ["receptionniste", "vendeur", "agent_etage"], "ecriture": DIRECTION + ["receptionniste"]},
    "change": {"lecture": DIRECTION + ["caissier", "comptable"], "ecriture": DIRECTION + ["caissier"]},
    "restauration": {"lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable", "cuisinier", "serveur"],
                     "ecriture": DIRECTION + ["receptionniste", "vendeur", "caissier", "cuisinier", "serveur"]},
    "blanchisserie": {"lecture": DIRECTION + ["receptionniste", "gouvernante", "caissier", "agent_etage", "agent_pressing"],
                      "ecriture": DIRECTION + ["receptionniste", "gouvernante", "caissier", "agent_pressing"]},
    "conferences": {"lecture": DIRECTION + ["receptionniste", "vendeur", "caissier", "comptable", "gouvernante"],
                    "ecriture": DIRECTION + ["receptionniste", "vendeur"]},
    "telephonie": {"lecture": DIRECTION + ["receptionniste", "caissier", "comptable"], "ecriture": DIRECTION + ["receptionniste", "caissier"]},
    "saisonnier": {"lecture": DIRECTION + ["receptionniste", "vendeur", "comptable"], "ecriture": DIRECTION},
    "terminaux": {"lecture": DIRECTION, "ecriture": DIRECTION},
    # Rapports : chaque rapport précise lui-même les rôles autorisés (routes/rapports.py)
    "satisfaction": {"lecture": DIRECTION + ["receptionniste", "gouvernante"], "ecriture": DIRECTION + ["receptionniste"]},
    "menu": {"lecture": DIRECTION + ["receptionniste", "vendeur", "caissier"], "ecriture": DIRECTION + ["receptionniste", "vendeur"]},
    "automations": {"lecture": DIRECTION, "ecriture": DIRECTION},
    "rapports": {"lecture": DIRECTION + ["comptable", "caissier", "receptionniste", "gouvernante"], "ecriture": []},
    "messagerie": {"lecture": TOUS, "ecriture": TOUS},
    "utilisateurs": {"lecture": DIRECTION, "ecriture": ["super_admin", "admin"]},
    "parametres": {"lecture": TOUS, "ecriture": ["super_admin", "admin"]},
    "donnees_test": {"lecture": ["super_admin"], "ecriture": ["super_admin"]},
}


def voit_identites(user: dict | None) -> bool:
    """Vrai si l'utilisateur peut voir les vraies identités (sinon : identités anonymisées)."""
    return bool(user and user["role"] in ROLES_IDENTITES)


def droits_de(role: str) -> dict[str, dict[str, bool]]:
    """Droits d'un rôle, envoyés au site pour adapter les menus."""
    from . import modes  # import tardif : évite une dépendance circulaire
    # Un module dont la fonction n'est pas incluse dans le mode de l'hôtel (Basic / PRO / Business) n'apparaît plus dans les menus
    hors_offre = {m for m, f in modes.MODULE_FONCTION.items() if not modes.autorise(f)}
    return {m: {"lecture": role in p["lecture"] and m not in hors_offre, "ecriture": role in p["ecriture"] and m not in hors_offre}
            for m, p in PERMS.items()}


# ------------------------------------------------------------------ mots de passe
_ITERATIONS = 200_000


def hacher(mot_de_passe: str) -> str:
    """Hachage PBKDF2-SHA256 avec sel aléatoire : jamais de mot de passe en clair en base."""
    sel = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode(), sel.encode(), _ITERATIONS).hex()
    return f"pbkdf2${_ITERATIONS}${sel}${h}"


def verifier(mot_de_passe: str, enregistre: str) -> bool:
    """Compare un mot de passe saisi au hachage enregistré (comparaison à temps constant)."""
    try:
        _, it, sel, h = enregistre.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode(), sel.encode(), int(it)).hex()
        return hmac.compare_digest(calc, h)
    except Exception:
        return False


def mot_de_passe_valide(mdp: str) -> str | None:
    """Règles minimales d'un mot de passe : retourne un message d'erreur ou None."""
    if len(mdp) < 8:
        return "Le mot de passe doit contenir au moins 8 caractères."
    if mdp.lower() == mdp or mdp.upper() == mdp or not any(c.isdigit() for c in mdp):
        return "Le mot de passe doit mélanger majuscules, minuscules et chiffres."
    return None


# ------------------------------------------------------------------ jetons de session
def creer_jeton(user: dict) -> str:
    """Jeton signé (JWT HS256) valable SESSION_HEURES heures."""
    exp = datetime.utcnow() + timedelta(hours=config.SESSION_HEURES)
    return jwt.encode({"sub": str(user["id"]), "role": user["role"], "exp": exp}, config.SECRET_KEY, algorithm="HS256")


_bearer = HTTPBearer(auto_error=False)


def utilisateur_courant(cred: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict:
    """Dépendance : retourne l'utilisateur connecté ou répond 401."""
    if not cred:
        raise HTTPException(401, "Connexion requise.")
    try:
        data = jwt.decode(cred.credentials, config.SECRET_KEY, algorithms=["HS256"])
        user = mongo.get("utilisateurs", int(data["sub"]))
    except Exception:
        raise HTTPException(401, "Session expirée : reconnectez-vous.")
    if not user or not user.get("actif"):
        raise HTTPException(401, "Compte désactivé ou introuvable.")
    return user


def exiger(module: str, ecriture: bool = False):
    """Fabrique une dépendance qui vérifie le droit de lecture (ou d'écriture) sur un module."""
    cle = "ecriture" if ecriture else "lecture"

    def _verif(user: dict = Depends(utilisateur_courant)) -> dict:
        if user["role"] not in PERMS[module][cle]:
            raise HTTPException(403, "Votre rôle n'a pas accès à cette fonction.")
        from . import modes  # import tardif : évite une dépendance circulaire
        if module in modes.MODULE_FONCTION:
            modes.exiger_fonction(modes.MODULE_FONCTION[module])  # fonction hors de l'offre : refusée
        return user

    return _verif


# ------------------------------------------------------------------ limitation des tentatives
_tentatives: dict[str, list[float]] = {}


def limiter(request: Request, cle: str, maxi: int = 8, fenetre: int = 600) -> None:
    """Limite simple en mémoire : au plus `maxi` appels par `fenetre` secondes pour (adresse IP, clé)."""
    if os.getenv("HOTEL_SANS_LIMITE") == "1":  # désactivé dans les tests automatiques
        return
    ip = request.client.host if request.client else "?"
    k = f"{ip}|{cle}"
    now = time.time()
    liste = [t for t in _tentatives.get(k, []) if now - t < fenetre]
    if len(liste) >= maxi:
        raise HTTPException(429, "Trop de tentatives. Patientez quelques minutes avant de réessayer.")
    liste.append(now)
    _tentatives[k] = liste
