"""Fiches de renseignements des clients."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Audit, Client, Facture, Reservation, Utilisateur
from ..security import exiger, voit_identites
from ..serial import s_client, s_reservation

router = APIRouter(prefix="/api", tags=["clients"])

MASQUE = "••••••"
PIECES = ["Carte nationale d'identité (CNIB)", "Passeport", "Permis de conduire", "Carte consulaire", "Carte de séjour", "Autre"]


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


def prochain_code(db: Session) -> str:
    """Code client séquentiel C0001, C0002…"""
    dernier = db.query(func.max(Client.code)).scalar()
    return f"C{(int(dernier[1:]) + 1) if dernier else 1:04d}"


def _appliquer(c: Client, corps: ClientIn) -> None:
    """Copie les champs fournis ; ignore les valeurs masquées renvoyées par le site pour un rôle anonymisé."""
    for champ, val in corps.model_dump(exclude_unset=True).items():
        if val is None or val == MASQUE:
            continue
        setattr(c, champ, val.strip() if isinstance(val, str) else val)


@router.get("/clients")
def liste(q: str | None = None, limite: int = 300, u: Utilisateur = Depends(exiger("clients")),
          db: Session = Depends(get_db)):
    """Liste des clients. Pour un rôle anonymisé, la recherche ne porte QUE sur le code client
    (sinon la recherche permettrait de deviner les identités)."""
    req = db.query(Client).order_by(Client.id.desc())
    if q:
        t = q.strip().lower()
        if voit_identites(u):
            req = req.filter(or_(func.lower(Client.nom).contains(t), func.lower(Client.prenom).contains(t),
                                 func.lower(Client.code).contains(t), Client.telephone.contains(t),
                                 func.lower(Client.email).contains(t), func.lower(Client.entreprise).contains(t)))
        else:
            req = req.filter(func.lower(Client.code).contains(t))
    res = []
    for c in req.limit(min(limite, 1000)):
        d = s_client(c, u)
        d["nb_sejours"] = db.query(func.count(Reservation.id)).filter(
            Reservation.client_id == c.id, Reservation.statut.in_(("arrivee", "depart"))).scalar()
        res.append(d)
    return res


@router.get("/clients/{cid}")
def detail(cid: int, u: Utilisateur = Depends(exiger("clients")), db: Session = Depends(get_db)):
    """Fiche complète d'un client avec son historique de séjours et son total facturé."""
    c = db.get(Client, cid)
    if not c:
        raise HTTPException(404, "Client introuvable.")
    d = s_client(c, u)
    resas = db.query(Reservation).filter(Reservation.client_id == cid).order_by(Reservation.date_arrivee.desc()).all()
    d["sejours"] = [s_reservation(db, r, u) for r in resas]
    d["total_depense"] = sum(r.montant_total for r in resas if r.statut in ("arrivee", "depart"))
    d["nb_factures"] = db.query(func.count(Facture.id)).filter(Facture.client_id == cid).scalar()
    return d


@router.post("/clients")
def creer(corps: ClientIn, forcer: bool = False, u: Utilisateur = Depends(exiger("clients", True)),
          db: Session = Depends(get_db)):
    """Crée une fiche client. Un téléphone ou un e-mail déjà connu déclenche un avertissement (doublon probable)."""
    if not (corps.nom or "").strip():
        raise HTTPException(400, "Le nom du client est obligatoire.")
    if not forcer:
        crit = []
        if corps.telephone:
            crit.append(Client.telephone == corps.telephone.strip())
        if corps.email:
            crit.append(func.lower(Client.email) == corps.email.strip().lower())
        existant = db.query(Client).filter(or_(*crit)).first() if crit else None
        if existant:
            raise HTTPException(409, f"Un client avec ce téléphone ou cet e-mail existe déjà ({existant.code}). "
                                     "Ouvrez sa fiche ou confirmez la création d'un doublon.")
    c = Client(code=prochain_code(db))
    _appliquer(c, corps)
    db.add(c)
    db.commit()
    return s_client(c, u)


@router.put("/clients/{cid}")
def modifier(cid: int, corps: ClientIn, u: Utilisateur = Depends(exiger("clients", True)), db: Session = Depends(get_db)):
    """Met à jour la fiche (les champs masqués ne sont jamais écrasés)."""
    c = db.get(Client, cid)
    if not c:
        raise HTTPException(404, "Client introuvable.")
    _appliquer(c, corps)
    db.add(Audit(utilisateur_id=u.id, action="client_modifie", detail=c.code))
    db.commit()
    return s_client(c, u)
