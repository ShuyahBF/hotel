"""Lot 13 — Téléphone et communications (module « telephonie »).
 - Postes : annuaire des numéros internes (chambres et services).
 - Appels : relevé des appels des chambres (saisie ou import depuis le standard téléphonique), classés (interne, local, mobile, national, international),
   tarifés à la minute et imputés sur le séjour ; le numéro composé n'est JAMAIS gardé en entier (masqué).
 - Réveils : réveils téléphoniques programmés pour les clients en séjour, liste « à passer » pour la réception.
 - Messages : messages laissés pour un client en séjour, transmis par WhatsApp si disponible."""
import math
import re
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, reglages, whatsapp
from ..security import exiger
from .auth import audit

router = APIRouter(prefix="/api", tags=["telephonie"])

CATEGORIES = {"interne": "Interne", "local": "Local (fixe)", "mobile": "Mobile", "national": "National", "international": "International"}
# Tarif par défaut (FCFA par minute, franchise en secondes) : modifiable par la direction
TARIFS_DEFAUT = {"interne": (0, 0), "local": (50, 10), "mobile": (100, 10), "national": (150, 10), "international": (600, 10)}
STATUTS_REVEIL = {"programme": "Programmé", "fait": "Fait", "sans_reponse": "Sans réponse", "annule": "Annulé"}


def classer(numero: str) -> str:
    """Catégorie d'un numéro composé : interne (poste court), international (00 / + hors 226), mobile (5, 6, 7), fixe local (2) ; sinon national."""
    n = re.sub(r"[^\d+]", "", numero or "")
    if n.startswith("+"):
        n = "00" + n[1:]
    if len(n) <= 4:
        return "interne"
    if n.startswith("00226"):
        n = n[5:]
    elif n.startswith("00"):
        return "international"
    if len(n) == 8:
        return "mobile" if n[0] in "567" else "local" if n[0] == "2" else "national"
    return "national"


def masquer(numero: str) -> str:
    """Numéro composé masqué : gardé seulement le début et les 2 derniers chiffres (jamais le numéro complet)."""
    n = re.sub(r"[^\d+]", "", numero or "")
    return n if len(n) <= 4 else f"{n[:4]}••••{n[-2:]}"


def tarifs_courants() -> dict:
    res = {k: {"prix_minute": v[0], "franchise": v[1]} for k, v in TARIFS_DEFAUT.items()}
    for t in db.liste("tarifs_appels"):
        res[t["categorie"]] = {"prix_minute": t["prix_minute"], "franchise": t["franchise"]}
    return res


def montant_appel(categorie: str, duree_s: int) -> int:
    """Prix de l'appel : gratuit sous la franchise, sinon minute entamée × prix de la minute."""
    t = tarifs_courants()[categorie]
    return 0 if duree_s <= t["franchise"] else math.ceil(duree_s / 60) * t["prix_minute"]


# ----------------------------------------------------------------- tarifs
class TarifAppel(BaseModel):
    prix_minute: int = Field(ge=0, le=100_000)
    franchise: int = Field(10, ge=0, le=300)


@router.get("/telephonie/tarifs")
def tarifs(u: dict = Depends(exiger("telephonie"))):
    return {"categories": CATEGORIES, "tarifs": tarifs_courants()}


@router.put("/telephonie/tarifs/{categorie}")
def fixer_tarif(categorie: str, corps: TarifAppel, u: dict = Depends(exiger("telephonie", True))):
    if categorie not in CATEGORIES:
        raise HTTPException(404, "Catégorie inconnue.")
    if u["role"] not in ("super_admin", "admin", "gerant"):
        raise HTTPException(403, "Les tarifs d'appels sont réservés à la direction.")
    db.col("tarifs_appels").replace_one({"categorie": categorie}, {"categorie": categorie, **corps.model_dump()}, upsert=True)
    audit(u["id"], "tarif_appel", f"{categorie} {corps.prix_minute}/min")
    return tarifs_courants()[categorie]


# ----------------------------------------------------------------- postes
class PosteIn(BaseModel):
    numero: str = Field(min_length=1, max_length=10, pattern=r"^[0-9*#]+$")
    libelle: str = Field(min_length=2, max_length=60)      # « Réception », « Restaurant »…
    chambre_id: int | None = None                           # poste d'une chambre
    actif: bool = True


@router.get("/telephonie/postes")
def postes(u: dict = Depends(exiger("telephonie"))):
    lignes = db.liste("postes_tel", None, [("numero", db.ASC)])
    ch = db.par_ids("chambres", {p["chambre_id"] for p in lignes if p.get("chambre_id")})
    for p in lignes:
        p["chambre"] = (ch.get(p.get("chambre_id")) or {}).get("numero", "")
    return lignes


@router.post("/telephonie/postes")
def creer_poste(corps: PosteIn, u: dict = Depends(exiger("telephonie", True))):
    if db.existe("postes_tel", {"numero": corps.numero}):
        raise HTTPException(409, "Ce numéro de poste existe déjà.")
    if corps.chambre_id and not db.get("chambres", corps.chambre_id):
        raise HTTPException(404, "Chambre introuvable.")
    return db.inserer("postes_tel", {**corps.model_dump(), "cree_le": db.maintenant()})


@router.put("/telephonie/postes/{pid}")
def modifier_poste(pid: int, corps: PosteIn, u: dict = Depends(exiger("telephonie", True))):
    p = db.get("postes_tel", pid)
    if not p:
        raise HTTPException(404, "Poste introuvable.")
    autre = db.un("postes_tel", {"numero": corps.numero})
    if autre and autre["id"] != pid:
        raise HTTPException(409, "Ce numéro de poste existe déjà.")
    db.maj("postes_tel", pid, corps.model_dump())
    return db.get("postes_tel", pid)


@router.delete("/telephonie/postes/{pid}")
def supprimer_poste(pid: int, u: dict = Depends(exiger("telephonie", True))):
    db.supprimer("postes_tel", {"_id": pid})
    return {"supprime": True}


# ----------------------------------------------------------------- appels
class AppelIn(BaseModel):
    poste: str = Field(min_length=1, max_length=10)          # poste appelant (ex. numéro de la chambre)
    numero_compose: str = Field(min_length=1, max_length=30)
    debut: datetime
    duree_s: int = Field(ge=0, le=86_400)
    reference: str = Field("", max_length=60)                # identifiant du standard (évite les doublons à l'import)


class ImportAppels(BaseModel):
    appels: list[AppelIn] = Field(min_length=1, max_length=2000)


def _enregistrer(a: AppelIn) -> dict | None:
    """Enregistre un appel : poste → chambre → séjour en cours à l'heure de l'appel ; None si déjà importé (même référence)."""
    if a.reference and db.existe("appels", {"reference": a.reference}):
        return None
    poste = db.un("postes_tel", {"numero": a.poste})
    chambre_id = (poste or {}).get("chambre_id")
    resa = None
    if chambre_id:
        jour = a.debut.date().isoformat()
        resa = next((r for r in db.liste("reservations", {"chambre_id": chambre_id, "statut": {"$in": ["arrivee", "depart"]}}) if r["date_arrivee"] <= jour <= r["date_depart"]), None)
    cat = classer(a.numero_compose)
    return db.inserer("appels", {"poste": a.poste, "chambre_id": chambre_id, "reservation_id": resa["id"] if resa else None, "numero_masque": masquer(a.numero_compose),
                                 "categorie": cat, "debut": a.debut.isoformat(), "jour": a.debut.date().isoformat(), "duree_s": a.duree_s,
                                 "montant": montant_appel(cat, a.duree_s) if resa else 0, "reference": a.reference, "facture_id": None, "cree_le": db.maintenant(), "is_test": False})


@router.post("/telephonie/appels")
def ajouter_appel(corps: AppelIn, u: dict = Depends(exiger("telephonie", True))):
    r = _enregistrer(corps)
    if r is None:
        raise HTTPException(409, "Cet appel a déjà été enregistré.")
    return r


@router.post("/telephonie/appels/import")
def importer(corps: ImportAppels, u: dict = Depends(exiger("telephonie", True))):
    """Import d'un lot d'appels du standard : les doublons (même référence) sont ignorés, le détail est rendu."""
    nouveaux = [x for x in (_enregistrer(a) for a in corps.appels) if x]
    audit(u["id"], "import_appels", f"{len(nouveaux)}/{len(corps.appels)}")
    return {"recus": len(corps.appels), "enregistres": len(nouveaux), "doublons": len(corps.appels) - len(nouveaux),
            "imputes": sum(1 for x in nouveaux if x["reservation_id"]), "montant_impute": sum(x["montant"] for x in nouveaux)}


@router.get("/telephonie/appels")
def appels(jour: date | None = None, reservation_id: int | None = None, categorie: str | None = None, u: dict = Depends(exiger("telephonie"))):
    f: dict = {}
    if jour:
        f["jour"] = jour.isoformat()
    if reservation_id:
        f["reservation_id"] = reservation_id
    if categorie:
        f["categorie"] = categorie
    lignes = db.liste("appels", f or None, [("_id", db.DESC)], 500)
    ch = db.par_ids("chambres", {a["chambre_id"] for a in lignes if a.get("chambre_id")})
    for a in lignes:
        a["chambre"] = (ch.get(a.get("chambre_id")) or {}).get("numero", "")
        a["categorie_libelle"] = CATEGORIES.get(a["categorie"], a["categorie"])
    return lignes


@router.get("/telephonie/resume")
def resume(jour: date | None = None, u: dict = Depends(exiger("telephonie"))):
    j = (jour or date.today()).isoformat()
    lignes = db.liste("appels", {"jour": j})
    par: dict = {}
    for a in lignes:
        r = par.setdefault(a["categorie"], {"categorie": CATEGORIES[a["categorie"]], "appels": 0, "minutes": 0, "montant": 0})
        r["appels"] += 1
        r["minutes"] += math.ceil(a["duree_s"] / 60)
        r["montant"] += a["montant"]
    return {"jour": j, "appels": len(lignes), "montant": sum(a["montant"] for a in lignes), "par_categorie": list(par.values()),
            "reveils_a_passer": db.compter("reveils", {"jour": j, "statut": "programme"}), "messages_non_remis": db.compter("messages_clients", {"remis": False})}


# ----------------------------------------------------------------- réveils
class ReveilIn(BaseModel):
    reservation_id: int
    jour: date
    heure: str = Field(pattern=r"^\d{2}:\d{2}$")
    note: str = Field("", max_length=120)


def _enrichir(lignes: list[dict]) -> list[dict]:
    res = db.par_ids("reservations", {x["reservation_id"] for x in lignes})
    ch = db.par_ids("chambres", {r["chambre_id"] for r in res.values()})
    for x in lignes:
        r = res.get(x["reservation_id"])
        x["chambre"] = (ch.get(r["chambre_id"]) or {}).get("numero", "") if r else ""
    return lignes


@router.get("/telephonie/reveils")
def reveils(jour: date | None = None, statut: str | None = None, u: dict = Depends(exiger("telephonie"))):
    f: dict = {}
    if jour:
        f["jour"] = jour.isoformat()
    if statut:
        f["statut"] = statut
    return _enrichir(db.liste("reveils", f or None, [("jour", db.ASC), ("heure", db.ASC)], 300))


@router.post("/telephonie/reveils")
def programmer_reveil(corps: ReveilIn, u: dict = Depends(exiger("telephonie", True))):
    r = db.get("reservations", corps.reservation_id)
    if not r or r["statut"] != "arrivee":
        raise HTTPException(409, "Le réveil se programme pour un client actuellement en séjour.")
    if corps.jour < date.today():
        raise HTTPException(400, "La date est passée.")
    h, m = map(int, corps.heure.split(":"))
    if h > 23 or m > 59:
        raise HTTPException(400, "Heure invalide.")
    if db.existe("reveils", {"reservation_id": r["id"], "jour": corps.jour.isoformat(), "heure": corps.heure, "statut": "programme"}):
        raise HTTPException(409, "Ce réveil est déjà programmé.")
    x = db.inserer("reveils", {"reservation_id": r["id"], "jour": corps.jour.isoformat(), "heure": corps.heure, "note": corps.note, "statut": "programme",
                               "cree_par_id": u["id"], "cree_le": db.maintenant()})
    return _enrichir([x])[0]


@router.post("/telephonie/reveils/{rid}/{action}")
def etat_reveil(rid: int, action: str, u: dict = Depends(exiger("telephonie", True))):
    suite = {"fait": "fait", "sans-reponse": "sans_reponse", "annuler": "annule"}
    if action not in suite:
        raise HTTPException(404, "Action inconnue.")
    x = db.get("reveils", rid)
    if not x or x["statut"] != "programme":
        raise HTTPException(409, "Réveil introuvable ou déjà traité.")
    db.maj("reveils", rid, {"statut": suite[action], "traite_le": db.maintenant(), "traite_par_id": u["id"]})
    return _enrichir([db.get("reveils", rid)])[0]


# ----------------------------------------------------------------- messages pour les clients
class MessageIn(BaseModel):
    reservation_id: int
    de: str = Field(min_length=1, max_length=80)     # qui a appelé / laissé le message
    texte: str = Field(min_length=1, max_length=500)
    prevenir_whatsapp: bool = True


@router.get("/telephonie/messages")
def messages(remis: bool | None = None, u: dict = Depends(exiger("telephonie"))):
    f = {"remis": remis} if remis is not None else None
    return _enrichir(db.liste("messages_clients", f, [("_id", db.DESC)], 300))


@router.post("/telephonie/messages")
def laisser_message(corps: MessageIn, u: dict = Depends(exiger("telephonie", True))):
    """Enregistre un message pour un client en séjour ; il est prévenu par WhatsApp (sans jamais faire échouer l'enregistrement)."""
    r = db.get("reservations", corps.reservation_id)
    if not r or r["statut"] != "arrivee":
        raise HTTPException(409, "Le message est destiné à un client actuellement en séjour.")
    prevenu = False
    if corps.prevenir_whatsapp and whatsapp.actif():
        cl = db.get("clients", r["client_id"])
        try:
            if cl and cl.get("telephone"):
                whatsapp.envoyer_texte(cl["telephone"], f"{reglages.lire('hotel_nom')} : message pour vous de la part de {corps.de} — {corps.texte}")
                prevenu = True
        except Exception:  # noqa: BLE001 — l'enregistrement du message prime sur la notification
            pass
    m = db.inserer("messages_clients", {"reservation_id": r["id"], "de": corps.de, "texte": corps.texte, "remis": False, "prevenu_whatsapp": prevenu,
                                        "cree_par_id": u["id"], "cree_le": db.maintenant()})
    return _enrichir([m])[0]


@router.post("/telephonie/messages/{mid}/remettre")
def remettre_message(mid: int, u: dict = Depends(exiger("telephonie", True))):
    if not db.get("messages_clients", mid):
        raise HTTPException(404, "Message introuvable.")
    db.maj("messages_clients", mid, {"remis": True, "remis_le": db.maintenant()})
    return db.get("messages_clients", mid)
