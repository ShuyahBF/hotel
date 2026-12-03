"""Lot 29 — Clôture de caisse de fin de service (terminal de caisse et site).

Un service = tout ce que l'agent a encaissé depuis sa dernière clôture (ou depuis minuit). La clôture fige les totaux par mode de paiement,
compare les espèces attendues aux espèces comptées dans le tiroir (écart) et garde un numéro de ticket. Rien n'est supprimé ni modifié dans les paiements."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..anonymisation import nom_personnel
from ..db import Cache
from ..security import DIRECTION, exiger
from .auth import audit
from .paiements import MODES_LIBELLES, _debut_jour

router = APIRouter(prefix="/api", tags=["caisse"])


class ClotureIn(BaseModel):
    especes_comptees: int = Field(ge=0)   # espèces comptées dans le tiroir, en FCFA
    note: str = Field(default="", max_length=300)


def _service(u: dict) -> tuple[datetime, list[dict]]:
    """Début du service de l'agent (dernière clôture du jour, sinon minuit) et ses paiements réussis depuis ce moment."""
    debut = _debut_jour(date.today())
    dern = db.liste("clotures_caisse", {"utilisateur_id": u["id"], "cree_le": {"$gte": debut}}, [("cree_le", db.DESC)], limite=1)
    if dern:
        debut = dern[0]["cree_le"]
    docs = db.liste("paiements", {"encaisse_par_id": u["id"], "statut": "reussi", "cree_le": {"$gt": debut}})
    return debut, docs


def _totaux(docs: list[dict]) -> list[dict]:
    modes: dict[str, list[int]] = {}
    for p in docs:
        m = modes.setdefault(p["mode"], [0, 0])
        m[0] += p["montant"]
        m[1] += 1
    return [{"mode": k, "libelle": MODES_LIBELLES.get(k, k), "total": t, "nombre": n} for k, (t, n) in sorted(modes.items())]


@router.get("/caisse/mon-service")
def mon_service(u: dict = Depends(exiger("paiements"))):
    """Aperçu du service en cours de l'agent connecté, avant clôture."""
    debut, docs = _service(u)
    par_mode = _totaux(docs)
    return {"debut": debut.isoformat(), "total": sum(m["total"] for m in par_mode), "nombre": len(docs), "par_mode": par_mode,
            "especes_attendues": sum(m["total"] for m in par_mode if m["mode"] == "especes")}


@router.post("/caisse/cloture")
def cloturer(corps: ClotureIn, u: dict = Depends(exiger("paiements", ecriture=True))):
    """Clôture le service de l'agent : fige les totaux, calcule l'écart d'espèces et rend les données du ticket de clôture."""
    debut, docs = _service(u)
    par_mode = _totaux(docs)
    attendues = sum(m["total"] for m in par_mode if m["mode"] == "especes")
    n = db.compter("clotures_caisse", {"cree_le": {"$gte": _debut_jour(date.today())}}) + 1
    doc = db.inserer("clotures_caisse", {
        "numero": f"C-{date.today():%Y%m%d}-{n:03d}", "utilisateur_id": u["id"], "debut": debut, "cree_le": db.maintenant(),
        "par_mode": par_mode, "total": sum(m["total"] for m in par_mode), "nombre": len(docs),
        "especes_attendues": attendues, "especes_comptees": corps.especes_comptees, "ecart": corps.especes_comptees - attendues, "note": corps.note.strip()})
    audit(u["id"], "caisse_cloture", f"{doc['numero']} écart {doc['ecart']}")
    return _sortie(doc, u)


def _sortie(c: dict, u: dict) -> dict:
    agent = db.get("utilisateurs", c["utilisateur_id"])
    return {"id": c["id"], "numero": c["numero"], "agent": nom_personnel(agent, u) if agent else "—", "debut": c["debut"].isoformat(), "fin": c["cree_le"].isoformat(),
            "par_mode": c["par_mode"], "total": c["total"], "nombre": c["nombre"], "especes_attendues": c["especes_attendues"],
            "especes_comptees": c["especes_comptees"], "ecart": c["ecart"], "note": c.get("note", "")}


@router.get("/caisse/clotures")
def clotures(jour: date | None = None, u: dict = Depends(exiger("paiements"))):
    """Clôtures d'un jour : toutes pour la direction, les siennes pour les autres rôles."""
    jour = jour or date.today()
    f: dict = {"cree_le": {"$gte": _debut_jour(jour), "$lt": _debut_jour(jour + timedelta(days=1))}}
    if u["role"] not in DIRECTION:
        f["utilisateur_id"] = u["id"]
    return [_sortie(c, u) for c in db.liste("clotures_caisse", f, [("cree_le", db.DESC)])]
