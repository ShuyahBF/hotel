"""Lot 17 — Terminaux de caisse Android (POS) : enregistrement, code d'activation, configuration à distance, désactivation.

Principe : la direction crée un terminal dans le site (Terminaux) ; le site affiche UNE FOIS un code d'activation (valable 48 h,
usage unique). Saisi sur le terminal, il remet à l'application un jeton de terminal (gardé haché ici) et sa configuration.
Le terminal envoie ensuite son état (version, encaissements en attente) ; la direction peut le désactiver à distance."""
import hashlib
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from bson import Binary
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from .. import db, reglages, security
from ..anonymisation import nom_client
from ..security import PERMS, exiger, utilisateur_courant
from .auth import audit
from .paiements import MODES_LIBELLES

router = APIRouter(prefix="/api", tags=["terminaux"])

VALIDITE_CODE = timedelta(hours=48)
EN_LIGNE_SI = timedelta(minutes=3)            # un terminal qui a donné signe de vie il y a moins de 3 minutes est « en ligne »
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sans O, I, L, 0, 1 : pas de confusion à la saisie


def _hache(t: str) -> str:
    return hashlib.sha256(t.encode()).hexdigest()


def _nouveau_code() -> str:
    """Code d'activation lisible : XXXX-XXXX."""
    c = "".join(secrets.choice(ALPHABET) for _ in range(8))
    return f"{c[:4]}-{c[4:]}"


def _normalise(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


class ConfigIn(BaseModel):
    largeur: int = Field(32, ge=24, le=64)             # caractères par ligne du ticket (58 mm = 32)
    modes: list[str] = []                              # modes de paiement proposés (vide = tous)
    pied_ticket: str = Field("Merci de votre confiance", max_length=120)
    lecture_sms: bool = False                          # lire les SMS de paiement mobile (désactivé par défaut)
    expediteurs_sms: list[str] = ["OrangeMoney", "Orange Money", "MoovMoney", "Moov Money", "Wave"]
    ecran_client: bool = True                          # utiliser le 2e écran (face client) s'il existe
    message_accueil: str = Field("Bienvenue", max_length=80)
    message_merci: str = Field("Merci de votre visite", max_length=80)
    # Apparence du 2e écran (réglable par le super-administrateur seulement) : couleurs « #RRGGBB »
    ecran_fond: str = Field("#000000", pattern=r"^#[0-9A-Fa-f]{6}$")
    ecran_titre: str = Field("#7DD3FC", pattern=r"^#[0-9A-Fa-f]{6}$")
    ecran_texte: str = Field("#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    ecran_taille_montant: int = Field(58, ge=30, le=80)     # taille du grand montant (px)
    # Verrou des Réglages du terminal : nouveau PIN (4 à 8 chiffres) ; vide = inchangé ; « supprimer » = plus de verrou
    pin_reglages: str = Field("", pattern=r"^(\d{4,8})?$")
    pin_supprimer: bool = False


class TerminalIn(BaseModel):
    nom: str = Field(min_length=2, max_length=60)
    config: ConfigIn = ConfigIn()


def hacher_pin(pin: str, sel: str) -> str:
    return hashlib.sha256(f"{sel}:{pin}".encode()).hexdigest()


def _verifier_config(c: ConfigIn, ancien: dict | None = None) -> dict:
    inconnus = [m for m in c.modes if m not in MODES_LIBELLES]
    if inconnus:
        raise HTTPException(400, f"Mode de paiement inconnu : {inconnus[0]}.")
    d = c.model_dump()
    pin = d.pop("pin_reglages"); supprimer = d.pop("pin_supprimer")
    if pin:                                              # nouveau PIN : seul son hachage (avec sel) est gardé
        sel = secrets.token_hex(8)
        d["pin_sel"], d["pin_hash"] = sel, hacher_pin(pin, sel)
    elif not supprimer and ancien and ancien.get("pin_hash"):
        d["pin_sel"], d["pin_hash"] = ancien["pin_sel"], ancien["pin_hash"]
    return d


def _vue(t: dict) -> dict:
    """Terminal sans secret (ni jeton ni code)."""
    vu = t.get("derniere_connexion")
    return {"id": t["id"], "nom": t["nom"], "statut": t["statut"], "config": {k: v for k, v in t["config"].items() if k not in ("pin_hash", "pin_sel")},
            "pin_defini": bool(t["config"].get("pin_hash")), "version_app": t.get("version_app", ""),
            "derniere_connexion": vu, "en_ligne": bool(vu and datetime.utcnow() - vu < EN_LIGNE_SI),
            "en_attente_envoi": t.get("en_attente_envoi", 0), "refuses": t.get("refuses", 0),
            "code_expire_le": t.get("code_expire_le") if t["statut"] == "en_attente" else None,
            "active_le": t.get("active_le"), "cree_le": t.get("cree_le")}


def _donner_code(t: dict) -> str:
    code = _nouveau_code()
    db.maj("terminaux", t["id"], {"code_hash": _hache(_normalise(code)), "code_expire_le": db.maintenant() + VALIDITE_CODE})
    return code


# ----------------------------------------------------------------------------------------------- côté site (direction)
@router.get("/terminaux")
def liste(u: dict = Depends(exiger("terminaux"))):
    return {"modes": [{"cle": k, "libelle": v} for k, v in MODES_LIBELLES.items()],
            "terminaux": [_vue(t) for t in db.liste("terminaux", None, [("_id", db.DESC)])]}


@router.post("/terminaux")
def creer(corps: TerminalIn, u: dict = Depends(exiger("terminaux", True))):
    """Crée un terminal EN ATTENTE d'activation et renvoie son code (visible une seule fois)."""
    t = db.inserer("terminaux", {"nom": corps.nom.strip(), "statut": "en_attente", "config": _verifier_config(corps.config),
                                 "jeton_hash": "", "cree_le": db.maintenant(), "cree_par_id": u["id"]})
    code = _donner_code(t)
    audit(u["id"], "terminal_cree", corps.nom)
    return {**_vue(db.get("terminaux", t["id"])), "code_activation": code}


def _terminal(tid: int) -> dict:
    t = db.get("terminaux", tid)
    if not t:
        raise HTTPException(404, "Terminal introuvable.")
    return t


@router.put("/terminaux/{tid}")
def modifier(tid: int, corps: TerminalIn, u: dict = Depends(exiger("terminaux", True))):
    t = _terminal(tid)
    cfg = _verifier_config(corps.config, t["config"])
    if u["role"] != "super_admin":                      # l'apparence de l'écran client n'est modifiable que par le super-administrateur
        for k in ("ecran_fond", "ecran_titre", "ecran_texte", "ecran_taille_montant"):
            if k in t["config"]:
                cfg[k] = t["config"][k]
    db.maj("terminaux", tid, {"nom": corps.nom.strip(), "config": cfg})
    audit(u["id"], "terminal_modifie", str(tid))
    return _vue(db.get("terminaux", tid))


@router.post("/terminaux/{tid}/code")
def nouveau_code(tid: int, u: dict = Depends(exiger("terminaux", True))):
    """Nouveau code d'activation (terminal à réactiver ou code perdu) : l'ancien jeton du terminal est révoqué."""
    t = _terminal(tid)
    db.maj("terminaux", tid, {"statut": "en_attente", "jeton_hash": ""})
    code = _donner_code(t)
    audit(u["id"], "terminal_nouveau_code", str(tid))
    return {**_vue(db.get("terminaux", tid)), "code_activation": code}


@router.post("/terminaux/{tid}/desactiver")
def desactiver(tid: int, u: dict = Depends(exiger("terminaux", True))):
    t = _terminal(tid)
    if t["statut"] == "en_attente":
        raise HTTPException(409, "Ce terminal n'est pas encore activé.")
    db.maj("terminaux", tid, {"statut": "desactive"})
    audit(u["id"], "terminal_desactive", str(tid))
    return _vue(db.get("terminaux", tid))


@router.post("/terminaux/{tid}/reactiver")
def reactiver(tid: int, u: dict = Depends(exiger("terminaux", True))):
    t = _terminal(tid)
    if t["statut"] != "desactive":
        raise HTTPException(409, "Ce terminal n'est pas désactivé.")
    db.maj("terminaux", tid, {"statut": "actif"})
    audit(u["id"], "terminal_reactive", str(tid))
    return _vue(db.get("terminaux", tid))


@router.delete("/terminaux/{tid}")
def supprimer(tid: int, u: dict = Depends(exiger("terminaux", True))):
    _terminal(tid)
    db.supprimer("terminaux", {"_id": tid})
    audit(u["id"], "terminal_supprime", str(tid))
    return {"supprime": True}


# --------------------------------------------------------------------------------------------- côté terminal (Android)
class ActivationIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    version: str = Field("", max_length=30)


@router.post("/terminal/activer")
def activer(corps: ActivationIn, request: Request):
    """Échange le code d'activation (usage unique) contre un jeton de terminal et la configuration."""
    security.limiter(request, "terminal-activer", maxi=10, fenetre=600)
    t = db.un("terminaux", {"code_hash": _hache(_normalise(corps.code)), "statut": "en_attente"})
    if not t or not t.get("code_expire_le") or t["code_expire_le"] < db.maintenant():
        raise HTTPException(400, "Code d'activation invalide ou expiré.")
    jeton = secrets.token_urlsafe(32)
    db.maj("terminaux", t["id"], {"statut": "actif", "jeton_hash": _hache(jeton), "code_hash": "", "active_le": db.maintenant(),
                                   "derniere_connexion": db.maintenant(), "version_app": corps.version})
    audit(None, "terminal_active", t["nom"])
    return {"jeton_terminal": jeton, "terminal": {"id": t["id"], "nom": t["nom"]}, "config": t["config"], "hotel": reglages.lire("hotel_nom")}


def terminal_depuis_jeton(jeton: str | None) -> dict | None:
    """Terminal correspondant à l'en-tête X-Terminal (ou None)."""
    return db.un("terminaux", {"jeton_hash": _hache(jeton)}) if jeton else None


# --------------------------------------------------- fichiers déposés par un terminal (analyse du matériel : outils du constructeur)
DEPOT_MAX = 12 * 1024 * 1024  # 12 Mo (un document MongoDB ne dépasse pas 16 Mo)


@router.post("/terminal/depot")
async def deposer(request: Request, nom: str, x_terminal: str | None = Header(None)):
    """Un terminal activé dépose un fichier .apk (corps brut). Réservé aux terminaux actifs ; lisible seulement par la direction."""
    t = terminal_depuis_jeton(x_terminal)
    if not t or t["statut"] != "actif":
        raise HTTPException(403, "Terminal désactivé ou inconnu.")
    propre = "".join(c for c in nom if c.isalnum() or c in "._-")[:120]
    if not propre.lower().endswith(".apk"):
        raise HTTPException(400, "Seuls les fichiers .apk sont acceptés.")
    contenu = await request.body()
    if not contenu.startswith(b"PK"):
        raise HTTPException(400, "Ce fichier n'est pas un APK.")
    if len(contenu) > DEPOT_MAX:
        raise HTTPException(413, "Fichier trop volumineux (12 Mo au plus).")
    d = db.inserer("depots_terminaux", {"terminal_id": t["id"], "terminal": t["nom"], "nom": propre, "taille": len(contenu), "contenu": Binary(contenu), "cree_le": db.maintenant()})
    return {"id": d["id"], "nom": propre, "taille": len(contenu)}


@router.get("/terminaux-depots")
def liste_depots(u: dict = Depends(exiger("terminaux"))):
    """Fichiers déposés par les terminaux (sans leur contenu)."""
    return [{"id": d["id"], "terminal": d["terminal"], "nom": d["nom"], "taille": d["taille"], "cree_le": d["cree_le"]}
            for d in db.liste("depots_terminaux", None, [("_id", db.DESC)], 50)]


@router.get("/terminaux-depots/{did}")
def telecharger_depot(did: int, u: dict = Depends(exiger("terminaux"))):
    d = db.get("depots_terminaux", did)
    if not d:
        raise HTTPException(404, "Fichier introuvable.")
    return Response(bytes(d["contenu"]), media_type="application/vnd.android.package-archive", headers={"Content-Disposition": f'attachment; filename="{d["nom"]}"'})


@router.delete("/terminaux-depots/{did}")
def supprimer_depot(did: int, u: dict = Depends(exiger("terminaux", True))):
    if not db.supprimer("depots_terminaux", {"_id": did}):
        raise HTTPException(404, "Fichier introuvable.")
    return {"ok": True}


class EtatIn(BaseModel):
    version: str = Field("", max_length=30)
    en_attente: int = Field(0, ge=0)
    refuses: int = Field(0, ge=0)


@router.post("/terminal/etat")
def etat(corps: EtatIn, x_terminal: str | None = Header(None)):
    """Signe de vie du terminal : met à jour version et file d'attente ; renvoie statut et configuration actuelle."""
    t = terminal_depuis_jeton(x_terminal)
    if not t:
        raise HTTPException(403, "Terminal inconnu : réactivez-le avec un code.")
    db.maj("terminaux", t["id"], {"derniere_connexion": db.maintenant(), "version_app": corps.version, "en_attente_envoi": corps.en_attente, "refuses": corps.refuses})
    return {"statut": t["statut"], "nom": t["nom"], "config": t["config"], "hotel": reglages.lire("hotel_nom")}


async def middleware(request: Request, call_next):
    """Un terminal désactivé (ou dont le jeton est révoqué) est refusé sur TOUTES les routes de l'API."""
    jeton = request.headers.get("x-terminal")
    if jeton and request.url.path.startswith("/api/") and request.url.path != "/api/terminal/activer":
        t = terminal_depuis_jeton(jeton)
        if not t or t["statut"] != "actif":
            return JSONResponse({"detail": "Terminal désactivé ou inconnu."}, status_code=403)
    return await call_next(request)


# ------------------------------------------------------------------ séjours en cours (imputation sur la chambre, lot 25)
@router.get("/sejours-en-cours")
def sejours_en_cours(u: dict = Depends(utilisateur_courant)):
    """Clients actuellement en séjour (statut « arrivée ») : de quoi choisir la chambre à laquelle imputer une commande ou un linge.
    Réservé aux rôles de la restauration, du pressing ou de la caisse ; le nom suit les règles d'anonymisation du rôle ; aucun montant."""
    if not any(u["role"] in PERMS[m]["lecture"] for m in ("restauration", "blanchisserie", "paiements")):
        raise HTTPException(403, "Votre rôle n'a pas accès à cette fonction.")
    resas = db.liste("reservations", {"statut": "arrivee"}, [("date_depart", db.ASC)], 500)
    ch = db.par_ids("chambres", {r["chambre_id"] for r in resas})
    cl = db.par_ids("clients", {r["client_id"] for r in resas})
    res = [{"id": r["id"], "chambre": ch[r["chambre_id"]]["numero"], "client": nom_client(cl.get(r["client_id"]), u), "depart": r["date_depart"]}
           for r in resas if r["chambre_id"] in ch]
    res.sort(key=lambda x: (len(str(x["chambre"])), str(x["chambre"])))
    return res
