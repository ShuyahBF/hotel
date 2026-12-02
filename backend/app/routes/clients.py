"""Fiches de renseignements des clients (collection MongoDB `clients`)."""
import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..security import exiger, voit_identites
from ..serial import s_client, s_reservations
from .auth import audit

router = APIRouter(prefix="/api", tags=["clients"])

MASQUE = "••••••"
PIECES = ["Carte nationale d'identité (CNIB)", "Passeport", "Permis de conduire", "Carte consulaire", "Carte de séjour", "Autre"]

# Champs texte d'une fiche (créés vides à la création de la fiche)
CHAMPS_TEXTE = ["nom", "prenom", "sexe", "lieu_naissance", "nationalite", "profession", "type_piece", "numero_piece", "adresse",
                "ville", "pays", "telephone", "email", "immatriculation", "motif_sejour", "entreprise", "notes"]


class ClientIn(BaseModel):
    nom: str | None = None
    prenom: str | None = None
    sexe: str | None = None
    date_naissance: date | None = None
    lieu_naissance: str | None = None
    nationalite: str | None = None
    profession: str | None = None
    type_piece: str | None = None
    numero_piece: str | None = None
    adresse: str | None = None
    ville: str | None = None
    pays: str | None = None
    telephone: str | None = None
    email: str | None = None
    immatriculation: str | None = None
    motif_sejour: str | None = None
    entreprise: str | None = None
    notes: str | None = None


def prochain_code() -> str:
    """Code client séquentiel C0001, C0002…"""
    dernier = db.maximum("clients", "code")
    return f"C{(int(dernier[1:]) + 1) if dernier else 1:04d}"


def _appliquer(c: dict, corps: ClientIn) -> dict:
    """Copie les champs fournis dans le dictionnaire `c` ; ignore les valeurs masquées renvoyées par le site pour un rôle
    anonymisé. Retourne les seuls champs modifiés (pour l'enregistrement en base)."""
    modifies = {}
    for champ, val in corps.model_dump(exclude_unset=True).items():
        if val is None or val == MASQUE:
            continue
        if champ == "date_naissance":
            val = val.isoformat()  # les dates sont stockées en texte ISO
        elif isinstance(val, str):
            val = val.strip()
        c[champ] = val
        modifies[champ] = val
    return modifies


def _egal_sans_casse(email: str) -> dict:
    """Filtre MongoDB : e-mail identique sans tenir compte de la casse."""
    return {"$regex": "^" + re.escape(email.strip()) + "$", "$options": "i"}


@router.get("/clients")
def liste(q: str | None = None, limite: int = 300, u: dict = Depends(exiger("clients"))):
    """Liste des clients. Pour un rôle anonymisé, la recherche ne porte QUE sur le code client
    (sinon la recherche permettrait de deviner les identités)."""
    f: dict = {}
    if q and q.strip():
        t = q.strip()
        rx = db.regex(t)
        if voit_identites(u):
            f["$or"] = [{"nom": rx}, {"prenom": rx}, {"code": rx}, {"telephone": rx}, {"email": rx}, {"entreprise": rx}]
        else:
            f["code"] = rx
    clients = db.liste("clients", f, [("_id", db.DESC)], limite=min(limite, 1000))
    # Nombre de séjours (arrivés ou terminés) de tous les clients listés, en une seule requête
    nb = {cid: n for cid, n in db.compter_par("reservations", "client_id", {
        "client_id": {"$in": [c["id"] for c in clients]}, "statut": {"$in": ["arrivee", "depart"]}})}
    res = []
    for c in clients:
        d = s_client(c, u)
        d["nb_sejours"] = nb.get(c["id"], 0)
        res.append(d)
    return res


@router.get("/clients/{cid}")
def detail(cid: int, u: dict = Depends(exiger("clients"))):
    """Fiche complète d'un client avec son historique de séjours et son total facturé."""
    c = db.get("clients", cid)
    if not c:
        raise HTTPException(404, "Client introuvable.")
    d = s_client(c, u)
    resas = db.liste("reservations", {"client_id": cid}, [("date_arrivee", db.DESC)])
    d["sejours"] = s_reservations(resas, u)
    d["total_depense"] = sum(r["montant_total"] for r in resas if r["statut"] in ("arrivee", "depart"))
    d["nb_factures"] = db.compter("factures", {"client_id": cid})
    return d


@router.post("/clients")
def creer(corps: ClientIn, forcer: bool = False, u: dict = Depends(exiger("clients", True))):
    """Crée une fiche client. Un téléphone ou un e-mail déjà connu déclenche un avertissement (doublon probable)."""
    if not (corps.nom or "").strip():
        raise HTTPException(400, "Le nom du client est obligatoire.")
    if not forcer:
        crit = []
        if corps.telephone:
            crit.append({"telephone": corps.telephone.strip()})
        if corps.email:
            crit.append({"email": _egal_sans_casse(corps.email)})
        existant = db.un("clients", {"$or": crit}) if crit else None
        if existant:
            raise HTTPException(409, f"Un client avec ce téléphone ou cet e-mail existe déjà ({existant['code']}). "
                                     "Ouvrez sa fiche ou confirmez la création d'un doublon.")
    # Fiche vide (tous les champs texte à "") puis remplie avec les valeurs reçues
    c = {champ: "" for champ in CHAMPS_TEXTE}
    c.update({"code": prochain_code(), "date_naissance": None, "cree_le": db.maintenant(), "is_test": False})
    _appliquer(c, corps)
    return s_client(db.inserer("clients", c), u)


@router.put("/clients/{cid}")
def modifier(cid: int, corps: ClientIn, u: dict = Depends(exiger("clients", True))):
    """Met à jour la fiche (les champs masqués ne sont jamais écrasés)."""
    c = db.get("clients", cid)
    if not c:
        raise HTTPException(404, "Client introuvable.")
    modifies = _appliquer(c, corps)
    if modifies:
        db.maj("clients", cid, modifies)
    audit(u["id"], "client_modifie", c["code"])
    return s_client(c, u)
