"""Lot 14 — Gestion des tarifs saisonniers (module « saisonnier ») : règles, calendrier des prix, simulateur de séjour."""
import re
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, saisons, tarifs
from ..security import exiger
from .auth import audit

router = APIRouter(prefix="/api", tags=["saisonnier"])

JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]


class RegleIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    couleur: str = Field("#F59E0B", pattern=r"^#[0-9A-Fa-f]{6}$")
    annuel: bool = False                       # vrai : chaque année aux mêmes jours (début / fin au format MM-JJ) ; faux : dates ISO AAAA-MM-JJ
    debut: str
    fin: str
    mode: str = "pourcentage"                  # « pourcentage » (+ majoration, − remise) ou « fixe » (prix de la nuit en FCFA)
    valeur: int = Field(ge=-90, le=100_000_000)
    jours_semaine: list[int] = []              # 0 = lundi … 6 = dimanche (vide = tous les jours)
    types: list[str] = []                      # chambre, appartement (vide = tous)
    categories: list[str] = []                 # Standard, Suite… (vide = toutes)
    chambre_ids: list[int] = []                # chambres précises (vide = toutes)
    sejour_min: int = Field(0, ge=0, le=60)    # nuits minimum pour une arrivée pendant la période
    priorite: int = Field(0, ge=0, le=100)     # la plus haute l'emporte quand plusieurs périodes se recouvrent
    actif: bool = True


def _valider(c: RegleIn) -> None:
    if c.mode not in ("pourcentage", "fixe"):
        raise HTTPException(400, "Mode : pourcentage ou fixe.")
    if c.mode == "pourcentage" and c.valeur > 300:
        raise HTTPException(400, "Une majoration ne peut pas dépasser 300 %.")
    if c.mode == "fixe" and c.valeur < 0:
        raise HTTPException(400, "Un prix fixe ne peut pas être négatif.")
    motif = r"^\d{2}-\d{2}$" if c.annuel else r"^\d{4}-\d{2}-\d{2}$"
    if not (re.match(motif, c.debut) and re.match(motif, c.fin)):
        raise HTTPException(400, "Dates : MM-JJ pour une période annuelle, AAAA-MM-JJ sinon.")
    try:
        for x in (c.debut, c.fin):
            date.fromisoformat(f"2024-{x}" if c.annuel else x)  # 2024 est bissextile : accepte le 29 février
    except ValueError:
        raise HTTPException(400, "Date invalide.") from None
    if not c.annuel and c.fin < c.debut:
        raise HTTPException(400, "La fin précède le début.")
    if any(not 0 <= j <= 6 for j in c.jours_semaine):
        raise HTTPException(400, "Jour de la semaine invalide (0 à 6).")


@router.get("/tarifs/regles")
def liste(u: dict = Depends(exiger("saisonnier"))):
    cats = sorted({c.get("categorie") for c in db.liste("chambres") if c.get("categorie")})
    return {"jours": JOURS, "categories": cats, "regles": db.liste("regles_saison", None, [("priorite", db.DESC), ("_id", db.ASC)])}


@router.post("/tarifs/regles")
def creer(corps: RegleIn, u: dict = Depends(exiger("saisonnier", True))):
    _valider(corps)
    r = db.inserer("regles_saison", {**corps.model_dump(), "cree_le": db.maintenant(), "cree_par_id": u["id"]})
    saisons.vider()
    audit(u["id"], "regle_saison_creee", corps.nom)
    return r


@router.put("/tarifs/regles/{rid}")
def modifier(rid: int, corps: RegleIn, u: dict = Depends(exiger("saisonnier", True))):
    if not db.get("regles_saison", rid):
        raise HTTPException(404, "Règle introuvable.")
    _valider(corps)
    db.maj("regles_saison", rid, corps.model_dump())
    saisons.vider()
    return db.get("regles_saison", rid)


@router.delete("/tarifs/regles/{rid}")
def supprimer(rid: int, u: dict = Depends(exiger("saisonnier", True))):
    db.supprimer("regles_saison", {"_id": rid})
    saisons.vider()
    audit(u["id"], "regle_saison_supprimee", str(rid))
    return {"supprime": True}


def _chambre(cid: int) -> dict:
    ch = db.get("chambres", cid)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    return ch


@router.get("/tarifs/calendrier")
def calendrier(chambre_id: int, du: date, au: date, u: dict = Depends(exiger("saisonnier"))):
    """Prix de chaque nuit d'une chambre entre deux dates (au plus 366 jours), avec la règle appliquée."""
    if au < du or (au - du).days > 366:
        raise HTTPException(400, "Période invalide (366 jours au plus).")
    ch = _chambre(chambre_id)
    jours = []
    for i in range((au - du).days + 1):
        d = du + timedelta(days=i)
        prix, r = saisons.prix_nuit(ch, d)
        jours.append({"date": d.isoformat(), "jour": JOURS[d.weekday()], "prix": prix, "base": ch["tarif_nuit"], "regle": r["nom"] if r else "", "couleur": r["couleur"] if r else ""})
    return {"chambre": ch["numero"], "tarif_base": ch["tarif_nuit"], "jours": jours}


@router.get("/tarifs/simuler")
def simuler(chambre_id: int, arrivee: date, depart: date, type_sejour: str = "nuit", u: dict = Depends(exiger("saisonnier"))):
    """Simulation d'un séjour : total saisonnier, total au tarif de base, écart, détail par nuit et séjour minimum."""
    ch = _chambre(chambre_id)
    err = tarifs.verifier_dates(arrivee, depart, type_sejour)
    if err:
        raise HTTPException(400, err)
    nuits = [{"date": d.isoformat(), "prix": p, "regle": r["nom"] if r else ""} for d, p, r in saisons.prix_nuits(ch, arrivee, depart)]
    total = tarifs.prix_sejour(ch, type_sejour, arrivee, depart)
    # Total au tarif de base : somme des nuits de base (nuit) ou forfait sans coefficient (semaine / mois)
    k = tarifs.nb_periodes(type_sejour, arrivee, depart)
    forfait = {"nuit": ch["tarif_nuit"], "semaine": ch.get("tarif_semaine") or ch["tarif_nuit"] * 7, "mois": ch.get("tarif_mois") or ch["tarif_nuit"] * 30}[type_sejour]
    base = k * forfait
    mini, regle = saisons.sejour_minimum(ch, arrivee)
    nb = (depart - arrivee).days
    return {"total": total, "total_base": base, "ecart": total - base, "nuits": nuits, "sejour_min": mini, "sejour_min_respecte": not mini or nb >= mini,
            "periode_min": regle["nom"] if regle else ""}
