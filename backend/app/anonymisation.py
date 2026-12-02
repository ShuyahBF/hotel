"""Anonymisation des identités.

Seuls le super-administrateur, l'administrateur et le gérant (et les rôles que l'administrateur ajoute
dans les Paramètres) voient les vraies identités du personnel et des clients. Pour tous les autres
(vendeurs, caissiers, comptables…), le serveur ne fait JAMAIS sortir le nom : il envoie un alias stable
(« Agent 7F3A », « Client C0042 ») et masque les coordonnées. Le contrôle est côté serveur, pas dans le site.
Les utilisateurs et les clients sont des dictionnaires (documents MongoDB).
"""
import hashlib

from . import config
from .security import voit_identites


def _empreinte(prefixe: str, ident: int) -> str:
    """Alias court et stable (même agent = même alias), non réversible sans la clé du serveur."""
    return hashlib.sha256(f"{prefixe}{ident}{config.SECRET_KEY}".encode()).hexdigest()[:4].upper()


def nom_personnel(u: dict | None, viewer: dict | None) -> str | None:
    """Nom du membre du personnel affecté à une prestation (alias pour les rôles non autorisés)."""
    if u is None:
        return None
    if voit_identites(viewer) or (viewer is not None and viewer["id"] == u["id"]):
        return f"{u.get('prenom', '')} {u['nom']}".strip()
    return f"Agent {_empreinte('agent', u['id'])}"


def nom_client(c: dict | None, viewer: dict | None) -> str | None:
    """Nom d'un client (code client pour les rôles non autorisés)."""
    if c is None:
        return None
    if voit_identites(viewer):
        return f"{c['nom'].upper()} {c.get('prenom', '')}".strip()
    return f"Client {c['code']}"


def masque(valeur: str | None, viewer: dict | None) -> str | None:
    """Coordonnée (téléphone, e-mail, pièce d'identité, adresse) masquée pour les rôles non autorisés."""
    if valeur in (None, ""):
        return valeur
    return valeur if voit_identites(viewer) else "••••••"
