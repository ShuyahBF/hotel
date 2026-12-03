"""SMS de paiement mobile (lot 19) : le terminal envoie les SMS reçus, le serveur les analyse et les range « à vérifier ».

Règle : un SMS n'encaisse JAMAIS tout seul. Une personne confirme (choix de la facture), rejette ou ignore.
Seuls les SMS qui annoncent un paiement reçu avec un montant sont gardés ; les autres sont comptés puis jetés.
"""
import hashlib
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import exiger
from ..serial import s_facture
from ..sms_paiement import analyser, suggerer
from .auth import audit
from .paiements import PaiementIn, encaisser

router = APIRouter(prefix="/api", tags=["sms-paiements"])


class SmsIn(BaseModel):
    expediteur: str = Field(max_length=40)
    texte: str = Field(max_length=600)
    recu_le: datetime
    source: str = Field("sms", max_length=20)        # « sms » ou « notification » (lecture application fermée)


class LotIn(BaseModel):
    sms: list[SmsIn] = Field(max_length=200)


class ConfirmerIn(BaseModel):
    facture_id: int


def _naif(d: datetime) -> datetime:
    return d.replace(tzinfo=None) if d.tzinfo is None else d.astimezone(timezone.utc).replace(tzinfo=None)


def _empreinte(s: SmsIn) -> str:
    return hashlib.sha256(f"{s.expediteur}|{_naif(s.recu_le).isoformat()}|{s.texte}".encode()).hexdigest()


def _factures_ouvertes(u: dict) -> list[dict]:
    """Factures émises avec un solde à payer, avec le téléphone du client (pour le rapprochement)."""
    docs = [f for f in db.liste("factures", {"type": "facture", "statut": {"$ne": "annulee"}}, [("id", db.DESC)], limite=400)]
    clients = db.par_ids("clients", [f["client_id"] for f in docs])
    res = []
    for f in docs:
        solde = s_facture(f, u)["solde"]
        if solde > 0:
            res.append({"id": f["id"], "numero": f["numero"], "solde": solde, "tel": clients.get(f["client_id"], {}).get("telephone", "") or ""})
    return res


@router.post("/sms-paiements/lot")
def recevoir(corps: LotIn, u: dict = Depends(exiger("paiements", True))):
    """Reçoit des SMS lus par le terminal : garde les paiements reçus (sans doublon), jette le reste."""
    gardes = doublons = ignores = 0
    maintenant = datetime.utcnow()
    for s in corps.sms:
        a = analyser(s.expediteur, s.texte)
        if not a:
            ignores += 1
            continue
        h = _empreinte(s)
        quand = _naif(s.recu_le)
        if db.un("sms_paiements", {"empreinte": h}):
            doublons += 1
            continue
        # Une notification qui double un SMS déjà reçu (même montant et même opérateur, à 2 minutes près) n'est gardée qu'une fois, comme dans auRor
        if db.un("sms_paiements", {"montant": a["montant"], "mode": a["mode"], "recu_le": {"$gte": quand - timedelta(minutes=2), "$lte": quand + timedelta(minutes=2)}}):
            doublons += 1
            continue
        db.inserer("sms_paiements", {"empreinte": h, "expediteur": s.expediteur, "texte": s.texte, "recu_le": quand, "source": s.source, **a,
                                     "statut": "a_verifier", "facture_id": None, "paiement_id": None, "recu_serveur_le": maintenant, "envoye_par_id": u["id"]})
        gardes += 1
    return {"gardes": gardes, "doublons": doublons, "ignores": ignores}


@router.get("/sms-paiements")
def liste(statut: str = "a_verifier", u: dict = Depends(exiger("paiements"))):
    """SMS d'un statut donné, avec les factures proposées (rapprochement par montant, téléphone, numéro cité)."""
    filtre = {} if statut == "tous" else {"statut": statut}
    docs = db.liste("sms_paiements", filtre, [("recu_le", db.DESC)], limite=300)
    ouvertes = _factures_ouvertes(u) if statut == "a_verifier" else []
    return {"sms": [{"id": d["id"], "expediteur": d["expediteur"], "texte": d["texte"], "recu_le": d["recu_le"].isoformat(), "montant": d["montant"], "mode": d["mode"],
                     "reference": d["reference"], "tel": d["tel"], "solde": d.get("solde"), "statut": d["statut"], "paiement_id": d.get("paiement_id"),
                     "propositions": suggerer(d, ouvertes) if statut == "a_verifier" else []} for d in docs],
            "a_verifier": db.compter("sms_paiements", {"statut": "a_verifier"}),
            # Récapitulatif comme dans « Lecture des SMS » d'auRor : nombre de SMS par statut et, par opérateur, nombre et total des paiements gardés
            "compteurs": {k: db.compter("sms_paiements", {"statut": k}) for k in ("a_verifier", "confirme", "rejete", "ignore")},
            "operateurs": _resume_operateurs()}


def _resume_operateurs() -> list[dict]:
    par: dict[str, dict] = {}
    for d in db.liste("sms_paiements", {}, [("recu_le", db.DESC)], limite=2000):
        o = par.setdefault(d["mode"], {"mode": d["mode"], "nb": 0, "total": 0, "confirmes": 0})
        o["nb"] += 1; o["total"] += d["montant"]
        if d["statut"] == "confirme":
            o["confirmes"] += 1
    return sorted(par.values(), key=lambda o: -o["nb"])


def _en_attente(sid: int) -> dict:
    d = db.get("sms_paiements", sid)
    if not d or d["statut"] != "a_verifier":
        raise HTTPException(409, "SMS introuvable ou déjà traité.")
    return d


@router.post("/sms-paiements/{sid}/confirmer")
def confirmer(sid: int, corps: ConfirmerIn, u: dict = Depends(exiger("paiements", True))):
    """Une PERSONNE confirme : le paiement est enregistré sur la facture choisie, à l'heure réelle du SMS."""
    d = _en_attente(sid)
    p = encaisser(PaiementIn(facture_id=corps.facture_id, montant=d["montant"], mode=d["mode"], reference=d["reference"] or f"SMS {d['id']}",
                             encaisse_le=d["recu_le"]), u)
    db.maj("paiements", p["id"], {"source": "sms", "sms_id": sid, "hors_ligne": False})
    db.maj("sms_paiements", sid, {"statut": "confirme", "facture_id": corps.facture_id, "paiement_id": p["id"], "traite_par_id": u["id"]})
    audit(u["id"], "sms_paiement_confirme", f"{d['montant']} {d['mode']}")
    return {"ok": True, "paiement_id": p["id"]}


@router.post("/sms-paiements/{sid}/{action}")
def classer(sid: int, action: str, u: dict = Depends(exiger("paiements", True))):
    """Rejette (ce n'est pas un paiement du client) ou ignore (sans suite) un SMS."""
    if action not in ("rejeter", "ignorer"):
        raise HTTPException(404, "Action inconnue.")
    _en_attente(sid)
    db.maj("sms_paiements", sid, {"statut": "rejete" if action == "rejeter" else "ignore", "traite_par_id": u["id"]})
    return {"ok": True}
