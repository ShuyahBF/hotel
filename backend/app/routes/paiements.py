"""Encaissements : paiements de factures, acomptes de réservation, clôture de caisse."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..anonymisation import nom_personnel
from ..db import get_db
from ..models import Audit, Facture, Paiement, Reservation, Utilisateur
from ..security import exiger
from ..serial import s_facture, s_paiement, s_reservation
from .factures import recalculer_statut
from .reservations import MODES

router = APIRouter(prefix="/api", tags=["paiements"])

MODES_LIBELLES = {"especes": "Espèces", "orange_money": "Orange Money", "moov_money": "Moov Money", "wave": "Wave",
                  "carte": "Carte bancaire", "virement": "Virement", "cheque": "Chèque"}


class PaiementIn(BaseModel):
    facture_id: int | None = None
    reservation_id: int | None = None
    montant: int = Field(gt=0)
    mode: str
    reference: str = ""


@router.get("/paiements")
def liste(du: date | None = None, au: date | None = None, mode: str | None = None, source: str | None = None,
          limite: int = 500, u: Utilisateur = Depends(exiger("paiements")), db: Session = Depends(get_db)):
    """Liste des paiements (30 derniers jours par défaut)."""
    au = au or date.today()
    du = du or au - timedelta(days=30)
    q = db.query(Paiement).filter(Paiement.cree_le >= datetime.combine(du, datetime.min.time()),
                                  Paiement.cree_le < datetime.combine(au + timedelta(days=1), datetime.min.time()))
    if mode:
        q = q.filter(Paiement.mode == mode)
    if source:
        q = q.filter(Paiement.source == source)
    res = []
    for p in q.order_by(Paiement.cree_le.desc()).limit(min(limite, 2000)):
        d = s_paiement(db, p, u)
        f = db.get(Facture, p.facture_id) if p.facture_id else None
        r = db.get(Reservation, p.reservation_id) if p.reservation_id else None
        d["facture"] = f.numero if f else None
        d["reservation"] = r.code if r else None
        res.append(d)
    return res


@router.post("/paiements")
def encaisser(corps: PaiementIn, u: Utilisateur = Depends(exiger("paiements", True)), db: Session = Depends(get_db)):
    """Enregistre un encaissement sur une facture (jamais au-delà du solde) ou un acompte de réservation."""
    if corps.mode not in MODES:
        raise HTTPException(400, "Mode de paiement inconnu.")
    if bool(corps.facture_id) == bool(corps.reservation_id):
        raise HTTPException(400, "Indiquez soit une facture, soit une réservation.")
    if corps.facture_id:
        f = db.get(Facture, corps.facture_id)
        if not f or f.type != "facture" or f.statut == "annulee":
            raise HTTPException(409, "Seule une facture émise peut être encaissée (un proforma doit d'abord être transformé en facture).")
        solde = s_facture(db, f, u)["solde"]
        if corps.montant > solde:
            raise HTTPException(400, f"Le montant dépasse le solde de la facture ({solde:,} FCFA).".replace(",", " "))
        p = Paiement(facture_id=f.id, reservation_id=f.reservation_id, montant=corps.montant, mode=corps.mode,
                     reference=corps.reference, source="caisse", encaisse_par_id=u.id)
        db.add(p)
        db.flush()
        recalculer_statut(db, f)
    else:
        r = db.get(Reservation, corps.reservation_id)
        if not r or r.statut in ("annulee", "no_show"):
            raise HTTPException(409, "Réservation introuvable ou annulée.")
        solde = s_reservation(db, r, u)["solde"]
        if corps.montant > solde:
            raise HTTPException(400, f"Le montant dépasse le solde du séjour ({solde:,} FCFA).".replace(",", " "))
        p = Paiement(reservation_id=r.id, montant=corps.montant, mode=corps.mode, reference=corps.reference,
                     source="caisse", encaisse_par_id=u.id)
        db.add(p)
        # Un acompte encaissé confirme une réservation en attente
        if r.statut == "en_attente":
            r.statut = "confirmee"
    db.add(Audit(utilisateur_id=u.id, action="paiement", detail=f"{corps.montant} {corps.mode}"))
    db.commit()
    return s_paiement(db, p, u)


@router.post("/paiements/{pid}/rembourser")
def rembourser(pid: int, u: Utilisateur = Depends(exiger("paiements", True)), db: Session = Depends(get_db)):
    """Marque un paiement comme remboursé (direction ou caissier) ; le statut de la facture est recalculé."""
    p = db.get(Paiement, pid)
    if not p or p.statut != "reussi":
        raise HTTPException(409, "Paiement introuvable ou déjà remboursé.")
    if u.role not in ("super_admin", "admin", "gerant", "caissier"):
        raise HTTPException(403, "Remboursement réservé à la direction et à la caisse.")
    p.statut = "rembourse"
    db.flush()
    if p.facture_id:
        recalculer_statut(db, db.get(Facture, p.facture_id))
    db.add(Audit(utilisateur_id=u.id, action="paiement_rembourse", detail=f"{p.montant} {p.mode}"))
    db.commit()
    return s_paiement(db, p, u)


@router.get("/paiements/caisse")
def caisse(jour: date | None = None, u: Utilisateur = Depends(exiger("paiements")), db: Session = Depends(get_db)):
    """Clôture de caisse d'un jour : total par mode de paiement et par agent (anonymisé selon le rôle)."""
    jour = jour or date.today()
    deb, fin = datetime.combine(jour, datetime.min.time()), datetime.combine(jour + timedelta(days=1), datetime.min.time())
    base = db.query(Paiement).filter(Paiement.cree_le >= deb, Paiement.cree_le < fin, Paiement.statut == "reussi")
    par_mode = [{"mode": m, "libelle": MODES_LIBELLES.get(m, m), "total": t, "nombre": n} for m, t, n in
                base.with_entities(Paiement.mode, func.sum(Paiement.montant), func.count(Paiement.id)).group_by(Paiement.mode)]
    par_agent = []
    for aid, t, n in base.with_entities(Paiement.encaisse_par_id, func.sum(Paiement.montant), func.count(Paiement.id)).group_by(Paiement.encaisse_par_id):
        a = db.get(Utilisateur, aid) if aid else None
        par_agent.append({"agent": nom_personnel(a, u) if a else "En ligne (site)", "total": t, "nombre": n})
    return {"jour": jour.isoformat(), "total": sum(m["total"] for m in par_mode), "par_mode": par_mode, "par_agent": par_agent}
