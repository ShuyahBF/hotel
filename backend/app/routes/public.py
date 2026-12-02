"""API PUBLIQUE de la page d'accueil : disponibilités, photos et détails des chambres, réservation en ligne,
paiement de l'acompte, consultation d'une réservation, chat visiteur.

Aucune donnée personnelle d'un autre client n'est jamais renvoyée ; chaque action sensible est limitée en fréquence."""
import re
import secrets
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

import lot
from .. import config, reglages, security, tarifs
from ..db import get_db
from ..models import Chambre, Client, Commodite, Conversation, Message, Paiement, Reservation
from ..serial import iso, s_chambre
from .clients import prochain_code
from .reservations import nouveau_code, _pret

router = APIRouter(prefix="/api/public", tags=["public"])

MODES_LIBELLES = {"orange_money": "Orange Money", "moov_money": "Moov Money", "wave": "Wave", "carte": "Carte bancaire"}


def _hotel(db: Session) -> dict:
    return {k: reglages.lire(db, k) for k in ("hotel_nom", "hotel_slogan", "hotel_adresse", "hotel_telephone", "hotel_email",
                                              "hotel_description", "devise", "heure_arrivee", "heure_depart", "acompte_pourcentage")}


@router.get("/hotel")
def hotel(db: Session = Depends(get_db)):
    """Informations de l'établissement, catalogue des commodités, modes de paiement en ligne et version."""
    modes = reglages.lire(db, "paiement_modes_en_ligne") or []
    return {
        **_hotel(db),
        "commodites": [{"code": c.code, "libelle": c.libelle, "categorie": c.categorie, "icone": c.icone, "standard": c.standard}
                       for c in db.query(Commodite).order_by(Commodite.categorie, Commodite.libelle)],
        "modes_paiement": [{"code": m, "libelle": MODES_LIBELLES.get(m, m)} for m in modes],
        "paiement_simulation": config.PAIEMENT_FOURNISSEUR == "simulation",
        "nb_chambres": db.query(func.count(Chambre.id)).filter(Chambre.actif.is_(True)).scalar(),
        "version": lot.VERSION, "deploye_le": lot.DEPLOYE_LE,
    }


def _public(c: Chambre, arrivee: date | None, depart: date | None, type_sejour: str, libres: set[int] | None) -> dict:
    d = s_chambre(c)
    d.pop("statut", None)  # l'état de ménage / occupation n'est pas public
    if arrivee and depart:
        d["disponible"] = c.id in libres
        d["prix_sejour"] = tarifs.prix_sejour(c, type_sejour, arrivee, depart)
        d["periodes"] = tarifs.nb_periodes(type_sejour, arrivee, depart)
    return d


@router.get("/chambres")
def chambres(arrivee: date | None = None, depart: date | None = None, type_sejour: str = "nuit", type: str | None = None,
             personnes: int | None = None, meuble: bool | None = None, db: Session = Depends(get_db)):
    """Catalogue public ; avec des dates : disponibilité réelle et prix du séjour pour chaque chambre."""
    libres = None
    if arrivee or depart:
        if not (arrivee and depart):
            raise HTTPException(400, "Indiquez la date d'arrivée ET la date de départ.")
        err = tarifs.verifier_dates(arrivee, depart, type_sejour)
        if err or arrivee < date.today():
            raise HTTPException(400, err or "La date d'arrivée ne peut pas être dans le passé.")
        tarifs.expirer_options(db)
        libres = {c.id for c in tarifs.chambres_libres(db, arrivee, depart)}
    q = db.query(Chambre).filter(Chambre.actif.is_(True), Chambre.statut != "hors_service").order_by(Chambre.tarif_nuit)
    if type:
        q = q.filter(Chambre.type == type)
    if personnes:
        q = q.filter(Chambre.capacite >= personnes)
    if meuble is not None:
        q = q.filter(Chambre.meuble.is_(meuble))
    return [_public(c, arrivee, depart, type_sejour, libres) for c in q]


@router.get("/chambres/{cid}")
def chambre(cid: int, db: Session = Depends(get_db)):
    """Fiche publique d'une chambre (photos, détails, commodités, tarifs)."""
    c = db.get(Chambre, cid)
    if not c or not c.actif:
        raise HTTPException(404, "Chambre introuvable.")
    return _public(c, None, None, "nuit", None)


# ------------------------------------------------------------------ réservation en ligne
class ClientPublic(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    prenom: str = Field("", max_length=80)
    email: str = Field(min_length=5, max_length=160)
    telephone: str = Field(min_length=6, max_length=40)
    nationalite: str = Field("", max_length=60)
    pays: str = Field("", max_length=60)


class ReservationPublique(BaseModel):
    chambre_id: int
    type_sejour: str = "nuit"
    arrivee: date
    depart: date | None = None
    nombre: int | None = Field(None, ge=1, le=24)
    adultes: int = Field(1, ge=1, le=20)
    enfants: int = Field(0, ge=0, le=20)
    demandes: str = Field("", max_length=500)
    client: ClientPublic


_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _chiffres(t: str) -> str:
    return re.sub(r"\D", "", t or "")


@router.post("/reservations")
def reserver(corps: ReservationPublique, request: Request, db: Session = Depends(get_db)):
    """Réservation en ligne : créée « en attente » ; le paiement de l'acompte la confirme. Libérée sans paiement après le délai d'option."""
    security.limiter(request, "reserver", maxi=10, fenetre=3600)
    if not _EMAIL.match(corps.client.email):
        raise HTTPException(400, "Adresse e-mail invalide.")
    if len(_chiffres(corps.client.telephone)) < 8:
        raise HTTPException(400, "Numéro de téléphone invalide.")
    if corps.arrivee < date.today():
        raise HTTPException(400, "La date d'arrivée ne peut pas être dans le passé.")
    ch = db.get(Chambre, corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    depart = corps.depart or (tarifs.depart_pour(corps.type_sejour, corps.arrivee, corps.nombre) if corps.nombre else None)
    if not depart:
        raise HTTPException(400, "Indiquez la date de départ ou la durée du séjour.")
    total = _pret(db, ch, corps.arrivee, depart, corps.type_sejour, corps.adultes, corps.enfants)
    # Client déjà connu (même e-mail ou même téléphone) : on le réutilise SANS modifier sa fiche (évite toute usurpation)
    email = corps.client.email.strip().lower()
    cl = db.query(Client).filter(func.lower(Client.email) == email).first() or \
        db.query(Client).filter(Client.telephone == corps.client.telephone.strip()).first()
    if not cl:
        cl = Client(code=prochain_code(db), nom=corps.client.nom.strip(), prenom=corps.client.prenom.strip(), email=email,
                    telephone=corps.client.telephone.strip(), nationalite=corps.client.nationalite, pays=corps.client.pays)
        db.add(cl)
        db.flush()
    pct = int(reglages.lire(db, "acompte_pourcentage") or 30)
    r = Reservation(code=nouveau_code(db), chambre_id=ch.id, client_id=cl.id, type_sejour=corps.type_sejour,
                    date_arrivee=corps.arrivee, date_depart=depart, nb_adultes=corps.adultes, nb_enfants=corps.enfants,
                    statut="en_attente", source="site", demandes=corps.demandes, montant_total=total,
                    acompte_demande=-(-total * pct // 100 // 100) * 100)
    db.add(r)
    db.commit()
    delai = int(reglages.lire(db, "delai_option_heures") or 24)
    return {"code": r.code, "montant_total": total, "acompte_demande": r.acompte_demande, "date_arrivee": iso(r.date_arrivee),
            "date_depart": iso(r.date_depart), "chambre": f"{ch.numero} · {ch.nom}",
            "expire_le": iso(datetime.utcnow() + timedelta(hours=delai))}


def _verifier(db: Session, code: str, verification: str) -> Reservation:
    """Retrouve une réservation avec son code ET l'e-mail ou le téléphone du titulaire (sinon 404 identique)."""
    r = db.query(Reservation).filter(func.upper(Reservation.code) == code.strip().upper()).first()
    v = (verification or "").strip().lower()
    ok = r and v and (v == (r.client.email or "").lower() or (len(_chiffres(v)) >= 6 and _chiffres(v)[-8:] == _chiffres(r.client.telephone)[-8:]))
    if not ok:
        raise HTTPException(404, "Aucune réservation ne correspond à ce code et à cette adresse e-mail ou ce téléphone.")
    return r


def _resume(db: Session, r: Reservation) -> dict:
    from ..serial import paye_reservation
    paye = paye_reservation(db, r.id)
    return {"code": r.code, "statut": r.statut, "chambre": f"{r.chambre.numero} · {r.chambre.nom}", "chambre_id": r.chambre_id,
            "type_sejour": r.type_sejour, "date_arrivee": iso(r.date_arrivee), "date_depart": iso(r.date_depart),
            "nb_adultes": r.nb_adultes, "nb_enfants": r.nb_enfants, "montant_total": r.montant_total, "paye": paye,
            "solde": max(0, r.montant_total - paye), "acompte_demande": r.acompte_demande,
            "acompte_restant": max(0, r.acompte_demande - paye), "prenom": r.client.prenom, "nom": r.client.nom,
            "heure_arrivee": reglages.lire(db, "heure_arrivee"), "heure_depart": reglages.lire(db, "heure_depart")}


@router.get("/reservations/{code}")
def consulter(code: str, verification: str, request: Request, db: Session = Depends(get_db)):
    """Consultation d'une réservation par son titulaire (code + e-mail ou téléphone)."""
    security.limiter(request, "consulter", maxi=20, fenetre=600)
    tarifs.expirer_options(db)
    return _resume(db, _verifier(db, code, verification))


class PaiementPublic(BaseModel):
    verification: str
    mode: str
    numero: str = Field("", max_length=40)  # numéro Mobile Money ou de carte (jamais enregistré)
    montant: int | None = None  # par défaut : l'acompte restant


@router.post("/reservations/{code}/paiement")
def payer(code: str, corps: PaiementPublic, request: Request, db: Session = Depends(get_db)):
    """Paiement de l'acompte en ligne (MODE DÉMONSTRATION : aucun argent n'est débité). Confirme la réservation.

    Un fournisseur réel (PawaPay, Orange Money…) se branche ici en remplaçant `_debiter` ; le reste ne change pas."""
    security.limiter(request, "payer", maxi=10, fenetre=600)
    r = _verifier(db, code, corps.verification)
    if r.statut not in ("en_attente", "confirmee"):
        raise HTTPException(409, "Cette réservation n'accepte plus de paiement.")
    if corps.mode not in (reglages.lire(db, "paiement_modes_en_ligne") or []):
        raise HTTPException(400, "Mode de paiement non proposé.")
    resume = _resume(db, r)
    montant = corps.montant or resume["acompte_restant"] or resume["solde"]
    if montant <= 0 or montant > resume["solde"]:
        raise HTTPException(400, "Montant invalide (il dépasse le solde du séjour ou il n'y a rien à payer).")
    if len(_chiffres(corps.numero)) < 8:
        raise HTTPException(400, "Numéro de paiement invalide.")
    ref = _debiter(corps.mode, corps.numero, montant)
    db.add(Paiement(reservation_id=r.id, montant=montant, mode=corps.mode, reference=ref, statut="reussi", source="en_ligne"))
    if r.statut == "en_attente" and resume["paye"] + montant >= r.acompte_demande:
        r.statut = "confirmee"
    db.commit()
    return {**_resume(db, r), "reference": ref, "montant_paye": montant}


def _debiter(mode: str, numero: str, montant: int) -> str:
    """Fournisseur de paiement. « simulation » : succès immédiat sauf numéro se terminant par 0000 (échec de démonstration)."""
    if config.PAIEMENT_FOURNISSEUR != "simulation":
        raise HTTPException(503, "Fournisseur de paiement non configuré.")
    if _chiffres(numero).endswith("0000"):
        raise HTTPException(402, "Paiement refusé par l'opérateur (simulation). Essayez un autre numéro.")
    return "SIM-" + secrets.token_hex(5).upper()


@router.post("/reservations/{code}/annuler")
def annuler(code: str, verification: str, request: Request, db: Session = Depends(get_db)):
    """Annulation par le client (avant l'arrivée). Un acompte déjà payé est remboursé sur demande à la réception."""
    security.limiter(request, "annuler", maxi=10, fenetre=600)
    r = _verifier(db, code, verification)
    if r.statut not in ("en_attente", "confirmee") or r.date_arrivee <= date.today():
        raise HTTPException(409, "Cette réservation ne peut plus être annulée en ligne : contactez la réception.")
    r.statut = "annulee"
    db.commit()
    return _resume(db, r)


# ------------------------------------------------------------------ chat visiteur
class ChatDebut(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    contact: str = Field(min_length=5, max_length=160)  # téléphone ou e-mail
    message: str = Field(min_length=1, max_length=1000)


class ChatMessage(BaseModel):
    corps: str = Field(min_length=1, max_length=1000)


@router.post("/chat")
def chat_debut(corps: ChatDebut, request: Request, db: Session = Depends(get_db)):
    """Un visiteur écrit à l'hôtel : crée une conversation (canal « site ») visible dans le Centre de Messagerie."""
    security.limiter(request, "chat", maxi=6, fenetre=3600)
    est_mail = "@" in corps.contact
    jeton = secrets.token_urlsafe(24)
    c = Conversation(type="client", titre=corps.nom.strip(), canal="site", jeton_visiteur=jeton,
                     visiteur_email=corps.contact.strip() if est_mail else "", visiteur_telephone="" if est_mail else corps.contact.strip())
    db.add(c)
    db.flush()
    db.add(Message(conversation_id=c.id, direction="entrant", corps=corps.message.strip()))
    db.commit()
    return {"jeton": jeton}


def _conv_visiteur(db: Session, jeton: str) -> Conversation:
    c = db.query(Conversation).filter(Conversation.jeton_visiteur == jeton).first()
    if not c:
        raise HTTPException(404, "Conversation introuvable.")
    return c


@router.get("/chat/{jeton}")
def chat_lire(jeton: str, apres: int = 0, db: Session = Depends(get_db)):
    """Messages de la conversation du visiteur ; les réponses de l'hôtel passent à « lu »."""
    c = _conv_visiteur(db, jeton)
    liste = db.query(Message).filter(Message.conversation_id == c.id, Message.id > apres).order_by(Message.id).all()
    maintenant = datetime.utcnow()
    for m in liste:
        if m.direction == "sortant" and not m.lu_at:
            m.distribue_at = m.distribue_at or maintenant
            m.lu_at = maintenant
    db.commit()
    return [{"id": m.id, "de": "hotel" if m.direction == "sortant" else "moi", "corps": m.corps, "media_url": m.media_url,
             "quand": iso(m.envoye_at)} for m in liste]


@router.post("/chat/{jeton}/messages")
def chat_ecrire(jeton: str, corps: ChatMessage, request: Request, db: Session = Depends(get_db)):
    """Message du visiteur dans sa conversation."""
    security.limiter(request, "chat_msg", maxi=40, fenetre=600)
    c = _conv_visiteur(db, jeton)
    if c.bloque:
        raise HTTPException(409, "Conversation fermée.")
    db.add(Message(conversation_id=c.id, direction="entrant", corps=corps.corps.strip()))
    c.dernier_message_at = datetime.utcnow()
    db.commit()
    return {"ok": True}
