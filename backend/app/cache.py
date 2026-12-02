"""Mini-cache en mémoire à durée de vie courte : évite de relire MongoDB (base distante) à chaque visite de la page d'accueil.

Un seul serveur tourne : toute modification invalide le cache correspondant (voir `vider`)."""
import time

_valeurs: dict = {}


def memo(cle: str, duree: float, calcul):
    """Retourne la valeur mémorisée pour `cle` si elle a moins de `duree` secondes, sinon la recalcule avec `calcul()`."""
    now = time.monotonic()
    v = _valeurs.get(cle)
    if v and now - v[0] < duree:
        return v[1]
    res = calcul()
    _valeurs[cle] = (now, res)
    return res


def vider(prefixe: str = "") -> None:
    """Oublie les valeurs mémorisées dont la clé commence par `prefixe` (tout si vide)."""
    for k in [k for k in _valeurs if k.startswith(prefixe)]:
        _valeurs.pop(k, None)
