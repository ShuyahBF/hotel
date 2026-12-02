"""Réservations, arrivées (check-in), départs (check-out) et plan des chambres."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import reglages, tarifs
from ..anonymisation import nom_client
from ..db import get_db
from ..models import Audit, Chambre, Client, Facture, Paiement, Reservation, ServiceChambre, Utilisateur
from ..security import exiger, voit_identites
from ..serial import iso, s_reservation, s_service
from ..tarifs import prochain_numero
from .services import creer_service

router = APIRouter(prefix="/api", tags=["reservations"])


class AcompteIn(BaseModel):
    montant: int = Field(gt=0)
    mode: str
    reference: str = ""


class ReservationIn(BaseModel):
    client_id: int
    chambre_id: int
    type_sejour: str = "nuit"
    date_arrivee: date
    date_depart: date | None = None
    nombre: int | None = Field(None, ge=1, le=60)  # nombre de nuits / semaines / mois (si pas de date de départ)
    nb_adultes: int = Field(1, ge=1, le=20)
    nb_enfants: int = Field(0, ge=0, le=20)
    source: str = "reception"
    demandes: str = ""
    statut: str = "confirmee"  # confirmee | en_attente
    acompte: AcompteIn | None = None


class MotifIn(BaseModel):
    motif: str = ""


def nouveau_code(db: Session) -> str:
    """Code de réservation R-2026-00001."""
    return prochain_numero(db, Reservation, Reservation.code, "R", 5)


def _dates(corps_arrivee: date, corps_depart: date | None, type_sejour: str, nombre: int | None) -> date:
    """Détermine la date de départ (donnée ou calculée à partir du nombre de nuits / semaines / mois)."""
    if corps_depart:
        return corps_depart
    if not nombre:
        raise HTTPException(400, "Indiquez la date de départ ou la durée du séjour.")
    return tarifs.depart_pour(type_sejour, corps_arrivee, nombre)


def _pret(db: Session, ch: Chambre, arrivee: date, depart: date, type_sejour: str, adultes: int, enfants: int,
          exclure: int | None = None) -> int:
    """Contrôles communs (dates, capacité, disponibilité) ; retourne le montant du séjour."""
    err = tarifs.verifier_dates(arrivee, depart, type_sejour)
    if err:
        raise HTTPException(400, err)
    if not ch.actif or ch.statut == "hors_service":
        raise HTTPException(409, "Cette chambre n'est pas réservable (hors service).")
    if adultes + enfants > ch.capacite:
        raise HTTPException(400, f"Capacité dépassée : {ch.capacite} personne(s) au plus dans cette chambre.")
    tarifs.expirer_options(db)
    autre = tarifs.conflit(db, ch.id, arrivee, depart, exclure)
    if autre:
        raise HTTPException(409, f"La chambre est déjà réservée du {autre.date_arrivee:%d/%m/%Y} au {autre.date_depart:%d/%m/%Y}.")
    return tarifs.prix_sejour(ch, type_sejour, arrivee, depart)


def enregistrer_paiement(db: Session, montant: int, mode: str, ref: str, user: Utilisateur | None, source: str = "caisse",
                         reservation_id: int | None = None, facture_id: int | None = None, test: bool = False) -> Paiement:
    """Crée un paiement réussi (sans commit)."""
    p = Paiement(montant=montant, mode=mode, reference=ref, statut="reussi", source=source, reservation_id=reservation_id,
                 facture_id=facture_id, encaisse_par_id=user.id if user else None, is_test=test)
    db.add(p)
    return p


MODES = ("especes", "orange_money", "moov_money", "wave", "carte", "virement", "cheque")


@router.get("/reservations")
def liste(statut: str | None = None, q: str | None = None, du: date | None = None, au: date | None = None,
          type_sejour: str | None = None, source: str | None = None, chambre_id: int | None = None,
          client_id: int | None = None, limite: int = 500, u: Utilisateur = Depends(exiger("reservations")),
          db: Session = Depends(get_db)):
    """Liste filtrée des réservations (la recherche par nom n'existe que pour les rôles qui voient les identités)."""
    tarifs.expirer_options(db)
    req = db.query(Reservation).join(Client, Reservation.client_id == Client.id).order_by(Reservation.date_arrivee.desc(), Reservation.id.desc())
    if statut:
        req = req.filter(Reservation.statut.in_(statut.split(",")))
    if du:
        req = req.filter(Reservation.date_depart >= du)
    if au:
        req = req.filter(Reservation.date_arrivee <= au)
    if type_sejour:
        req = req.filter(Reservation.type_sejour == type_sejour)
    if source:
        req = req.filter(Reservation.source == source)
    if chambre_id:
        req = req.filter(Reservation.chambre_id == chambre_id)
    if client_id:
        req = req.filter(Reservation.client_id == client_id)
    if q:
        t = q.strip().lower()
        crit = [func.lower(Reservation.code).contains(t), func.lower(Client.code).contains(t)]
        if voit_identites(u):
            crit += [func.lower(Client.nom).contains(t), func.lower(Client.prenom).contains(t)]
        req = req.filter(or_(*crit))
    return [s_reservation(db, r, u) for r in req.limit(min(limite, 2000))]


@router.get("/reservations/plan")
def plan(debut: date | None = None, jours: int = 14, u: Utilisateur = Depends(exiger("reservations")),
         db: Session = Depends(get_db)):
    """Plan des chambres : pour chaque chambre, ses séjours sur la fenêtre de dates (vue calendrier)."""
    jours = max(7, min(jours, 62))
    debut = debut or date.today() - timedelta(days=2)
    fin = debut + timedelta(days=jours)
    tarifs.expirer_options(db)
    resas = db.query(Reservation).filter(Reservation.statut.in_(("en_attente", "confirmee", "arrivee", "depart")),
                                         Reservation.date_arrivee < fin, Reservation.date_depart > debut).all()
    par_chambre: dict[int, list] = {}
    for r in resas:
        par_chambre.setdefault(r.chambre_id, []).append(
            {"id": r.id, "code": r.code, "client": nom_client(r.client, u), "arrivee": iso(r.date_arrivee),
             "depart": iso(r.date_depart), "statut": r.statut, "type_sejour": r.type_sejour})
    chambres = db.query(Chambre).filter(Chambre.actif.is_(True)).order_by(Chambre.numero).all()
    return {"debut": iso(debut), "fin": iso(fin), "jours": jours,
            "chambres": [{"id": c.id, "numero": c.numero, "nom": c.nom, "type": c.type, "statut": c.statut,
                          "sejours": par_chambre.get(c.id, [])} for c in chambres]}


@router.get("/arrivees-departs")
def arrivees_departs(jour: date | None = None, u: Utilisateur = Depends(exiger("reservations")), db: Session = Depends(get_db)):
    """Tableau du jour : arrivées attendues, départs attendus, clients en séjour, retards."""
    jour = jour or date.today()
    tarifs.expirer_options(db)
    def liste(*filtres):
        return [s_reservation(db, r, u) for r in db.query(Reservation).filter(*filtres).order_by(Reservation.code)]
    return {
        "jour": iso(jour),
        "arrivees": liste(Reservation.date_arrivee == jour, Reservation.statut.in_(("confirmee", "en_attente", "arrivee"))),
        "departs": liste(Reservation.date_depart == jour, Reservation.statut.in_(("arrivee", "depart"))),
        "en_sejour": liste(Reservation.statut == "arrivee"),
        "arrivees_en_retard": liste(Reservation.date_arrivee < jour, Reservation.date_depart > jour,
                                    Reservation.statut.in_(("confirmee", "en_attente"))),
        "departs_en_retard": liste(Reservation.date_depart < jour, Reservation.statut == "arrivee"),
    }


@router.get("/reservations/{rid}")
def detail(rid: int, u: Utilisateur = Depends(exiger("reservations")), db: Session = Depends(get_db)):
    """Détail : réservation + prestations + factures + paiements."""
    from ..serial import s_facture, s_paiement
    r = db.get(Reservation, rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    d = s_reservation(db, r, u)
    d["services"] = [s_service(db, s, u) for s in db.query(ServiceChambre).filter(ServiceChambre.reservation_id == rid).order_by(ServiceChambre.id)]
    d["factures"] = [s_facture(db, f, u) for f in db.query(Facture).filter(Facture.reservation_id == rid).order_by(Facture.id)]
    d["paiements"] = [s_paiement(db, p, u) for p in db.query(Paiement).filter(Paiement.reservation_id == rid).order_by(Paiement.cree_le)]
    return d


@router.post("/reservations")
def creer(corps: ReservationIn, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Crée une réservation : contrôle capacité et disponibilité, calcule le tarif, enregistre l'acompte éventuel."""
    ch, cl = db.get(Chambre, corps.chambre_id), db.get(Client, corps.client_id)
    if not ch or not cl:
        raise HTTPException(404, "Chambre ou client introuvable.")
    if corps.statut not in ("confirmee", "en_attente"):
        raise HTTPException(400, "Statut initial : confirmée ou en attente.")
    if corps.acompte and corps.acompte.mode not in MODES:
        raise HTTPException(400, "Mode de paiement inconnu.")
    depart = _dates(corps.date_arrivee, corps.date_depart, corps.type_sejour, corps.nombre)
    total = _pret(db, ch, corps.date_arrivee, depart, corps.type_sejour, corps.nb_adultes, corps.nb_enfants)
    pct = int(reglages.lire(db, "acompte_pourcentage") or 30)
    r = Reservation(code=nouveau_code(db), chambre_id=ch.id, client_id=cl.id, type_sejour=corps.type_sejour,
                    date_arrivee=corps.date_arrivee, date_depart=depart, nb_adultes=corps.nb_adultes,
                    nb_enfants=corps.nb_enfants, statut=corps.statut, source=corps.source, demandes=corps.demandes,
                    montant_total=total, acompte_demande=-(-total * pct // 100 // 100) * 100, cree_par_id=u.id)
    db.add(r)
    db.flush()
    if corps.acompte:
        enregistrer_paiement(db, corps.acompte.montant, corps.acompte.mode, corps.acompte.reference, u, "caisse", r.id)
    db.add(Audit(utilisateur_id=u.id, action="reservation_creee", detail=r.code))
    db.commit()
    return s_reservation(db, r, u)


@router.put("/reservations/{rid}")
def modifier(rid: int, corps: ReservationIn, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Modifie dates, chambre, personnes ou demandes (séjour déjà commencé : seulement le départ et les personnes)."""
    r = db.get(Reservation, rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    if r.statut in ("depart", "annulee", "no_show"):
        raise HTTPException(409, "Cette réservation est terminée ou annulée : elle ne peut plus être modifiée.")
    ch = db.get(Chambre, corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    if r.statut == "arrivee" and (corps.chambre_id != r.chambre_id or corps.date_arrivee != r.date_arrivee):
        raise HTTPException(409, "Séjour en cours : seule la date de départ peut être prolongée ou réduite.")
    depart = _dates(corps.date_arrivee, corps.date_depart, corps.type_sejour, corps.nombre)
    r.montant_total = _pret(db, ch, corps.date_arrivee, depart, corps.type_sejour, corps.nb_adultes, corps.nb_enfants, rid)
    r.chambre_id, r.type_sejour, r.date_arrivee, r.date_depart = ch.id, corps.type_sejour, corps.date_arrivee, depart
    r.nb_adultes, r.nb_enfants, r.demandes = corps.nb_adultes, corps.nb_enfants, corps.demandes
    db.add(Audit(utilisateur_id=u.id, action="reservation_modifiee", detail=r.code))
    db.commit()
    db.refresh(r)
    return s_reservation(db, r, u)


def _charger(db: Session, rid: int) -> Reservation:
    r = db.get(Reservation, rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    return r


@router.post("/reservations/{rid}/confirmer")
def confirmer(rid: int, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Confirme une réservation en attente."""
    r = _charger(db, rid)
    if r.statut != "en_attente":
        raise HTTPException(409, "Seule une réservation en attente peut être confirmée.")
    r.statut = "confirmee"
    db.commit()
    return s_reservation(db, r, u)


@router.post("/reservations/{rid}/annuler")
def annuler(rid: int, corps: MotifIn, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Annule une réservation (le motif est tracé dans le journal)."""
    r = _charger(db, rid)
    if r.statut not in ("en_attente", "confirmee"):
        raise HTTPException(409, "Seule une réservation en attente ou confirmée peut être annulée.")
    r.statut = "annulee"
    db.add(Audit(utilisateur_id=u.id, action="reservation_annulee", detail=f"{r.code} — {corps.motif}"[:300]))
    db.commit()
    return s_reservation(db, r, u)


@router.post("/reservations/{rid}/no-show")
def no_show(rid: int, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Marque un client qui ne s'est pas présenté (la chambre est libérée)."""
    r = _charger(db, rid)
    if r.statut not in ("en_attente", "confirmee") or r.date_arrivee > date.today():
        raise HTTPException(409, "Marquage possible seulement pour une réservation dont la date d'arrivée est passée.")
    r.statut = "no_show"
    db.commit()
    return s_reservation(db, r, u)


@router.post("/reservations/{rid}/arrivee")
def arrivee(rid: int, u: Utilisateur = Depends(exiger("reservations", True)), db: Session = Depends(get_db)):
    """Enregistre l'ARRIVÉE du client (check-in) : fiche de renseignements complète exigée, chambre prête."""
    r = _charger(db, rid)
    if r.statut not in ("confirmee", "en_attente"):
        raise HTTPException(409, "Arrivée impossible : la réservation n'est ni confirmée ni en attente.")
    if r.date_arrivee > date.today():
        raise HTTPException(409, f"Arrivée prévue le {r.date_arrivee:%d/%m/%Y} : pas d'arrivée anticipée enregistrée avant cette date.")
    c = r.client
    if not (c.nom and c.type_piece and c.numero_piece and c.nationalite and c.telephone):
        raise HTTPException(409, "La fiche de renseignements du client est incomplète (nom, pièce d'identité, nationalité, téléphone).")
    ch = r.chambre
    if ch.statut in ("occupee", "maintenance", "hors_service") or db.query(Reservation).filter(
            Reservation.chambre_id == ch.id, Reservation.statut == "arrivee").first():
        raise HTTPException(409, "La chambre n'est pas disponible (occupée, en maintenance ou hors service).")
    if ch.statut == "nettoyage":
        raise HTTPException(409, "La chambre est en cours de nettoyage : attendez la fin du ménage.")
    r.statut, r.checkin_at, r.checkin_par_id = "arrivee", datetime.utcnow(), u.id
    ch.statut = "occupee"
    db.add(Audit(utilisateur_id=u.id, action="arrivee", detail=r.code))
    db.commit()
    return s_reservation(db, r, u)


@router.post("/reservations/{rid}/depart")
def depart(rid: int, forcer: bool = False, u: Utilisateur = Depends(exiger("reservations", True)),
           db: Session = Depends(get_db)):
    """Enregistre le DÉPART (check-out) : solde exigé (sauf direction avec `forcer`), chambre en nettoyage,
    création automatique des fiches de ménage et d'inventaire du mini-bar affectées au personnel d'étage."""
    r = _charger(db, rid)
    if r.statut != "arrivee":
        raise HTTPException(409, "Le client n'est pas en séjour.")
    # Le solde tient compte des prestations facturables non encore réglées
    d = s_reservation(db, r, u)
    if d["solde"] > 0 and not (forcer and u.role in ("super_admin", "admin", "gerant")):
        raise HTTPException(409, f"Solde à régler avant le départ : {d['solde']:,} FCFA.".replace(",", " "))
    r.statut, r.checkout_at, r.checkout_par_id = "depart", datetime.utcnow(), u.id
    ch = r.chambre
    ch.statut = "nettoyage"
    creees = [creer_service(db, ch, "menage", date.today(), r.id, notes="Remise en état après départ")]
    if "minibar" in (ch.commodites or []):
        creees.append(creer_service(db, ch, "minibar", date.today(), r.id, notes="Inventaire du mini-bar après départ"))
    db.add(Audit(utilisateur_id=u.id, action="depart", detail=r.code))
    db.commit()
    res = s_reservation(db, r, u)
    res["services_crees"] = [s_service(db, s, u) for s in creees]
    return res
