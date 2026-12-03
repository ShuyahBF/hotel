"""Comptes entreprise (City Ledger) : fiches, encours, vieillissement, relevé de compte, encaissement avec lettrage automatique."""
import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import comptes, db
from ..db import Cache
from ..security import DIRECTION, exiger
from ..serial import iso, s_entreprise, s_factures, s_reservations
from .auth import audit
from .factures import recalculer_statut
from .reservations import MODES

router = APIRouter(prefix="/api", tags=["entreprises"])

ROLES_ENCAISSEMENT = DIRECTION + ["caissier", "comptable"]


class EntrepriseIn(BaseModel):
    nom: str = Field(min_length=2, max_length=120)
    ifu: str = Field("", max_length=40)
    rccm: str = Field("", max_length=40)
    adresse: str = Field("", max_length=200)
    telephone: str = Field("", max_length=40)
    email: str = Field("", max_length=160)
    contact_nom: str = Field("", max_length=120)
    contact_telephone: str = Field("", max_length=40)
    plafond: int = Field(0, ge=0, le=10_000_000_000)   # plafond de crédit en FCFA (0 = illimité)
    delai_jours: int = Field(30, ge=0, le=365)         # délai de paiement accordé
    remise_pct: int = Field(0, ge=0, le=100)           # information : remise négociée (appliquée par l'agent à la réservation)
    notes: str = Field("", max_length=1000)
    actif: bool = True


class EncaissementIn(BaseModel):
    montant: int = Field(gt=0)
    mode: str
    reference: str = ""


def _prochain_code() -> str:
    dernier = db.maximum("entreprises", "code")
    return f"E{(int(dernier[1:]) + 1) if dernier else 1:04d}"


def _masque(v: str | None) -> bool:
    return v == "••••••"


def _champs(corps: EntrepriseIn) -> dict:
    """Champs enregistrables : les coordonnées masquées renvoyées par le site ne sont jamais écrasées."""
    d = corps.model_dump()
    for k in ("contact_nom", "contact_telephone"):
        if _masque(d[k]):
            d.pop(k)
    return d


@router.get("/entreprises")
def liste(q: str | None = None, u: dict = Depends(exiger("entreprises"))):
    """Comptes entreprise avec leur encours (créances impayées) et le nombre de factures ouvertes."""
    f = {"nom": db.regex(q.strip())} if q and q.strip() else {}
    ents = db.liste("entreprises", f, [("nom", db.ASC)])
    enc = comptes.encours_par_entreprise([e["id"] for e in ents], u)
    return [s_entreprise(e, u, *enc[e["id"]]) for e in ents]


@router.post("/entreprises")
def creer(corps: EntrepriseIn, u: dict = Depends(exiger("entreprises", True))):
    """Crée un compte entreprise."""
    if db.existe("entreprises", {"nom": {"$regex": "^" + re.escape(corps.nom.strip()) + "$", "$options": "i"}}):
        raise HTTPException(409, "Une entreprise porte déjà ce nom.")
    e = db.inserer("entreprises", {**_champs(corps), "nom": corps.nom.strip(), "code": _prochain_code(), "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "entreprise_creee", e["code"])
    return s_entreprise(e, u)


@router.put("/entreprises/{eid}")
def modifier(eid: int, corps: EntrepriseIn, u: dict = Depends(exiger("entreprises", True))):
    """Modifie un compte entreprise."""
    e = db.get("entreprises", eid)
    if not e:
        raise HTTPException(404, "Entreprise introuvable.")
    if db.existe("entreprises", {"_id": {"$ne": eid}, "nom": {"$regex": "^" + re.escape(corps.nom.strip()) + "$", "$options": "i"}}):
        raise HTTPException(409, "Une entreprise porte déjà ce nom.")
    db.maj("entreprises", eid, {**_champs(corps), "nom": corps.nom.strip()})
    audit(u["id"], "entreprise_modifiee", e["code"])
    e = db.get("entreprises", eid)
    enc = comptes.encours_par_entreprise([eid], u)[eid]
    return s_entreprise(e, u, *enc)


@router.get("/entreprises/{eid}")
def detail(eid: int, u: dict = Depends(exiger("entreprises"))):
    """Fiche complète : encours, vieillissement des créances, plafond utilisé, factures et séjours de l'entreprise."""
    e = db.get("entreprises", eid)
    if not e:
        raise HTTPException(404, "Entreprise introuvable.")
    ouvertes = comptes.factures_ouvertes([eid], u)
    enc = (sum(f["solde"] for f in ouvertes), len(ouvertes))
    d = s_entreprise(e, u, *enc)
    d["vieillissement"] = comptes.vieillissement(ouvertes, e.get("delai_jours", 30))
    d["plafond_utilise_pct"] = round(100 * enc[0] / e["plafond"]) if e.get("plafond") else None
    cache = Cache()
    d["factures"] = s_factures(db.liste("factures", {"entreprise_id": eid}, [("date_emission", db.DESC), ("_id", db.DESC)], 200), u, cache)
    d["sejours"] = s_reservations(db.liste("reservations", {"entreprise_id": eid}, [("date_arrivee", db.DESC)], 200), u, cache)
    return d


@router.get("/entreprises/{eid}/releve")
def releve(eid: int, du: date | None = None, au: date | None = None, u: dict = Depends(exiger("entreprises"))):
    """RELEVÉ DE COMPTE (imprimable) : solde initial, chaque facture (débit) et chaque paiement (crédit) avec le solde cumulé, solde final."""
    e = db.get("entreprises", eid)
    if not e:
        raise HTTPException(404, "Entreprise introuvable.")
    au = au or date.today()
    du = du or date(au.year, 1, 1)
    facs = db.liste("factures", {"entreprise_id": eid, "type": "facture", "statut": {"$ne": "annulee"}}, [("date_emission", db.ASC), ("_id", db.ASC)])
    fs = {f["id"]: f for f in s_factures(facs, u)}
    mouvements = [{"date": f["date_emission"], "type": "facture", "reference": f["numero"], "libelle": "Facture de séjour", "debit": fs[f["id"]]["total_ttc"], "credit": 0}
                  for f in facs]
    for p in db.liste("paiements", {"facture_id": {"$in": list(fs)}, "statut": "reussi"}, [("cree_le", db.ASC)]):
        mouvements.append({"date": iso(p["cree_le"])[:10], "type": "paiement", "reference": p.get("reference", "") or fs[p["facture_id"]]["numero"],
                           "libelle": f"Règlement {fs[p['facture_id']]['numero']} ({p['mode']})", "debit": 0, "credit": p["montant"]})
    mouvements.sort(key=lambda m: (m["date"], m["type"] != "facture"))
    initial = sum(m["debit"] - m["credit"] for m in mouvements if m["date"] < du.isoformat())
    lignes, cumul = [], initial
    for m in mouvements:
        if du.isoformat() <= m["date"] <= au.isoformat():
            cumul += m["debit"] - m["credit"]
            lignes.append({**m, "solde": cumul})
    ouvertes = comptes.factures_ouvertes([eid], u)
    return {"entreprise": s_entreprise(e, u), "du": du.isoformat(), "au": au.isoformat(), "solde_initial": initial, "lignes": lignes,
            "total_debit": sum(m["debit"] for m in lignes), "total_credit": sum(m["credit"] for m in lignes), "solde_final": cumul,
            "vieillissement": comptes.vieillissement(ouvertes, e.get("delai_jours", 30))}


@router.post("/entreprises/{eid}/encaisser")
def encaisser(eid: int, corps: EncaissementIn, u: dict = Depends(exiger("entreprises"))):
    """Encaisse un règlement de l'entreprise et le répartit AUTOMATIQUEMENT sur ses factures les plus anciennes (lettrage).
    Le montant ne peut pas dépasser l'encours."""
    if u["role"] not in ROLES_ENCAISSEMENT:
        raise HTTPException(403, "L'encaissement est réservé à la direction, la caisse et la comptabilité.")
    if corps.mode not in MODES:
        raise HTTPException(400, "Mode de paiement inconnu.")
    e = db.get("entreprises", eid)
    if not e:
        raise HTTPException(404, "Entreprise introuvable.")
    ouvertes = comptes.factures_ouvertes([eid], u)
    encours = sum(f["solde"] for f in ouvertes)
    if corps.montant > encours:
        raise HTTPException(400, f"Le règlement dépasse l'encours de l'entreprise ({encours:,} FCFA).".replace(",", " "))
    reste, repartition = corps.montant, []
    for f in ouvertes:
        if reste <= 0:
            break
        part = min(reste, f["solde"])
        facture = db.get("factures", f["id"])
        db.inserer("paiements", {"facture_id": f["id"], "reservation_id": facture.get("reservation_id"), "entreprise_id": eid, "montant": part,
                                 "mode": corps.mode, "reference": corps.reference, "statut": "reussi", "source": "caisse", "encaisse_par_id": u["id"],
                                 "cree_le": db.maintenant(), "is_test": False})
        recalculer_statut(facture)
        repartition.append({"numero": f["numero"], "montant": part, "solde_apres": f["solde"] - part})
        reste -= part
    audit(u["id"], "entreprise_encaissement", f"{e['code']} {corps.montant} {corps.mode}")
    return {"repartition": repartition, "encours_restant": encours - corps.montant}
