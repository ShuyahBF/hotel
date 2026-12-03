"""Enquêtes de satisfaction : lien envoyé au client (WhatsApp) pendant ou en fin de séjour ; notes de l'hôtel, de la chambre, du personnel,
des services, commentaire. Page publique /enquete/{jeton} (jeton aléatoire, une seule réponse) ; tableau de bord et statistiques pour la direction.
Confidentialité : le tableau de bord ne montre que le code client et la chambre, jamais le nom, sauf aux rôles qui voient les identités."""
import os
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import automations, db, reglages, security, whatsapp
from ..anonymisation import nom_client
from ..security import exiger
from ..serial import iso
from .auth import audit

router = APIRouter(prefix="/api", tags=["enquetes"])

# Critères notés de 1 à 5 : clé → libellé
CRITERES = {"hotel": "L'hôtel en général", "chambre": "La chambre et sa propreté", "personnel": "Le personnel (accueil, courtoisie)",
            "services": "Les services (restauration, ménage…)", "prix": "Le rapport qualité / prix"}
SEUIL_ALERTE = 2  # une note moyenne ≤ 2 prévient le responsable (automation « avis_negatif »)


class ReponseIn(BaseModel):
    notes: dict[str, int]
    recommande: bool | None = None
    commentaire: str = Field("", max_length=1000)


def _adresse(jeton: str) -> str:
    base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    return f"{base}/enquete/{jeton}"


def creer_et_envoyer(r: dict, moment: str, envoyer: bool = True) -> dict:
    """Crée (ou réutilise l'enquête non répondue du séjour) et envoie le lien au client par WhatsApp si possible.
    Retourne {lien, envoye, erreur}. Ne lève jamais d'exception d'envoi."""
    e = db.un("enquetes", {"reservation_id": r["id"], "repondu_le": None})
    if not e:
        e = db.inserer("enquetes", {"reservation_id": r["id"], "client_id": r["client_id"], "chambre_id": r["chambre_id"], "jeton": secrets.token_urlsafe(16),
                                    "moment": moment, "cree_le": db.maintenant(), "envoye_le": None, "repondu_le": None, "notes": {}, "moyenne": None,
                                    "recommande": None, "commentaire": "", "is_test": bool(r.get("is_test"))})
    res = {"lien": _adresse(e["jeton"]), "envoye": False, "erreur": ""}
    cl = db.get("clients", r["client_id"])
    if not envoyer:
        return res
    if not (cl.get("telephone") or "").strip():
        res["erreur"] = "Le client n'a pas de numéro de téléphone : remettez-lui le lien."
    elif not whatsapp.actif():
        res["erreur"] = "WhatsApp n'est pas actif : remettez le lien au client."
    else:
        try:
            quand = "pendant votre séjour" if moment == "sejour" else "suite à votre séjour"
            whatsapp.envoyer_texte(cl["telephone"], f"Merci d'avoir choisi {reglages.lire('hotel_nom')} ! Donnez-nous votre avis {quand} (1 minute) : {res['lien']}")
            db.maj("enquetes", e["id"], {"envoye_le": db.maintenant()})
            res["envoye"] = True
        except Exception as ex:  # noqa: BLE001
            res["erreur"] = f"Envoi impossible ({str(ex)[:100]}) : remettez le lien au client."
    return res


# ------------------------------------------------------------------ public (le client, avec son lien)
def _enquete_publique(jeton: str) -> dict:
    e = db.un("enquetes", {"jeton": jeton}) if jeton and len(jeton) >= 10 else None
    if not e:
        raise HTTPException(404, "Lien d'enquête inconnu.")
    return e


@router.get("/public/enquetes/{jeton}")
def lire_publique(jeton: str, request: Request):
    """Données affichées sur la page d'enquête : hôtel, séjour, critères, déjà répondu ?"""
    security.limiter(request, "enquete-lire", maxi=60, fenetre=600)
    e = _enquete_publique(jeton)
    r, ch = db.get("reservations", e["reservation_id"]), db.get("chambres", e["chambre_id"])
    return {"hotel": reglages.lire("hotel_nom"), "slogan": reglages.lire("hotel_slogan"), "chambre": ch["numero"], "arrivee": r["date_arrivee"], "depart": r["date_depart"],
            "criteres": [{"cle": k, "libelle": v} for k, v in CRITERES.items()], "deja_repondu": bool(e.get("repondu_le"))}


@router.post("/public/enquetes/{jeton}")
def repondre(jeton: str, corps: ReponseIn, request: Request):
    """Enregistre la réponse (une seule fois). Notes de 1 à 5 ; l'avis général est obligatoire."""
    security.limiter(request, "enquete-repondre", maxi=20, fenetre=600)
    e = _enquete_publique(jeton)
    if e.get("repondu_le"):
        raise HTTPException(409, "Merci, vous avez déjà répondu à cette enquête.")
    notes = {k: v for k, v in corps.notes.items() if k in CRITERES}
    if "hotel" not in notes:
        raise HTTPException(400, "Donnez au moins une note générale pour l'hôtel.")
    if any(not 1 <= v <= 5 for v in notes.values()):
        raise HTTPException(400, "Les notes vont de 1 à 5.")
    moyenne = round(sum(notes.values()) / len(notes), 2)
    db.maj("enquetes", e["id"], {"notes": notes, "moyenne": moyenne, "recommande": corps.recommande, "commentaire": corps.commentaire.strip(), "repondu_le": db.maintenant()})
    r, ch = db.get("reservations", e["reservation_id"]), db.get("chambres", e["chambre_id"])
    if moyenne <= SEUIL_ALERTE:
        cl = db.get("clients", e["client_id"])
        automations.declencher("avis_negatif", client=f"Client {cl['code']}", chambre=ch["numero"], montant=moyenne, extrait=corps.commentaire.strip()[:120])
    return {"ok": True}


# ------------------------------------------------------------------ direction / réception
@router.post("/reservations/{rid}/enquete")
def envoyer(rid: int, u: dict = Depends(exiger("satisfaction", True))):
    """Envoie (ou renvoie) le lien d'enquête au client d'un séjour, pendant ou après le séjour."""
    r = db.get("reservations", rid)
    if not r or r["statut"] not in ("arrivee", "depart"):
        raise HTTPException(409, "L'enquête se fait pendant ou après le séjour.")
    res = creer_et_envoyer(r, "sejour" if r["statut"] == "arrivee" else "fin")
    audit(u["id"], "enquete_envoyee", r["code"])
    return res


@router.get("/enquetes")
def lister(u: dict = Depends(exiger("satisfaction"))):
    """Statistiques (moyenne par critère, par mois, recommandation) et dernières réponses ; identités masquées selon le rôle."""
    repondues = db.liste("enquetes", {"repondu_le": {"$ne": None}}, [("repondu_le", db.DESC)], 500)
    envoyees = db.compter("enquetes")
    moy = {k: [e["notes"][k] for e in repondues if k in e["notes"]] for k in CRITERES}
    par_mois: dict = {}
    for e in repondues:
        m = iso(e["repondu_le"])[:7]
        par_mois.setdefault(m, []).append(e["moyenne"])
    clients = db.par_ids("clients", [e["client_id"] for e in repondues[:100]])
    chambres = db.par_ids("chambres", [e["chambre_id"] for e in repondues[:100]])
    rec = [e["recommande"] for e in repondues if e.get("recommande") is not None]
    return {"envoyees": envoyees, "repondues": len(repondues), "taux_reponse": round(100 * len(repondues) / envoyees) if envoyees else 0,
            "moyenne": round(sum(e["moyenne"] for e in repondues) / len(repondues), 2) if repondues else None,
            "criteres": [{"cle": k, "libelle": v, "moyenne": round(sum(moy[k]) / len(moy[k]), 2) if moy[k] else None, "nb": len(moy[k])} for k, v in CRITERES.items()],
            "recommandation_pct": round(100 * sum(1 for x in rec if x) / len(rec)) if rec else None,
            "par_mois": [{"mois": m, "moyenne": round(sum(v) / len(v), 2), "nb": len(v)} for m, v in sorted(par_mois.items())],
            "reponses": [{"id": e["id"], "date": iso(e["repondu_le"]), "client": nom_client(clients.get(e["client_id"]), u), "chambre": chambres[e["chambre_id"]]["numero"],
                          "moment": e["moment"], "moyenne": e["moyenne"], "notes": e["notes"], "recommande": e.get("recommande"), "commentaire": e.get("commentaire", "")}
                         for e in repondues[:100]]}
