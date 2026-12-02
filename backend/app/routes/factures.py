"""Factures et proforma : création depuis une réservation, émission, annulation, facturation des prestations."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import reglages, tarifs
from ..db import get_db
from ..models import Audit, Client, Facture, Paiement, Reservation, ServiceChambre, Utilisateur
from ..security import exiger, voit_identites
from ..serial import s_facture
from .services import TYPES as TYPES_SERVICE

router = APIRouter(prefix="/api", tags=["factures"])


class LigneIn(BaseModel):
    libelle: str = Field(min_length=1, max_length=200)
    quantite: int = Field(1, ge=1, le=10000)
    pu: int = Field(ge=0)  # prix unitaire TTC
    service_id: int | None = None


class FactureIn(BaseModel):
    reservation_id: int | None = None
    client_id: int | None = None
    type: str = "proforma"  # proforma | facture
    lignes: list[LigneIn] = []
    remise: int = Field(0, ge=0)
    notes: str = ""
    inclure_services: bool = True


def lignes_reservation(db: Session, r: Reservation, inclure_services: bool) -> tuple[list[dict], list[ServiceChambre]]:
    """Lignes d'une facture de séjour : hébergement, taxe de séjour, prestations terminées non encore facturées."""
    k = tarifs.nb_periodes(r.type_sejour, r.date_arrivee, r.date_depart)
    unite = {"nuit": "nuit(s)", "semaine": "semaine(s)", "mois": "mois"}[r.type_sejour]
    detail = f"Hébergement {r.chambre.nom} (n° {r.chambre.numero}) — {k} {unite}, du {r.date_arrivee:%d/%m/%Y} au {r.date_depart:%d/%m/%Y}"
    if r.montant_total % k == 0:
        lignes = [{"libelle": detail, "quantite": k, "pu": r.montant_total // k}]
    else:
        lignes = [{"libelle": detail, "quantite": 1, "pu": r.montant_total}]
    taxe = int(reglages.lire(db, "taxe_sejour") or 0)
    if taxe > 0:
        nuits = tarifs.nb_nuits(r.date_arrivee, r.date_depart)
        lignes.append({"libelle": "Taxe de séjour (par personne et par nuit)", "quantite": nuits * (r.nb_adultes), "pu": taxe})
    services = []
    if inclure_services:
        services = db.query(ServiceChambre).filter(ServiceChambre.reservation_id == r.id, ServiceChambre.statut == "termine",
                                                   ServiceChambre.montant > 0, ServiceChambre.facture_id.is_(None)).all()
        for s in services:
            lignes.append(ligne_service(s))
    return lignes, services


def ligne_service(s: ServiceChambre) -> dict:
    """Ligne de facture d'une prestation (mini-bar : détail des articles consommés)."""
    lib = f"{TYPES_SERVICE.get(s.type, s.type)} — chambre {s.chambre.numero} ({s.date_prevue:%d/%m/%Y})"
    if s.type == "minibar":
        conso = [f"{max(0, l['qte_avant'] - l['qte_apres'])} × {l['article']}" for l in s.lignes if l["qte_avant"] > l["qte_apres"]]
        lib += " : " + ", ".join(conso)
    return {"libelle": lib, "quantite": 1, "pu": s.montant, "service_id": s.id}


def recalculer_statut(db: Session, f: Facture) -> None:
    """Statut d'une facture selon les paiements : émise, partiellement payée ou payée (proforma et annulée inchangés)."""
    if f.type == "proforma" or f.statut == "annulee":
        return
    db.flush()  # prend en compte les paiements rattachés juste avant (la session n'envoie pas seule les changements)
    tot = tarifs.total_facture(f.lignes or [], f.remise, f.tva_taux)["total_ttc"]
    paye = int(db.query(func.coalesce(func.sum(Paiement.montant), 0)).filter(
        Paiement.facture_id == f.id, Paiement.statut == "reussi").scalar() or 0)
    f.statut = "payee" if tot > 0 and paye >= tot else "partielle" if paye > 0 else "emise"


@router.get("/factures")
def liste(type: str | None = None, statut: str | None = None, q: str | None = None, du: date | None = None,
          au: date | None = None, client_id: int | None = None, reservation_id: int | None = None, limite: int = 500,
          u: Utilisateur = Depends(exiger("factures")), db: Session = Depends(get_db)):
    """Liste des factures et proforma avec filtres."""
    req = db.query(Facture).join(Client, Facture.client_id == Client.id).order_by(Facture.date_emission.desc(), Facture.id.desc())
    if type:
        req = req.filter(Facture.type == type)
    if statut:
        req = req.filter(Facture.statut.in_(statut.split(",")))
    if du:
        req = req.filter(Facture.date_emission >= du)
    if au:
        req = req.filter(Facture.date_emission <= au)
    if client_id:
        req = req.filter(Facture.client_id == client_id)
    if reservation_id:
        req = req.filter(Facture.reservation_id == reservation_id)
    if q:
        t = q.strip().lower()
        crit = [func.lower(Facture.numero).contains(t), func.lower(Client.code).contains(t)]
        if voit_identites(u):
            crit += [func.lower(Client.nom).contains(t), func.lower(Client.prenom).contains(t)]
        req = req.filter(or_(*crit))
    return [s_facture(db, f, u) for f in req.limit(min(limite, 2000))]


@router.get("/factures/{fid}")
def detail(fid: int, u: Utilisateur = Depends(exiger("factures")), db: Session = Depends(get_db)):
    """Facture complète (lignes, paiements) prête pour l'impression."""
    f = db.get(Facture, fid)
    if not f:
        raise HTTPException(404, "Facture introuvable.")
    d = s_facture(db, f, u, detail=True)
    d["hotel"] = {k: reglages.lire(db, k) for k in ("hotel_nom", "hotel_adresse", "hotel_telephone", "hotel_email", "devise")}
    return d


@router.post("/factures")
def creer(corps: FactureIn, u: Utilisateur = Depends(exiger("factures", True)), db: Session = Depends(get_db)):
    """Crée un proforma ou une facture, depuis une réservation (lignes générées) ou en saisie libre."""
    if corps.type not in ("proforma", "facture"):
        raise HTTPException(400, "Type : proforma ou facture.")
    tva = int(reglages.lire(db, "tva_taux") or 18)
    services: list[ServiceChambre] = []
    lignes = [l.model_dump() for l in corps.lignes]
    r = db.get(Reservation, corps.reservation_id) if corps.reservation_id else None
    if corps.reservation_id and not r:
        raise HTTPException(404, "Réservation introuvable.")
    if r:
        if not lignes:
            lignes, services = lignes_reservation(db, r, corps.inclure_services)
        client_id = r.client_id
    else:
        client_id = corps.client_id
        if not client_id or not db.get(Client, client_id):
            raise HTTPException(400, "Choisissez un client ou une réservation.")
        if not lignes:
            raise HTTPException(400, "Ajoutez au moins une ligne.")
    f = Facture(numero=tarifs.numero_facture(db, corps.type), type=corps.type,
                statut="proforma" if corps.type == "proforma" else "emise", reservation_id=r.id if r else None,
                client_id=client_id, lignes=lignes, remise=corps.remise, tva_taux=tva, notes=corps.notes,
                emis_par_id=u.id)
    db.add(f)
    db.flush()
    for s in services:
        s.facture_id = f.id
    if corps.type == "facture":
        _rattacher_acomptes(db, f)
        recalculer_statut(db, f)
    db.add(Audit(utilisateur_id=u.id, action=f"{corps.type}_cree", detail=f.numero))
    db.commit()
    return s_facture(db, f, u, detail=True)


def _rattacher_acomptes(db: Session, f: Facture) -> None:
    """Les acomptes versés à la réservation (sans facture) sont rattachés à la facture émise."""
    if f.reservation_id:
        for p in db.query(Paiement).filter(Paiement.reservation_id == f.reservation_id, Paiement.facture_id.is_(None)):
            p.facture_id = f.id


@router.put("/factures/{fid}")
def modifier(fid: int, corps: FactureIn, u: Utilisateur = Depends(exiger("factures", True)), db: Session = Depends(get_db)):
    """Modifie les lignes, la remise et les notes d'un proforma (ou d'une facture sans aucun paiement)."""
    f = db.get(Facture, fid)
    if not f:
        raise HTTPException(404, "Facture introuvable.")
    if f.statut == "annulee":
        raise HTTPException(409, "Facture annulée : modification impossible.")
    if f.type == "facture" and db.query(Paiement).filter(Paiement.facture_id == fid).count():
        raise HTTPException(409, "Facture déjà encaissée (en tout ou partie) : modification impossible.")
    if not corps.lignes:
        raise HTTPException(400, "Ajoutez au moins une ligne.")
    f.lignes = [l.model_dump() for l in corps.lignes]
    f.remise, f.notes = corps.remise, corps.notes
    db.commit()
    return s_facture(db, f, u, detail=True)


@router.post("/factures/{fid}/emettre")
def emettre(fid: int, u: Utilisateur = Depends(exiger("factures", True)), db: Session = Depends(get_db)):
    """Transforme un proforma en facture (nouveau numéro FAC, acomptes rattachés)."""
    f = db.get(Facture, fid)
    if not f or f.type != "proforma" or f.statut == "annulee":
        raise HTTPException(409, "Seul un proforma non annulé peut être transformé en facture.")
    ancien = f.numero
    f.numero, f.type, f.statut, f.date_emission = tarifs.numero_facture(db, "facture"), "facture", "emise", date.today()
    f.emis_par_id = u.id
    _rattacher_acomptes(db, f)
    recalculer_statut(db, f)
    db.add(Audit(utilisateur_id=u.id, action="facture_emise", detail=f"{ancien} → {f.numero}"))
    db.commit()
    return s_facture(db, f, u, detail=True)


class MotifIn(BaseModel):
    motif: str = ""


@router.post("/factures/{fid}/annuler")
def annuler(fid: int, corps: MotifIn, u: Utilisateur = Depends(exiger("factures", True)), db: Session = Depends(get_db)):
    """Annule une facture ou un proforma sans paiement ; les prestations redeviennent facturables."""
    f = db.get(Facture, fid)
    if not f or f.statut == "annulee":
        raise HTTPException(404, "Facture introuvable ou déjà annulée.")
    if db.query(Paiement).filter(Paiement.facture_id == fid, Paiement.statut == "reussi").count():
        raise HTTPException(409, "Des paiements sont enregistrés : remboursez-les d'abord.")
    f.statut = "annulee"
    for s in db.query(ServiceChambre).filter(ServiceChambre.facture_id == fid):
        s.facture_id = None
    db.add(Audit(utilisateur_id=u.id, action="facture_annulee", detail=f"{f.numero} — {corps.motif}"[:300]))
    db.commit()
    return s_facture(db, f, u, detail=True)


@router.post("/services/{sid}/facturer")
def facturer_service(sid: int, u: Utilisateur = Depends(exiger("factures", True)), db: Session = Depends(get_db)):
    """Ajoute la prestation à la facture ouverte du séjour (ou crée un proforma du séjour s'il n'y en a pas)."""
    s = db.get(ServiceChambre, sid)
    if not s or s.statut != "termine" or s.montant <= 0:
        raise HTTPException(409, "Seule une prestation terminée avec un montant peut être facturée.")
    if s.facture_id:
        raise HTTPException(409, "Prestation déjà facturée.")
    if not s.reservation_id:
        raise HTTPException(409, "Cette prestation n'est rattachée à aucun séjour.")
    ouverte = db.query(Facture).filter(Facture.reservation_id == s.reservation_id,
                                       Facture.statut.in_(("proforma", "emise", "partielle"))).order_by(Facture.id.desc()).first()
    if ouverte:
        ouverte.lignes = [*(ouverte.lignes or []), ligne_service(s)]
        s.facture_id = ouverte.id
        recalculer_statut(db, ouverte)
        db.commit()
        return s_facture(db, ouverte, u, detail=True)
    return creer(FactureIn(reservation_id=s.reservation_id, type="proforma"), u, db)
