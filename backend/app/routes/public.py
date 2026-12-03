"""API PUBLIQUE de la page d'accueil : disponibilités, photos et détails des chambres, réservation en ligne,
paiement de l'acompte, consultation d'une réservation, chat visiteur (MongoDB).

Aucune donnée personnelle d'un autre client n'est jamais renvoyée ; chaque action sensible est limitée en fréquence."""
import os
import re
import secrets
from datetime import date, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import lot
from .. import automations, cache, config, db, pawapay, reglages, security, tarifs
from ..serial import iso, paye_reservation, s_chambre
from .clients import prochain_code
from .reservations import _pret, nouveau_code

router = APIRouter(prefix="/api/public", tags=["public"])

MODES_LIBELLES = {"orange_money": "Orange Money", "moov_money": "Moov Money", "wave": "Wave", "carte": "Carte bancaire"}


def _hotel() -> dict:
    return {k: reglages.lire(k) for k in ("hotel_nom", "hotel_slogan", "hotel_adresse", "hotel_telephone", "hotel_email",
                                          "hotel_description", "devise", "heure_arrivee", "heure_depart", "acompte_pourcentage")}


@router.get("/hotel")
def hotel():
    """Informations de l'établissement, catalogue des commodités, modes de paiement en ligne et version (mémorisé 30 s)."""
    return cache.memo("public_hotel", 30, _hotel_complet)


def _hotel_complet() -> dict:
    modes = reglages.lire("paiement_modes_en_ligne") or []
    commodites = db.liste("commodites", None, [("categorie", db.ASC), ("libelle", db.ASC)])
    return {
        **_hotel(),
        "commodites": [{"code": c["code"], "libelle": c["libelle"], "categorie": c["categorie"], "icone": c["icone"], "standard": c["standard"]}
                       for c in commodites],
        "modes_paiement": [{"code": m, "libelle": MODES_LIBELLES.get(m, m)} for m in modes],
        "paiement_simulation": config.PAIEMENT_FOURNISSEUR == "simulation",
        "paiement_fournisseur": "pawapay" if pawapay.actif() else "simulation",
        "nb_chambres": db.compter("chambres", {"actif": True}),
        "version": lot.VERSION, "deploye_le": lot.DEPLOYE_LE,
    }


def _public(c: dict, arrivee: date | None, depart: date | None, type_sejour: str, libres: set[int] | None) -> dict:
    d = s_chambre(c)
    d.pop("statut", None)  # l'état de ménage / occupation n'est pas public
    if arrivee and depart:
        d["disponible"] = c["id"] in libres
        d["prix_sejour"] = tarifs.prix_sejour(c, type_sejour, arrivee, depart)
        d["periodes"] = tarifs.nb_periodes(type_sejour, arrivee, depart)
    return d


@router.get("/chambres")
def chambres(arrivee: date | None = None, depart: date | None = None, type_sejour: str = "nuit", type: str | None = None,
             personnes: int | None = None, meuble: bool | None = None):
    """Catalogue public ; avec des dates : disponibilité réelle et prix du séjour pour chaque chambre."""
    libres = None
    if arrivee or depart:
        if not (arrivee and depart):
            raise HTTPException(400, "Indiquez la date d'arrivée ET la date de départ.")
        err = tarifs.verifier_dates(arrivee, depart, type_sejour)
        if err or arrivee < date.today():
            raise HTTPException(400, err or "La date d'arrivée ne peut pas être dans le passé.")
        tarifs.expirer_options()
        libres = {c["id"] for c in tarifs.chambres_libres(arrivee, depart)}
    f: dict = {"actif": True, "statut": {"$ne": "hors_service"}}
    if type:
        f["type"] = type
    if personnes:
        f["capacite"] = {"$gte": personnes}
    if meuble is not None:
        f["meuble"] = meuble
    def calcul():
        return [_public(c, arrivee, depart, type_sejour, libres) for c in db.liste("chambres", f, [("tarif_nuit", db.ASC), ("_id", db.ASC)])]
    if libres is None:
        # Catalogue sans dates : mémorisé 30 s (les disponibilités, elles, sont toujours calculées en direct)
        return cache.memo(f"public_chambres:{type}:{personnes}:{meuble}", 30, calcul)
    return calcul()


@router.get("/chambres/{cid}")
def chambre(cid: int):
    """Fiche publique d'une chambre (photos, détails, commodités, tarifs)."""
    c = db.get("chambres", cid)
    if not c or not c.get("actif", True):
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


def _egal_ci(email: str) -> dict:
    """Filtre MongoDB : égalité d'un e-mail sans tenir compte de la casse."""
    return {"$regex": "^" + re.escape(email) + "$", "$options": "i"}


@router.post("/reservations")
def reserver(corps: ReservationPublique, request: Request):
    """Réservation en ligne : créée « en attente » ; le paiement de l'acompte la confirme. Libérée sans paiement après le délai d'option."""
    security.limiter(request, "reserver", maxi=10, fenetre=3600)
    if not _EMAIL.match(corps.client.email):
        raise HTTPException(400, "Adresse e-mail invalide.")
    if len(_chiffres(corps.client.telephone)) < 8:
        raise HTTPException(400, "Numéro de téléphone invalide.")
    if corps.arrivee < date.today():
        raise HTTPException(400, "La date d'arrivée ne peut pas être dans le passé.")
    ch = db.get("chambres", corps.chambre_id)
    if not ch:
        raise HTTPException(404, "Chambre introuvable.")
    depart = corps.depart or (tarifs.depart_pour(corps.type_sejour, corps.arrivee, corps.nombre) if corps.nombre else None)
    if not depart:
        raise HTTPException(400, "Indiquez la date de départ ou la durée du séjour.")
    total = _pret(ch, corps.arrivee, depart, corps.type_sejour, corps.adultes, corps.enfants)
    # Client déjà connu (même e-mail ou même téléphone) : on le réutilise SANS modifier sa fiche (évite toute usurpation)
    email = corps.client.email.strip().lower()
    cl = db.un("clients", {"email": _egal_ci(email)}) or db.un("clients", {"telephone": corps.client.telephone.strip()})
    if not cl:
        cl = db.inserer("clients", {
            "code": prochain_code(), "nom": corps.client.nom.strip(), "prenom": corps.client.prenom.strip(), "sexe": "",
            "date_naissance": None, "lieu_naissance": "", "nationalite": corps.client.nationalite, "profession": "",
            "type_piece": "", "numero_piece": "", "adresse": "", "ville": "", "pays": corps.client.pays,
            "telephone": corps.client.telephone.strip(), "email": email, "immatriculation": "", "motif_sejour": "",
            "entreprise": "", "notes": "", "cree_le": db.maintenant(), "is_test": False})
    pct = int(reglages.lire("acompte_pourcentage") or 30)
    r = db.inserer("reservations", {
        "code": nouveau_code(), "chambre_id": ch["id"], "client_id": cl["id"], "type_sejour": corps.type_sejour,
        "date_arrivee": corps.arrivee.isoformat(), "date_depart": depart.isoformat(), "nb_adultes": corps.adultes,
        "nb_enfants": corps.enfants, "statut": "en_attente", "source": "site", "demandes": corps.demandes,
        "montant_total": total, "acompte_demande": -(-total * pct // 100 // 100) * 100, "checkin_at": None, "checkout_at": None,
        "checkin_par_id": None, "checkout_par_id": None, "cree_par_id": None, "cree_le": db.maintenant(), "is_test": False})
    delai = int(reglages.lire("delai_option_heures") or 24)
    automations.declencher("reservation_en_ligne", code=r["code"], client=f"Client {cl['code']}", chambre=ch["numero"], arrivee=r["date_arrivee"],
                           depart=r["date_depart"], montant=total)
    return {"code": r["code"], "montant_total": total, "acompte_demande": r["acompte_demande"], "date_arrivee": r["date_arrivee"],
            "date_depart": r["date_depart"], "chambre": f"{ch['numero']} · {ch['nom']}",
            "expire_le": iso(datetime.utcnow() + timedelta(hours=delai))}


def _verifier(code: str, verification: str) -> dict:
    """Retrouve une réservation avec son code ET l'e-mail ou le téléphone du titulaire (sinon 404 identique)."""
    r = db.un("reservations", {"code": {"$regex": "^" + re.escape(code.strip()) + "$", "$options": "i"}})
    v = (verification or "").strip().lower()
    ok = False
    if r and v:
        cl = db.get("clients", r["client_id"])
        ok = bool(cl) and (v == (cl.get("email") or "").lower() or
                           (len(_chiffres(v)) >= 6 and _chiffres(v)[-8:] == _chiffres(cl.get("telephone", ""))[-8:]))
    if not ok:
        raise HTTPException(404, "Aucune réservation ne correspond à ce code et à cette adresse e-mail ou ce téléphone.")
    return r


def _resume(r: dict) -> dict:
    paye = paye_reservation(r["id"])
    ch, cl = db.get("chambres", r["chambre_id"]), db.get("clients", r["client_id"])
    return {"code": r["code"], "statut": r["statut"], "chambre": f"{ch['numero']} · {ch['nom']}", "chambre_id": r["chambre_id"],
            "type_sejour": r["type_sejour"], "date_arrivee": r["date_arrivee"], "date_depart": r["date_depart"],
            "nb_adultes": r["nb_adultes"], "nb_enfants": r.get("nb_enfants", 0), "montant_total": r["montant_total"], "paye": paye,
            "solde": max(0, r["montant_total"] - paye), "acompte_demande": r.get("acompte_demande", 0),
            "acompte_restant": max(0, r.get("acompte_demande", 0) - paye), "prenom": cl.get("prenom", ""), "nom": cl["nom"],
            "heure_arrivee": reglages.lire("heure_arrivee"), "heure_depart": reglages.lire("heure_depart")}


@router.get("/reservations/{code}")
def consulter(code: str, verification: str, request: Request):
    """Consultation d'une réservation par son titulaire (code + e-mail ou téléphone)."""
    security.limiter(request, "consulter", maxi=20, fenetre=600)
    tarifs.expirer_options()
    return _resume(_verifier(code, verification))


class PaiementPublic(BaseModel):
    verification: str
    mode: str
    numero: str = Field("", max_length=40)  # numéro Mobile Money ou de carte (jamais enregistré)
    montant: int | None = None  # par défaut : l'acompte restant


@router.post("/reservations/{code}/paiement")
def payer(code: str, corps: PaiementPublic, request: Request):
    """Paiement de l'acompte en ligne. PawaPay (si configuré) : renvoie l'adresse de la PAGE DE PAIEMENT hébergée par PawaPay, le paiement
    n'est créé qu'à la confirmation de l'opérateur (rappel ou relecture). Sinon : MODE DÉMONSTRATION, aucun argent n'est débité."""
    security.limiter(request, "payer", maxi=10, fenetre=600)
    r = _verifier(code, corps.verification)
    if r["statut"] not in ("en_attente", "confirmee"):
        raise HTTPException(409, "Cette réservation n'accepte plus de paiement.")
    if pawapay.actif():
        resume = _resume(r)
        montant = corps.montant or resume["acompte_restant"] or resume["solde"]
        if montant <= 0 or montant > resume["solde"]:
            raise HTTPException(400, "Montant invalide (il dépasse le solde du séjour ou il n'y a rien à payer).")
        base = os.getenv("PUBLIC_BASE_URL") or str(request.base_url).rstrip("/")
        client = db.get("clients", r["client_id"]) or {}
        try:
            page = pawapay.creer_page(r, montant, f"{base}/ma-reservation/{r['code']}?depositId={{id}}", corps.numero or client.get("telephone"))
        except RuntimeError as e:
            raise HTTPException(502, str(e))
        return {"fournisseur": "pawapay", "redirect_url": page["redirect_url"], "deposit_id": page["deposit_id"], "montant": montant}
    if corps.mode not in (reglages.lire("paiement_modes_en_ligne") or []):
        raise HTTPException(400, "Mode de paiement non proposé.")
    resume = _resume(r)
    montant = corps.montant or resume["acompte_restant"] or resume["solde"]
    if montant <= 0 or montant > resume["solde"]:
        raise HTTPException(400, "Montant invalide (il dépasse le solde du séjour ou il n'y a rien à payer).")
    if len(_chiffres(corps.numero)) < 8:
        raise HTTPException(400, "Numéro de paiement invalide.")
    ref = _debiter(corps.mode, corps.numero, montant)
    db.inserer("paiements", {"facture_id": None, "reservation_id": r["id"], "montant": montant, "mode": corps.mode, "reference": ref,
                             "statut": "reussi", "source": "en_ligne", "encaisse_par_id": None, "cree_le": db.maintenant(), "is_test": False})
    if r["statut"] == "en_attente" and resume["paye"] + montant >= r.get("acompte_demande", 0):
        db.maj("reservations", r["id"], {"statut": "confirmee"})
        r["statut"] = "confirmee"
    return {**_resume(r), "reference": ref, "montant_paye": montant}


@router.get("/paiements/{deposit_id}")
def etat_paiement(deposit_id: str, verification: str, request: Request):
    """État d'un paiement PawaPay au retour du client sur le site (relit le dépôt chez PawaPay si le rappel n'est pas encore arrivé)."""
    security.limiter(request, "etat_paiement", maxi=60, fenetre=600)
    depot = db.get("depots_pawapay", deposit_id)
    if not depot:
        raise HTTPException(404, "Paiement introuvable.")
    r = _verifier(db.get("reservations", depot["reservation_id"])["code"], verification)
    depot = pawapay.relire(deposit_id) or depot
    r = db.get("reservations", r["id"])
    return {"statut": depot["statut"], "message": depot.get("message"), "reservation": _resume(r)}


def _debiter(mode: str, numero: str, montant: int) -> str:
    """Fournisseur de paiement. « simulation » : succès immédiat sauf numéro se terminant par 0000 (échec de démonstration)."""
    if config.PAIEMENT_FOURNISSEUR != "simulation":
        raise HTTPException(503, "Fournisseur de paiement non configuré.")
    if _chiffres(numero).endswith("0000"):
        raise HTTPException(402, "Paiement refusé par l'opérateur (simulation). Essayez un autre numéro.")
    return "SIM-" + secrets.token_hex(5).upper()


@router.post("/reservations/{code}/annuler")
def annuler(code: str, verification: str, request: Request):
    """Annulation par le client (avant l'arrivée). Un acompte déjà payé est remboursé sur demande à la réception."""
    security.limiter(request, "annuler", maxi=10, fenetre=600)
    r = _verifier(code, verification)
    if r["statut"] not in ("en_attente", "confirmee") or date.fromisoformat(r["date_arrivee"]) <= date.today():
        raise HTTPException(409, "Cette réservation ne peut plus être annulée en ligne : contactez la réception.")
    db.maj("reservations", r["id"], {"statut": "annulee"})
    r["statut"] = "annulee"
    return _resume(r)


# ------------------------------------------------------------------ chat visiteur
class ChatDebut(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    contact: str = Field(min_length=5, max_length=160)  # téléphone ou e-mail
    message: str = Field(min_length=1, max_length=1000)


class ChatMessage(BaseModel):
    corps: str = Field(min_length=1, max_length=1000)


def _nouveau_message(conversation_id: int, direction: str, corps: str) -> None:
    """Enregistre un message du visiteur (entrant) dans la collection `messages`."""
    db.inserer("messages", {
        "conversation_id": conversation_id, "direction": direction, "auteur_id": None, "corps": corps, "media_url": "",
        "media_type": "", "media_nom": "", "reponse_a_id": None, "modele": "", "transfere": False,
        "envoye_at": db.maintenant(), "distribue_at": None, "lu_at": None, "echec_at": None, "is_test": False})


@router.post("/chat")
def chat_debut(corps: ChatDebut, request: Request):
    """Un visiteur écrit à l'hôtel : crée une conversation (canal « site ») visible dans le Centre de Messagerie."""
    security.limiter(request, "chat", maxi=6, fenetre=3600)
    est_mail = "@" in corps.contact
    jeton = secrets.token_urlsafe(24)
    c = db.inserer("conversations", {
        "type": "client", "client_id": None, "titre": corps.nom.strip(), "canal": "site", "jeton_visiteur": jeton,
        "visiteur_email": corps.contact.strip() if est_mail else "", "visiteur_telephone": "" if est_mail else corps.contact.strip(),
        "groupes": [], "bloque": False, "alerte_gerant": True, "dernier_message_at": db.maintenant(), "cree_le": db.maintenant(),
        "is_test": False})
    _nouveau_message(c["id"], "entrant", corps.message.strip())
    return {"jeton": jeton}


def _conv_visiteur(jeton: str) -> dict:
    c = db.un("conversations", {"jeton_visiteur": jeton})
    if not c:
        raise HTTPException(404, "Conversation introuvable.")
    return c


@router.get("/chat/{jeton}")
def chat_lire(jeton: str, apres: int = 0):
    """Messages de la conversation du visiteur ; les réponses de l'hôtel passent à « lu »."""
    c = _conv_visiteur(jeton)
    liste = db.liste("messages", {"conversation_id": c["id"], "_id": {"$gt": apres}}, [("_id", db.ASC)])
    maintenant = db.maintenant()
    for m in liste:
        if m["direction"] == "sortant" and not m.get("lu_at"):
            champs = {"distribue_at": m.get("distribue_at") or maintenant, "lu_at": maintenant}
            db.maj("messages", m["id"], champs)
            m.update(champs)
    return [{"id": m["id"], "de": "hotel" if m["direction"] == "sortant" else "moi", "corps": m["corps"],
             "media_url": m.get("media_url", ""), "quand": iso(m["envoye_at"])} for m in liste]


@router.post("/chat/{jeton}/messages")
def chat_ecrire(jeton: str, corps: ChatMessage, request: Request):
    """Message du visiteur dans sa conversation."""
    security.limiter(request, "chat_msg", maxi=40, fenetre=600)
    c = _conv_visiteur(jeton)
    if c.get("bloque"):
        raise HTTPException(409, "Conversation fermée.")
    _nouveau_message(c["id"], "entrant", corps.corps.strip())
    db.maj("conversations", c["id"], {"dernier_message_at": db.maintenant()})
    return {"ok": True}
