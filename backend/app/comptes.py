"""Comptes entreprise (City Ledger) : encours, vieillissement des créances et plafond de crédit.

Une entreprise reçoit les factures de séjours de ses clients (facturation différée) ; son ENCOURS est la somme des soldes de ses factures
émises ou partiellement payées. Le VIEILLISSEMENT range ces soldes par ancienneté depuis la date de la facture."""
from datetime import date

from fastapi import HTTPException

from . import db
from .serial import s_factures

TRANCHES = [("0_30", "0 à 30 jours", 0, 30), ("31_60", "31 à 60 jours", 31, 60), ("61_90", "61 à 90 jours", 61, 90), ("90_plus", "Plus de 90 jours", 91, 10_000)]


def factures_ouvertes(entreprise_ids: list[int], viewer: dict) -> list[dict]:
    """Factures émises ou partiellement payées de ces entreprises, avec leur solde (plus anciennes d'abord)."""
    if not entreprise_ids:
        return []
    liste = db.liste("factures", {"entreprise_id": {"$in": entreprise_ids}, "type": "facture", "statut": {"$in": ["emise", "partielle"]}},
                     [("date_emission", db.ASC), ("_id", db.ASC)])
    return [f for f in s_factures(liste, viewer) if f["solde"] > 0]


def encours_par_entreprise(entreprise_ids: list[int], viewer: dict) -> dict:
    """{entreprise_id: (encours, nombre de factures impayées)}."""
    res = {i: (0, 0) for i in entreprise_ids}
    for f in factures_ouvertes(entreprise_ids, viewer):
        e, n = res[f["entreprise_id"]]
        res[f["entreprise_id"]] = (e + f["solde"], n + 1)
    return res


def age_jours(date_emission: str, aujourdhui: date | None = None) -> int:
    """Ancienneté en jours d'une facture."""
    return ((aujourdhui or date.today()) - date.fromisoformat(date_emission[:10])).days


def vieillissement(factures: list[dict], delai_jours: int = 30) -> dict:
    """Soldes par tranche d'ancienneté + montant « en retard » (au-delà du délai de paiement accordé à l'entreprise)."""
    tranches = {cle: 0 for cle, *_ in TRANCHES}
    en_retard = 0
    for f in factures:
        a = age_jours(f["date_emission"])
        for cle, _, lo, hi in TRANCHES:
            if lo <= a <= hi:
                tranches[cle] += f["solde"]
                break
        if a > delai_jours:
            en_retard += f["solde"]
    return {"tranches": [{"cle": cle, "libelle": lib, "montant": tranches[cle]} for cle, lib, _, _ in TRANCHES],
            "total": sum(tranches.values()), "en_retard": en_retard}


def verifier_plafond(entreprise: dict, ajout: int, viewer: dict, forcer: bool = False) -> None:
    """Refuse (409) une facture qui ferait dépasser le plafond de crédit de l'entreprise (0 = illimité), sauf si `forcer` (direction)."""
    plafond = int(entreprise.get("plafond") or 0)
    if not plafond or forcer:
        return
    encours = encours_par_entreprise([entreprise["id"]], viewer)[entreprise["id"]][0]
    if encours + ajout > plafond:
        from . import automations  # import tardif : évite une dépendance circulaire
        automations.declencher("plafond_depasse", entreprise=entreprise["nom"], encours=encours + ajout, plafond=plafond)
        raise HTTPException(409, f"Plafond de crédit dépassé pour « {entreprise['nom']} » : encours {encours:,} + {ajout:,} > plafond {plafond:,} FCFA. "
                                 "La direction peut forcer.".replace(",", " "))
