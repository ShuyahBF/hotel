"""Données de test : génération et suppression RÉSERVÉES au super-administrateur."""
import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import donnees_test
from ..db import get_db
from ..models import Utilisateur
from ..security import exiger

router = APIRouter(prefix="/api/admin/donnees-test", tags=["donnees-test"])


def mot_de_passe_demo() -> str:
    """Mot de passe aléatoire (jamais écrit dans le code) pour les comptes de test, affiché une seule fois."""
    return "Demo" + secrets.token_urlsafe(7) + "5"


@router.get("")
def etat(u: Utilisateur = Depends(exiger("donnees_test")), db: Session = Depends(get_db)):
    """Nombre de lignes de test présentes dans la base."""
    e = donnees_test.etat(db)
    return {"compteurs": e, "presentes": any(e.values())}


@router.post("/generer")
def generer(u: Utilisateur = Depends(exiger("donnees_test", True)), db: Session = Depends(get_db)):
    """Génère l'hôtel de démonstration (chambres, clients, séjours, factures, services, messages, personnel)."""
    mdp = mot_de_passe_demo()
    try:
        compteurs = donnees_test.generer(db, mdp, u)
    except ValueError as e:
        raise HTTPException(409, str(e))
    return {"compteurs": compteurs, "mot_de_passe_comptes_test": mdp,
            "avertissement": "Notez ce mot de passe : il ne sera plus affiché. Il sert à se connecter avec les comptes de test (@hotel-demo.test)."}


class Confirmation(BaseModel):
    confirmation: str


@router.post("/supprimer")
def supprimer(corps: Confirmation, u: Utilisateur = Depends(exiger("donnees_test", True)), db: Session = Depends(get_db)):
    """Supprime les données de test (confirmation écrite « SUPPRIMER » exigée) ; les données réelles ne sont jamais touchées."""
    if corps.confirmation != "SUPPRIMER":
        raise HTTPException(400, "Tapez SUPPRIMER pour confirmer.")
    return donnees_test.supprimer(db)
