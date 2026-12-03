"""Lot 14 — Tarifs saisonniers : règles de prix par période (haute saison, fêtes, événements, week-ends) et séjour minimum.
Une règle s'applique à chaque NUIT d'un séjour : par période (une fois, ou chaque année), éventuellement à certains jours de la semaine,
à certaines catégories / types de chambres ou à des chambres précises. Une seule règle joue par nuit (la plus prioritaire), jamais de cumul.
Le montant d'une réservation est figé à sa création : modifier une saison ne change jamais les séjours déjà enregistrés."""
from datetime import date, timedelta

from . import cache, db, modes


def regles() -> list[dict]:
    """Règles actives (mémorisées 20 s ; vidées à chaque modification)."""
    return cache.memo("saisons", 20, lambda: db.liste("regles_saison", {"actif": True}, [("_id", db.ASC)]))


def vider() -> None:
    cache.vider("saisons")


def _dans_periode(r: dict, d: date) -> bool:
    """La nuit `d` est-elle dans la période de la règle ? (bornes comprises ; période annuelle éventuellement à cheval sur le nouvel an)"""
    if r["annuel"]:
        md = f"{d.month:02d}-{d.day:02d}"
        return r["debut"] <= md <= r["fin"] if r["debut"] <= r["fin"] else (md >= r["debut"] or md <= r["fin"])
    return r["debut"] <= d.isoformat() <= r["fin"]


def s_applique(r: dict, ch: dict, d: date) -> bool:
    """La règle concerne-t-elle cette chambre cette nuit-là ?"""
    if not _dans_periode(r, d):
        return False
    if r.get("jours_semaine") and d.weekday() not in r["jours_semaine"]:
        return False
    if r.get("chambre_ids") and ch["id"] not in r["chambre_ids"]:
        return False
    if r.get("types") and ch.get("type") not in r["types"]:
        return False
    if r.get("categories") and ch.get("categorie") not in r["categories"]:
        return False
    return True


def regle_du_jour(ch: dict, d: date) -> dict | None:
    """Règle retenue pour la nuit : la plus prioritaire, à égalité la plus récente."""
    cand = [r for r in regles() if s_applique(r, ch, d)]
    return max(cand, key=lambda r: (r.get("priorite", 0), r["id"])) if cand else None


def _arrondi5(x: float) -> int:
    """Arrondi au multiple de 5 FCFA (plus petite pièce)."""
    return int(round(x / 5.0)) * 5


def prix_nuit(ch: dict, d: date) -> tuple[int, dict | None]:
    """(prix de la nuit, règle appliquée) : tarif de base de la chambre modifié par la règle de la nuit."""
    base = ch["tarif_nuit"]
    r = regle_du_jour(ch, d) if modes.autorise("saisonnier") else None
    if not r:
        return base, None
    prix = _arrondi5(base * (100 + r["valeur"]) / 100) if r["mode"] == "pourcentage" else r["valeur"]
    return max(0, prix), r


def prix_nuits(ch: dict, arrivee: date, depart: date) -> list[tuple[date, int, dict | None]]:
    return [(arrivee + timedelta(days=i), *prix_nuit(ch, arrivee + timedelta(days=i))) for i in range((depart - arrivee).days)]


def coefficient(ch: dict, arrivee: date, depart: date) -> float:
    """Rapport (prix saisonniers / prix de base) sur les nuits du séjour : sert à ajuster les forfaits semaine et mois."""
    nuits = prix_nuits(ch, arrivee, depart)
    base = ch["tarif_nuit"] * len(nuits)
    return sum(p for _, p, _ in nuits) / base if base and nuits else 1.0


def sejour_minimum(ch: dict, arrivee: date) -> tuple[int, dict | None]:
    """(nombre de nuits minimum, règle) pour une ARRIVÉE à cette date (usage hôtelier : la règle de la nuit d'arrivée décide)."""
    if not modes.autorise("saisonnier"):
        return 0, None
    r = regle_du_jour(ch, arrivee)
    return ((r.get("sejour_min") or 0), r) if r else (0, None)
