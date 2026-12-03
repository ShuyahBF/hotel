"""Lot 11 — Blanchisserie et pressing (module « blanchisserie »), prévu pour plusieurs pressings (usage multi-pressing, application Android).
 - Pressings : chaque pressing a ses tarifs, ses tickets (numérotés par pressing) et ses agents. Un agent rattaché à un pressing ne voit QUE ce pressing.
 - Tickets : dépôt de linge (client de l'hôtel imputé sur la chambre, ou client de passage payant), suivi reçu → en traitement → prêt → remis, acompte et solde.
 - Le client est prévenu par WhatsApp quand le linge est prêt (si WhatsApp est actif).
La même API sert le site et l'application Android (jeton + en-tête X-Cle-Idempotence pour le rejeu hors connexion)."""
import re
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, reglages, whatsapp
from ..security import exiger, voit_identites, DIRECTION
from .auth import audit

router = APIRouter(prefix="/api", tags=["pressing"])

PRESTATIONS = {"lavage": "Lavage", "repassage": "Repassage", "lavage_repassage": "Lavage + repassage", "nettoyage_sec": "Nettoyage à sec", "detachage": "Détachage"}
STATUTS = {"recu": "Reçu", "en_traitement": "En traitement", "pret": "Prêt", "remis": "Remis", "annule": "Annulé"}
SUITE = {"traiter": ("en_traitement", {"recu"}), "pret": ("pret", {"recu", "en_traitement"}), "remettre": ("remis", {"pret"}), "annuler": ("annule", {"recu", "en_traitement", "pret"})}
MAJORATION_URGENT = 50  # % ajoutés pour un traitement urgent


class PressingIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    code: str = Field(min_length=2, max_length=6, pattern=r"^[A-Za-z0-9]+$")   # préfixe des tickets
    adresse: str = Field("", max_length=200)
    telephone: str = Field("", max_length=40)
    actif: bool = True


class TarifIn(BaseModel):
    pressing_id: int | None = None   # None = tarif commun à tous les pressings
    article: str = Field(min_length=2, max_length=80)
    prestation: str
    prix: int = Field(ge=0, le=10_000_000)
    delai_heures: int = Field(48, ge=1, le=720)


class LigneTicket(BaseModel):
    article: str = Field(min_length=1, max_length=80)
    prestation: str
    quantite: int = Field(1, ge=1, le=500)
    pu: int | None = None            # prix unitaire (par défaut : tarif du pressing, sinon à saisir)


class TicketIn(BaseModel):
    pressing_id: int
    reservation_id: int | None = None      # client de l'hôtel en séjour : imputé sur la chambre
    client_nom: str = Field("", max_length=80)       # client de passage (si pas de séjour)
    client_telephone: str = Field("", max_length=30)
    lignes: list[LigneTicket] = Field(min_length=1, max_length=100)
    urgent: bool = False
    acompte: int = Field(0, ge=0, le=100_000_000)
    mode_acompte: str = "especes"
    prevu_le: date | None = None
    notes: str = Field("", max_length=300)


def _pressing_visible(u: dict) -> int | None:
    """Pressing auquel l'utilisateur est rattaché (None = tous : direction et personnel de l'hôtel)."""
    return u.get("pressing_id")


def _acces(u: dict, pressing_id: int) -> None:
    pid = _pressing_visible(u)
    if pid and pid != pressing_id:
        raise HTTPException(403, "Ce pressing n'est pas le vôtre.")


# ----------------------------------------------------------------- pressings
@router.get("/pressings")
def pressings(u: dict = Depends(exiger("blanchisserie"))):
    pid = _pressing_visible(u)
    f = {"_id": pid} if pid else None
    return db.liste("pressings", f, [("_id", db.ASC)])


@router.post("/pressings")
def creer_pressing(corps: PressingIn, u: dict = Depends(exiger("blanchisserie", True))):
    if u["role"] not in DIRECTION or _pressing_visible(u):
        raise HTTPException(403, "La création d'un pressing est réservée à la direction.")
    code = corps.code.upper()
    if db.existe("pressings", {"code": code}):
        raise HTTPException(409, "Ce code de pressing existe déjà.")
    p = db.inserer("pressings", {**corps.model_dump(), "code": code, "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "pressing_cree", code)
    return p


@router.put("/pressings/{pid}")
def modifier_pressing(pid: int, corps: PressingIn, u: dict = Depends(exiger("blanchisserie", True))):
    if u["role"] not in DIRECTION or _pressing_visible(u):
        raise HTTPException(403, "La modification d'un pressing est réservée à la direction.")
    p = db.get("pressings", pid)
    if not p:
        raise HTTPException(404, "Pressing introuvable.")
    db.maj("pressings", pid, {**corps.model_dump(), "code": p["code"]})  # le code ne change jamais (tickets déjà numérotés)
    return db.get("pressings", pid)


@router.put("/pressings/{pid}/agents/{uid}")
def rattacher_agent(pid: int, uid: int, u: dict = Depends(exiger("blanchisserie", True))):
    """Rattache un membre du personnel à un pressing (il ne verra plus que lui) ; pid = 0 pour le détacher."""
    if u["role"] not in DIRECTION or _pressing_visible(u):
        raise HTTPException(403, "Réservé à la direction.")
    agent = db.get("utilisateurs", uid)
    if not agent or (pid and not db.get("pressings", pid)):
        raise HTTPException(404, "Agent ou pressing introuvable.")
    db.maj("utilisateurs", uid, {"pressing_id": pid or None})
    audit(u["id"], "agent_pressing", f"{uid}→{pid}")
    return {"ok": True}


# ----------------------------------------------------------------- tarifs
@router.get("/pressing/tarifs")
def tarifs(pressing_id: int | None = None, u: dict = Depends(exiger("blanchisserie"))):
    """Tarifs applicables : ceux du pressing, complétés par les tarifs communs."""
    pid = _pressing_visible(u) or pressing_id
    f = {"pressing_id": {"$in": [None, pid]}} if pid else None
    return {"prestations": PRESTATIONS, "tarifs": db.liste("tarifs_pressing", f, [("_id", db.ASC)])}


@router.post("/pressing/tarifs")
def creer_tarif(corps: TarifIn, u: dict = Depends(exiger("blanchisserie", True))):
    if corps.prestation not in PRESTATIONS:
        raise HTTPException(400, "Prestation inconnue.")
    pid = _pressing_visible(u) or corps.pressing_id
    if _pressing_visible(u) and corps.pressing_id not in (None, _pressing_visible(u)):
        raise HTTPException(403, "Ce pressing n'est pas le vôtre.")
    if _pressing_visible(u):
        corps.pressing_id = pid  # un agent de pressing ne crée pas de tarif commun
    return db.inserer("tarifs_pressing", {**corps.model_dump(), "cree_le": db.maintenant()})


@router.delete("/pressing/tarifs/{tid}")
def supprimer_tarif(tid: int, u: dict = Depends(exiger("blanchisserie", True))):
    t = db.get("tarifs_pressing", tid)
    if not t:
        raise HTTPException(404, "Tarif introuvable.")
    if _pressing_visible(u) and t.get("pressing_id") != _pressing_visible(u):
        raise HTTPException(403, "Ce tarif n'est pas celui de votre pressing.")
    db.supprimer("tarifs_pressing", {"_id": tid})
    return {"supprime": True}


# ----------------------------------------------------------------- tickets
def _prix(pressing_id: int, l: LigneTicket) -> tuple[int, int]:
    """(prix unitaire, délai en heures) d'une ligne : tarif du pressing, sinon tarif commun ; prix saisi à la main = délai standard de 48 h."""
    cand = [t for t in db.liste("tarifs_pressing", {"pressing_id": {"$in": [None, pressing_id]}}) if t["article"].lower() == l.article.lower() and t["prestation"] == l.prestation]
    if l.pu is not None:
        return l.pu, (cand[0]["delai_heures"] if cand else 48)
    if not cand:
        raise HTTPException(400, f"Pas de tarif pour « {l.article} » ({PRESTATIONS.get(l.prestation, l.prestation)}) : saisissez le prix.")
    cand.sort(key=lambda t: t["pressing_id"] is None)  # le tarif du pressing l'emporte sur le tarif commun
    return cand[0]["prix"], cand[0]["delai_heures"]


def _montrer(t: dict, u: dict, cache: dict) -> dict:
    """Ticket pour l'écran : chambre du séjour ; le nom d'un client de passage est visible de la direction et de l'agent de son pressing."""
    r = cache["res"].get(t.get("reservation_id")) if t.get("reservation_id") else None
    ch = cache["ch"].get(r["chambre_id"]) if r else None
    cl = cache["cl"].get(r["client_id"]) if r else None
    t["chambre"] = ch["numero"] if ch else ""
    voit = voit_identites(u) or bool(_pressing_visible(u))
    if cl:
        t["client"] = f"{cl['nom']} {cl.get('prenom', '')}".strip() if voit_identites(u) else f"Client {cl['code']}"
    else:
        t["client"] = (t.get("client_nom") or "") if voit else f"Client {t['numero']}"
    if not voit:
        t["client_telephone"] = ""
    t["solde"] = t["total"] - t["acompte"] if t["mode_paiement"] != "chambre" else 0
    return t


@router.get("/pressing/tickets")
def tickets(pressing_id: int | None = None, statut: str | None = None, jour: date | None = None, u: dict = Depends(exiger("blanchisserie"))):
    f: dict = {}
    pid = _pressing_visible(u) or pressing_id
    if pid:
        f["pressing_id"] = pid
    if statut == "en_cours":
        f["statut"] = {"$in": ["recu", "en_traitement", "pret"]}
    elif statut:
        f["statut"] = statut
    if jour:
        f["jour"] = jour.isoformat()
    lignes = db.liste("tickets_pressing", f or None, [("_id", db.DESC)], 300)
    res = db.par_ids("reservations", {t["reservation_id"] for t in lignes if t.get("reservation_id")})
    cache = {"res": res, "ch": db.par_ids("chambres", {r["chambre_id"] for r in res.values()}), "cl": db.par_ids("clients", {r["client_id"] for r in res.values()})}
    return [_montrer(t, u, cache) for t in lignes]


@router.post("/pressing/tickets")
def deposer(corps: TicketIn, u: dict = Depends(exiger("blanchisserie", True))):
    """Dépôt de linge : prix relevés au dépôt, majoration urgence, numéro propre au pressing."""
    _acces(u, corps.pressing_id)
    p = db.get("pressings", corps.pressing_id)
    if not p or not p["actif"]:
        raise HTTPException(404, "Pressing introuvable ou inactif.")
    for l in corps.lignes:
        if l.prestation not in PRESTATIONS:
            raise HTTPException(400, f"Prestation inconnue : {l.prestation}.")
    r = db.get("reservations", corps.reservation_id) if corps.reservation_id else None
    if corps.reservation_id and (not r or r["statut"] != "arrivee"):
        raise HTTPException(409, "Le séjour n'est pas en cours : impossible d'imputer sur la chambre.")
    if not r and not corps.client_nom.strip():
        raise HTTPException(400, "Indiquez le nom du client (ou choisissez un séjour en cours).")
    prix = [_prix(p["id"], l) for l in corps.lignes]
    lignes = [{"article": l.article, "prestation": l.prestation, "quantite": l.quantite, "pu": pu} for l, (pu, _) in zip(corps.lignes, prix)]
    sous_total = sum(l["pu"] * l["quantite"] for l in lignes)
    supplement = round(sous_total * MAJORATION_URGENT / 100) if corps.urgent else 0
    total = sous_total + supplement
    mode = "chambre" if r else "comptoir"
    if mode == "chambre" and corps.acompte:
        raise HTTPException(400, "Pas d'acompte pour un linge imputé sur la chambre.")
    if corps.acompte > total:
        raise HTTPException(400, "L'acompte dépasse le total.")
    seq = (db.maximum("tickets_pressing", "sequence", {"pressing_id": p["id"]}) or 0) + 1
    delai = max(d for _, d in prix)  # le délai le plus long des prestations demandées
    prevu = corps.prevu_le or (db.maintenant() + timedelta(hours=24 if corps.urgent else delai)).date()
    t = db.inserer("tickets_pressing", {
        "pressing_id": p["id"], "sequence": seq, "numero": f"{p['code']}-{seq:06d}", "reservation_id": corps.reservation_id, "client_nom": corps.client_nom.strip(),
        "client_telephone": corps.client_telephone.strip(), "lignes": lignes, "urgent": corps.urgent, "supplement": supplement, "total": total,
        "acompte": corps.acompte, "mode_acompte": corps.mode_acompte, "mode_paiement": mode, "statut": "recu", "jour": db.aujourdhui(), "prevu_le": prevu.isoformat(),
        "notes": corps.notes, "facture_id": None, "solde_regle": False, "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "ticket_pressing", f"{t['numero']} {total} FCFA")
    return t


def _prevenir_client(t: dict) -> None:
    """Prévient le client par WhatsApp que son linge est prêt (sans jamais faire échouer l'opération)."""
    try:
        tel = t.get("client_telephone")
        if not tel and t.get("reservation_id"):
            r = db.get("reservations", t["reservation_id"])
            cl = db.get("clients", r["client_id"]) if r else None
            tel = (cl or {}).get("telephone")
        if tel and whatsapp.actif():
            p = db.get("pressings", t["pressing_id"]) or {}
            whatsapp.envoyer_texte(tel, f"{p.get('nom', reglages.lire('hotel_nom'))} : votre linge (ticket {t['numero']}) est prêt. Merci !")
    except Exception:  # noqa: BLE001 — une notification ratée ne bloque jamais le pressing
        pass


# Le règlement est déclaré AVANT la route générique {action} (sinon « regler » serait pris pour une action)
class ReglementIn(BaseModel):
    mode: str = "especes"


@router.post("/pressing/tickets/{tid}/regler")
def regler_solde(tid: int, corps: ReglementIn, u: dict = Depends(exiger("blanchisserie", True))):
    """Encaisse le solde d'un client de passage (au comptoir)."""
    t = db.get("tickets_pressing", tid)
    if not t:
        raise HTTPException(404, "Ticket introuvable.")
    _acces(u, t["pressing_id"])
    if t["mode_paiement"] != "comptoir" or t.get("solde_regle") or t["statut"] == "annule":
        raise HTTPException(409, "Rien à régler sur ce ticket.")
    db.maj("tickets_pressing", tid, {"solde_regle": True, "mode_solde": corps.mode, "regle_le": db.maintenant()})
    audit(u["id"], "pressing_reglement", f"{t['numero']} {t['total'] - t['acompte']} FCFA")
    return db.get("tickets_pressing", tid)


@router.post("/pressing/tickets/{tid}/{action}")
def avancer(tid: int, action: str, u: dict = Depends(exiger("blanchisserie", True))):
    """Fait avancer le ticket : traiter → prêt → remettre, ou annuler. À la remise d'un client de passage, le solde doit être réglé."""
    if action not in SUITE:
        raise HTTPException(404, "Action inconnue.")
    t = db.get("tickets_pressing", tid)
    if not t:
        raise HTTPException(404, "Ticket introuvable.")
    _acces(u, t["pressing_id"])
    cible, depuis = SUITE[action]
    if t["statut"] not in depuis:
        raise HTTPException(409, f"Impossible : le ticket est « {STATUTS[t['statut']].lower()} ».")
    if cible == "remis" and t["mode_paiement"] == "comptoir" and t["total"] - t["acompte"] > 0 and not t.get("solde_regle"):
        raise HTTPException(409, f"Solde de {t['total'] - t['acompte']} FCFA à régler avant la remise.")
    db.maj("tickets_pressing", tid, {"statut": cible, "maj_le": db.maintenant()})
    t = db.get("tickets_pressing", tid)
    if cible == "pret":
        _prevenir_client(t)
    return t


@router.get("/pressing/resume")
def resume(pressing_id: int | None = None, jour: date | None = None, u: dict = Depends(exiger("blanchisserie"))):
    """Journée d'un pressing (ou de tous) : tickets déposés, remis, en cours, chiffre d'affaires encaissé ou imputé."""
    j = (jour or date.today()).isoformat()
    pid = _pressing_visible(u) or pressing_id
    f = {"pressing_id": pid} if pid else {}
    deposes = db.liste("tickets_pressing", {**f, "jour": j, "statut": {"$ne": "annule"}})
    return {"jour": j, "deposes": len(deposes), "chiffre": sum(t["total"] for t in deposes),
            "impute_chambre": sum(t["total"] for t in deposes if t["mode_paiement"] == "chambre"),
            "encaisse_comptoir": sum((t["total"] if t.get("solde_regle") else t["acompte"]) for t in deposes if t["mode_paiement"] == "comptoir"),
            "en_cours": db.compter("tickets_pressing", {**f, "statut": {"$in": ["recu", "en_traitement", "pret"]}}),
            "en_retard": db.compter("tickets_pressing", {**f, "statut": {"$in": ["recu", "en_traitement"]}, "prevu_le": {"$lt": j}}),
            "par_prestation": _par_prestation(deposes)}


def _par_prestation(tickets: list[dict]) -> list[dict]:
    res: dict = {}
    for t in tickets:
        for l in t["lignes"]:
            r = res.setdefault(l["prestation"], {"prestation": PRESTATIONS.get(l["prestation"], l["prestation"]), "pieces": 0, "total": 0})
            r["pieces"] += l["quantite"]
            r["total"] += l["pu"] * l["quantite"]
    return sorted(res.values(), key=lambda x: -x["total"])
