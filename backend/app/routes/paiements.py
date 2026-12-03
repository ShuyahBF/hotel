"""Encaissements : paiements de factures, acomptes de réservation, clôture de caisse (MongoDB)."""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..anonymisation import nom_personnel
from ..db import Cache
from ..security import exiger
from ..serial import s_facture, s_paiement, s_paiements, s_reservation
from .auth import audit
from .factures import recalculer_statut
from .reservations import MODES

router = APIRouter(prefix="/api", tags=["paiements"])

MODES_LIBELLES = {"especes": "Espèces", "orange_money": "Orange Money", "moov_money": "Moov Money", "wave": "Wave", "mobile_money": "Mobile Money",
                  "carte": "Carte bancaire", "virement": "Virement", "cheque": "Chèque"}


class PaiementIn(BaseModel):
    facture_id: int | None = None
    reservation_id: int | None = None
    montant: int = Field(gt=0)
    mode: str
    reference: str = ""
    # Encaissement fait hors connexion : date/heure RÉELLE de l'encaissement, envoyée au retour d'Internet
    encaisse_le: datetime | None = None


def _debut_jour(j: date) -> datetime:
    """Minuit (début) d'un jour."""
    return datetime.combine(j, datetime.min.time())


@router.get("/paiements")
def liste(du: date | None = None, au: date | None = None, mode: str | None = None, source: str | None = None,
          limite: int = 500, u: dict = Depends(exiger("paiements"))):
    """Liste des paiements (30 derniers jours par défaut)."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    f = {"cree_le": {"$gte": _debut_jour(du), "$lt": _debut_jour(au + timedelta(days=1))}}
    if mode:
        f["mode"] = mode
    if source:
        f["source"] = source
    docs = db.liste("paiements", f, [("cree_le", db.DESC)], limite=min(limite, 2000))
    cache = Cache()
    res = s_paiements(docs, u, cache)
    # Numéros de facture et codes de réservation chargés en lot (jamais une requête par ligne)
    factures = db.par_ids("factures", [p.get("facture_id") for p in docs])
    resas = db.par_ids("reservations", [p.get("reservation_id") for p in docs])
    for d, p in zip(res, docs):
        d["facture"] = factures[p["facture_id"]]["numero"] if p.get("facture_id") in factures else None
        d["reservation"] = resas[p["reservation_id"]]["code"] if p.get("reservation_id") in resas else None
    return res


@router.post("/paiements")
def encaisser(corps: PaiementIn, u: dict = Depends(exiger("paiements", True))):
    """Enregistre un encaissement sur une facture (jamais au-delà du solde) ou un acompte de réservation."""
    if corps.mode not in MODES:
        raise HTTPException(400, "Mode de paiement inconnu.")
    if bool(corps.facture_id) == bool(corps.reservation_id):
        raise HTTPException(400, "Indiquez soit une facture, soit une réservation.")
    base = {"montant": corps.montant, "mode": corps.mode, "reference": corps.reference, "statut": "reussi", "source": "caisse",
            "encaisse_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False}
    if corps.encaisse_le:
        # Heure réelle (terminal hors connexion) : acceptée seulement si plausible (pas dans le futur, pas plus de 30 jours en arrière)
        h = corps.encaisse_le.replace(tzinfo=None) if corps.encaisse_le.tzinfo is None else corps.encaisse_le.astimezone(timezone.utc).replace(tzinfo=None)
        maintenant = datetime.utcnow()
        if h > maintenant + timedelta(minutes=10) or h < maintenant - timedelta(days=30):
            raise HTTPException(400, "Date d'encaissement invalide (futur ou de plus de 30 jours).")
        base["cree_le"] = h
        base["hors_ligne"] = True
    if corps.facture_id:
        f = db.get("factures", corps.facture_id)
        if not f or f["type"] != "facture" or f["statut"] == "annulee":
            raise HTTPException(409, "Seule une facture émise peut être encaissée (un proforma doit d'abord être transformé en facture).")
        solde = s_facture(f, u)["solde"]
        if corps.montant > solde:
            raise HTTPException(400, f"Le montant dépasse le solde de la facture ({solde:,} FCFA).".replace(",", " "))
        p = db.inserer("paiements", {**base, "facture_id": f["id"], "reservation_id": f.get("reservation_id")})
        recalculer_statut(f)
    else:
        r = db.get("reservations", corps.reservation_id)
        if not r or r["statut"] in ("annulee", "no_show"):
            raise HTTPException(409, "Réservation introuvable ou annulée.")
        solde = s_reservation(r, u)["solde"]
        if corps.montant > solde:
            raise HTTPException(400, f"Le montant dépasse le solde du séjour ({solde:,} FCFA).".replace(",", " "))
        p = db.inserer("paiements", {**base, "facture_id": None, "reservation_id": r["id"]})
        # Un acompte encaissé confirme une réservation en attente
        if r["statut"] == "en_attente":
            db.maj("reservations", r["id"], {"statut": "confirmee"})
    audit(u["id"], "paiement", f"{corps.montant} {corps.mode}")
    _notifier_paiement(p)
    return s_paiement(p, u)


@router.post("/paiements/{pid}/rembourser")
def rembourser(pid: int, u: dict = Depends(exiger("paiements", True))):
    """Marque un paiement comme remboursé (direction ou caissier) ; le statut de la facture est recalculé."""
    p = db.get("paiements", pid)
    if not p or p.get("statut") != "reussi":
        raise HTTPException(409, "Paiement introuvable ou déjà remboursé.")
    if u["role"] not in ("super_admin", "admin", "gerant", "caissier"):
        raise HTTPException(403, "Remboursement réservé à la direction et à la caisse.")
    db.maj("paiements", pid, {"statut": "rembourse"})
    p["statut"] = "rembourse"
    if p.get("facture_id"):
        f = db.get("factures", p["facture_id"])
        if f:
            recalculer_statut(f)
    audit(u["id"], "paiement_rembourse", f"{p['montant']} {p['mode']}")
    return s_paiement(p, u)


@router.get("/paiements/caisse")
def caisse(jour: date | None = None, u: dict = Depends(exiger("paiements"))):
    """Clôture de caisse d'un jour : total par mode de paiement et par agent (anonymisé selon le rôle)."""
    jour = jour or date.today()
    docs = db.liste("paiements", {"cree_le": {"$gte": _debut_jour(jour), "$lt": _debut_jour(jour + timedelta(days=1))}, "statut": "reussi"})
    modes: dict[str, list[int]] = {}
    agents: dict = {}
    for p in docs:
        m = modes.setdefault(p["mode"], [0, 0])
        m[0] += p["montant"]
        m[1] += 1
        a = agents.setdefault(p.get("encaisse_par_id"), [0, 0])
        a[0] += p["montant"]
        a[1] += 1
    par_mode = [{"mode": k, "libelle": MODES_LIBELLES.get(k, k), "total": t, "nombre": n} for k, (t, n) in modes.items()]
    cache = Cache()
    cache.charger("utilisateurs", list(agents))
    par_agent = []
    for aid, (t, n) in agents.items():
        agent = cache.get("utilisateurs", aid) if aid else None
        par_agent.append({"agent": nom_personnel(agent, u) if agent else "En ligne (site)", "total": t, "nombre": n})
    return {"jour": jour.isoformat(), "total": sum(m["total"] for m in par_mode), "par_mode": par_mode, "par_agent": par_agent}


def _notifier_paiement(p: dict) -> None:
    """Notification « paiement reçu » au responsable (jamais d'identité : code du séjour seulement)."""
    from .. import automations
    r = db.get("reservations", p["reservation_id"]) if p.get("reservation_id") else None
    automations.declencher("paiement_recu", code=r["code"] if r else "—", montant=p["montant"], mode=MODES_LIBELLES.get(p["mode"], p["mode"]))
