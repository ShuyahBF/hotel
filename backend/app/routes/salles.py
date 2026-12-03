"""Lot 12 — Salles de conférence (module « conferences »).
Chaque salle a une superficie (m²), des commodités incluses, des options payantes et des tarifs (heure, demi-journée, journée).
Les capacités par disposition (théâtre, classe, U, banquet, cocktail) se déduisent de la superficie, avec possibilité de les corriger.
La recherche de salle classe les salles libres selon le nombre de participants, la disposition et les commodités demandées."""
import math
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import exiger
from .auth import audit
from .factures import FactureIn, LigneIn, _creer
from ..security import DIRECTION

router = APIRouter(prefix="/api", tags=["salles"])

# Surface utile par personne (m²) selon la disposition : sert à déduire la capacité d'une salle de sa superficie
M2_PAR_PERSONNE = {"theatre": 0.9, "classe": 1.8, "u": 3.0, "banquet": 1.6, "cocktail": 0.7}
DISPOSITIONS = {"theatre": "Théâtre", "classe": "Classe", "u": "En U", "banquet": "Banquet", "cocktail": "Cocktail"}
COMMODITES = {
    "videoprojecteur": "Vidéoprojecteur / écran", "sono": "Sonorisation et micros", "wifi": "Wi-Fi haut débit", "clim": "Climatisation",
    "visio": "Visioconférence", "scene": "Scène / estrade", "tableau": "Tableau blanc / paperboard", "traduction": "Cabine de traduction",
    "lumiere_naturelle": "Lumière naturelle", "acces_pmr": "Accès personnes à mobilité réduite", "parking": "Parking dédié",
    "traiteur": "Office traiteur attenant", "groupe_electrogene": "Secours électrique", "vestiaire": "Vestiaire",
}
STATUTS = {"option": "Option (provisoire)", "confirmee": "Confirmée", "terminee": "Terminée", "annulee": "Annulée"}


class OptionSalle(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    libelle: str = Field(min_length=2, max_length=80)
    prix: int = Field(ge=0, le=100_000_000)   # FCFA, 0 = inclus


class SalleIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    superficie: float = Field(gt=0, le=10_000)     # m²
    etage: str = Field("", max_length=30)
    commodites: list[str] = []
    options: list[OptionSalle] = []
    capacites: dict[str, int] = {}                 # corrige la capacité calculée pour une disposition
    tarif_heure: int = Field(0, ge=0, le=100_000_000)
    tarif_demi_journee: int = Field(0, ge=0, le=100_000_000)  # jusqu'à 4 h
    tarif_journee: int = Field(0, ge=0, le=100_000_000)       # jusqu'à 10 h
    description: str = Field("", max_length=400)
    actif: bool = True


class LigneRepas(BaseModel):
    libelle: str = Field(min_length=2, max_length=80)
    par_personne: bool = True
    pu: int = Field(ge=0, le=10_000_000)


class ReservationSalleIn(BaseModel):
    salle_id: int
    client_id: int
    entreprise_id: int | None = None
    titre: str = Field(min_length=2, max_length=120)
    date: date
    debut: str = Field(pattern=r"^\d{2}:\d{2}$")
    fin: str = Field(pattern=r"^\d{2}:\d{2}$")
    disposition: str = "theatre"
    participants: int = Field(ge=1, le=5000)
    options: list[str] = []                 # codes des options payantes choisies
    restauration: list[LigneRepas] = []     # pauses-café, déjeuner… (forfait ou par personne)
    statut: str = "option"
    acompte: int = Field(0, ge=0, le=1_000_000_000)
    notes: str = Field("", max_length=500)


def capacites_de(s: dict) -> dict:
    """Capacité par disposition : déduite de la superficie, sauf correction saisie sur la salle."""
    base = {k: math.floor(s["superficie"] / m2 + 1e-9) for k, m2 in M2_PAR_PERSONNE.items()}  # + 1e-9 : évite 99 au lieu de 100 (arrondi flottant)
    base.update({k: v for k, v in (s.get("capacites") or {}).items() if k in DISPOSITIONS})
    return base


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _tarif(s: dict, minutes: int) -> int:
    """Meilleur prix pour la durée : à l'heure, à la demi-journée (≤ 4 h) ou à la journée (≤ 10 h) ; au-delà, journées entières."""
    h = minutes / 60
    choix = []
    if s["tarif_heure"]:
        choix.append(math.ceil(h) * s["tarif_heure"])
    if s["tarif_demi_journee"] and h <= 4:
        choix.append(s["tarif_demi_journee"])
    if s["tarif_journee"]:
        choix.append(math.ceil(h / 10) * s["tarif_journee"])
    return min(choix) if choix else 0


def _salle(sid: int) -> dict:
    s = db.get("salles", sid)
    if not s:
        raise HTTPException(404, "Salle introuvable.")
    return s


def _vue_salle(s: dict) -> dict:
    s["capacites_calculees"] = capacites_de(s)
    return s


def _valider_salle(corps: SalleIn) -> None:
    if any(c not in COMMODITES for c in corps.commodites):
        raise HTTPException(400, "Commodité inconnue.")
    if any(k not in DISPOSITIONS for k in corps.capacites):
        raise HTTPException(400, "Disposition inconnue.")
    if len({o.code for o in corps.options}) != len(corps.options):
        raise HTTPException(400, "Deux options portent le même code.")


# ----------------------------------------------------------------- salles
@router.get("/salles")
def salles(u: dict = Depends(exiger("conferences"))):
    return {"commodites": COMMODITES, "dispositions": DISPOSITIONS, "salles": [_vue_salle(s) for s in db.liste("salles", None, [("_id", db.ASC)])]}


@router.post("/salles")
def creer_salle(corps: SalleIn, u: dict = Depends(exiger("conferences", True))):
    _valider_salle(corps)
    if db.existe("salles", {"nom": corps.nom.strip()}):
        raise HTTPException(409, "Une salle porte déjà ce nom.")
    s = db.inserer("salles", {**corps.model_dump(), "nom": corps.nom.strip(), "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "salle_creee", s["nom"])
    return _vue_salle(s)


@router.put("/salles/{sid}")
def modifier_salle(sid: int, corps: SalleIn, u: dict = Depends(exiger("conferences", True))):
    _salle(sid)
    _valider_salle(corps)
    db.maj("salles", sid, corps.model_dump())
    return _vue_salle(db.get("salles", sid))


# ----------------------------------------------------------------- disponibilité
def _chevauche(salle_id: int, jour: str, debut: str, fin: str, sauf: int | None = None) -> dict | None:
    """Réservation de la même salle le même jour dont les horaires se recouvrent (option ou confirmée)."""
    d, f = _minutes(debut), _minutes(fin)
    for r in db.liste("reservations_salles", {"salle_id": salle_id, "date": jour, "statut": {"$in": ["option", "confirmee"]}}):
        if sauf and r["id"] == sauf:
            continue
        if d < _minutes(r["fin"]) and _minutes(r["debut"]) < f:
            return r
    return None


@router.get("/salles/disponibles")
def disponibles(date: date, debut: str, fin: str, participants: int = 1, disposition: str = "theatre", commodites: str = "",
                u: dict = Depends(exiger("conferences"))):
    """Salles libres sur le créneau, qui contiennent les participants dans la disposition choisie et offrent les commodités demandées.
    Classées de la mieux ajustée (le moins de places perdues) à la plus grande ; les salles écartées sont listées avec la raison."""
    if disposition not in DISPOSITIONS or _minutes(fin) <= _minutes(debut):
        raise HTTPException(400, "Disposition ou horaires invalides.")
    voulues = [c for c in commodites.split(",") if c]
    ok, ecartees = [], []
    for s in db.liste("salles", {"actif": True}, [("_id", db.ASC)]):
        cap = capacites_de(s)[disposition]
        manque = [COMMODITES[c] for c in voulues if c not in s["commodites"] and c in COMMODITES]
        pris = _chevauche(s["id"], date.isoformat(), debut, fin)
        raison = "Occupée sur ce créneau" if pris else f"Trop petite ({cap} places en {DISPOSITIONS[disposition].lower()})" if cap < participants else ("Commodités manquantes : " + ", ".join(manque)) if manque else ""
        if raison:
            ecartees.append({"id": s["id"], "nom": s["nom"], "raison": raison})
            continue
        ok.append({"id": s["id"], "nom": s["nom"], "superficie": s["superficie"], "capacite": cap, "places_en_plus": cap - participants,
                   "tarif": _tarif(s, _minutes(fin) - _minutes(debut)), "commodites": s["commodites"]})
    ok.sort(key=lambda x: (x["places_en_plus"], x["tarif"]))
    return {"disponibles": ok, "ecartees": ecartees}


# ----------------------------------------------------------------- réservations
def _calculer(corps: ReservationSalleIn, s: dict) -> dict:
    minutes = _minutes(corps.fin) - _minutes(corps.debut)
    if minutes <= 0:
        raise HTTPException(400, "L'heure de fin doit suivre l'heure de début.")
    if corps.disposition not in DISPOSITIONS:
        raise HTTPException(400, "Disposition inconnue.")
    cap = capacites_de(s)[corps.disposition]
    if corps.participants > cap:
        raise HTTPException(409, f"Trop de participants : {s['nom']} accueille {cap} personnes en {DISPOSITIONS[corps.disposition].lower()}.")
    options = []
    for code in corps.options:
        o = next((x for x in s["options"] if x["code"] == code), None)
        if not o:
            raise HTTPException(400, f"Option « {code} » inconnue pour cette salle.")
        options.append(o)
    repas = [{"libelle": r.libelle, "par_personne": r.par_personne, "pu": r.pu, "montant": r.pu * (corps.participants if r.par_personne else 1)} for r in corps.restauration]
    location = _tarif(s, minutes)
    total = location + sum(o["prix"] for o in options) + sum(r["montant"] for r in repas)
    return {"location": location, "options": options, "repas": repas, "total": total, "minutes": minutes}


@router.get("/salles/reservations")
def reservations(du: date | None = None, au: date | None = None, salle_id: int | None = None, statut: str | None = None, u: dict = Depends(exiger("conferences"))):
    f: dict = {}
    if du or au:
        f["date"] = {**({"$gte": du.isoformat()} if du else {}), **({"$lte": au.isoformat()} if au else {})}
    if salle_id:
        f["salle_id"] = salle_id
    if statut:
        f["statut"] = statut
    lignes = db.liste("reservations_salles", f or None, [("date", db.ASC), ("debut", db.ASC)], 500)
    ss = db.par_ids("salles", {r["salle_id"] for r in lignes})
    cs = db.par_ids("clients", {r["client_id"] for r in lignes})
    from ..security import voit_identites
    for r in lignes:
        r["salle"] = (ss.get(r["salle_id"]) or {}).get("nom", "")
        c = cs.get(r["client_id"])
        r["client"] = (f"{c['nom']} {c.get('prenom', '')}".strip() if voit_identites(u) else f"Client {c['code']}") if c else ""
    return lignes


@router.post("/salles/reservations")
def reserver(corps: ReservationSalleIn, u: dict = Depends(exiger("conferences", True))):
    s = _salle(corps.salle_id)
    if not s["actif"]:
        raise HTTPException(409, "Cette salle n'est pas disponible à la location.")
    if corps.statut not in ("option", "confirmee"):
        raise HTTPException(400, "Statut initial : option ou confirmée.")
    if not db.get("clients", corps.client_id):
        raise HTTPException(404, "Client introuvable.")
    if corps.entreprise_id and not db.get("entreprises", corps.entreprise_id):
        raise HTTPException(404, "Entreprise introuvable.")
    if corps.date < date.today():
        raise HTTPException(400, "La date est passée.")
    calc = _calculer(corps, s)
    autre = _chevauche(s["id"], corps.date.isoformat(), corps.debut, corps.fin)
    if autre:
        raise HTTPException(409, f"{s['nom']} est déjà prise de {autre['debut']} à {autre['fin']} ce jour-là ({autre['titre']}).")
    r = db.inserer("reservations_salles", {**corps.model_dump(mode="json"), "options": calc["options"], "repas": calc["repas"], "restauration": [x.model_dump() for x in corps.restauration],
                                           "location": calc["location"], "total": calc["total"], "facture_id": None, "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "salle_reservee", f"{s['nom']} {corps.date} {calc['total']} FCFA")
    return r


@router.put("/salles/reservations/{rid}")
def modifier_reservation(rid: int, corps: ReservationSalleIn, u: dict = Depends(exiger("conferences", True))):
    r = db.get("reservations_salles", rid)
    if not r or r["statut"] in ("terminee", "annulee") or r.get("facture_id"):
        raise HTTPException(409, "Réservation introuvable, clôturée ou déjà facturée.")
    s = _salle(corps.salle_id)
    calc = _calculer(corps, s)
    autre = _chevauche(s["id"], corps.date.isoformat(), corps.debut, corps.fin, sauf=rid)
    if autre:
        raise HTTPException(409, f"{s['nom']} est déjà prise de {autre['debut']} à {autre['fin']} ce jour-là ({autre['titre']}).")
    db.maj("reservations_salles", rid, {**corps.model_dump(mode="json"), "options": calc["options"], "repas": calc["repas"], "restauration": [x.model_dump() for x in corps.restauration],
                                        "location": calc["location"], "total": calc["total"]})
    return db.get("reservations_salles", rid)


# La facturation est déclarée AVANT la route générique {action} (sinon « facturer » serait pris pour une action)
class FacturerIn(BaseModel):
    type: str = "proforma"


@router.post("/salles/reservations/{rid}/facturer")
def facturer(rid: int, corps: FacturerIn, u: dict = Depends(exiger("conferences", True))):
    """Établit le proforma (ou la facture) de l'événement : location, options et restauration ; facture à l'entreprise si elle est indiquée."""
    r = db.get("reservations_salles", rid)
    if not r or r["statut"] == "annulee":
        raise HTTPException(404, "Réservation introuvable ou annulée.")
    if corps.type == "facture" and r["statut"] == "option":
        raise HTTPException(409, "Confirmez la réservation avant de la facturer.")
    s = _salle(r["salle_id"])
    j = date.fromisoformat(r["date"])
    lignes = [LigneIn(libelle=f"Location {s['nom']} — {r['titre']} ({j:%d/%m/%Y}, {r['debut']}–{r['fin']})"[:200], quantite=1, pu=r["location"])]
    lignes += [LigneIn(libelle=f"Option : {o['libelle']}", quantite=1, pu=o["prix"]) for o in r["options"] if o["prix"]]
    lignes += [LigneIn(libelle=f"Restauration : {x['libelle']}" + (f" × {r['participants']}" if x["par_personne"] else ""), quantite=1, pu=x["montant"]) for x in r["repas"] if x["montant"]]
    f = _creer(FactureIn(client_id=r["client_id"], entreprise_id=r.get("entreprise_id"), type=corps.type, lignes=lignes, notes=f"Événement : {r['titre']}"), u,
               forcer_plafond=u["role"] in DIRECTION)
    db.maj("reservations_salles", rid, {"facture_id": f["id"]})
    return f


@router.post("/salles/reservations/{rid}/{action}")
def etat(rid: int, action: str, u: dict = Depends(exiger("conferences", True))):
    """confirmer (option → confirmée), terminer (confirmée → terminée), annuler."""
    suite = {"confirmer": ("confirmee", {"option"}), "terminer": ("terminee", {"confirmee"}), "annuler": ("annulee", {"option", "confirmee"})}
    if action not in suite:
        raise HTTPException(404, "Action inconnue.")
    r = db.get("reservations_salles", rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    cible, depuis = suite[action]
    if r["statut"] not in depuis:
        raise HTTPException(409, f"Impossible : la réservation est « {STATUTS[r['statut']].lower()} ».")
    db.maj("reservations_salles", rid, {"statut": cible})
    return db.get("reservations_salles", rid)


