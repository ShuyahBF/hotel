"""Lot 10 — Restauration et room service (mode Business / module « restauration »).
Carte permanente, commandes (room service, salle, à emporter) suivies de la cuisine au service, imputation sur la chambre
(ajoutée à la facture du séjour) ou paiement immédiat, résumé des ventes du jour."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import exiger, voit_identites
from .auth import audit

router = APIRouter(prefix="/api", tags=["restauration"])

CATEGORIES = {"entree": "Entrées", "plat": "Plats", "dessert": "Desserts", "boisson": "Boissons", "petit_dejeuner": "Petit-déjeuner", "snack": "Snacks"}
TYPES = {"room_service": "Room service", "salle": "Sur place", "emporter": "À emporter"}
STATUTS = {"nouvelle": "Nouvelle", "en_preparation": "En préparation", "prete": "Prête", "servie": "Servie", "annulee": "Annulée"}
# Enchaînement autorisé de la cuisine au service
SUITE = {"preparer": ("en_preparation", {"nouvelle"}), "prete": ("prete", {"nouvelle", "en_preparation"}),
         "servir": ("servie", {"prete", "en_preparation"}), "annuler": ("annulee", {"nouvelle", "en_preparation", "prete"})}


class PlatIn(BaseModel):
    nom: str = Field(min_length=2, max_length=120)
    categorie: str
    prix: int = Field(ge=0, le=10_000_000)   # FCFA TTC
    description: str = Field("", max_length=300)
    temps_prep: int = Field(15, ge=0, le=240)  # minutes
    disponible: bool = True


class LigneCommande(BaseModel):
    plat_id: int
    quantite: int = Field(1, ge=1, le=50)
    remarque: str = Field("", max_length=120)


class CommandeIn(BaseModel):
    type: str = "room_service"
    reservation_id: int | None = None   # séjour concerné (room service : obligatoire)
    table: str = Field("", max_length=20)
    lignes: list[LigneCommande] = Field(min_length=1, max_length=40)
    mode_paiement: str = "chambre"      # « chambre » (imputé au séjour) ou « immediat » (réglé à la caisse)
    heure_souhaitee: str = Field("", max_length=5)  # HH:MM
    notes: str = Field("", max_length=300)


# ----------------------------------------------------------------- carte
@router.get("/restauration/carte")
def carte(u: dict = Depends(exiger("restauration"))):
    """La carte complète, plats groupés par catégorie."""
    plats = db.liste("plats_carte", None, [("_id", db.ASC)])
    return {"categories": CATEGORIES, "plats": plats}


@router.post("/restauration/carte")
def creer_plat(corps: PlatIn, u: dict = Depends(exiger("restauration", True))):
    if corps.categorie not in CATEGORIES:
        raise HTTPException(400, "Catégorie inconnue.")
    return db.inserer("plats_carte", {**corps.model_dump(), "cree_le": db.maintenant(), "is_test": False})


@router.put("/restauration/carte/{pid}")
def modifier_plat(pid: int, corps: PlatIn, u: dict = Depends(exiger("restauration", True))):
    if not db.get("plats_carte", pid):
        raise HTTPException(404, "Plat introuvable.")
    if corps.categorie not in CATEGORIES:
        raise HTTPException(400, "Catégorie inconnue.")
    db.maj("plats_carte", pid, corps.model_dump())
    return db.get("plats_carte", pid)


@router.delete("/restauration/carte/{pid}")
def supprimer_plat(pid: int, u: dict = Depends(exiger("restauration", True))):
    """Un plat déjà commandé est seulement rendu indisponible (l'historique garde son nom et son prix)."""
    if not db.get("plats_carte", pid):
        raise HTTPException(404, "Plat introuvable.")
    if any(pid in [l["plat_id"] for l in c["lignes"]] for c in db.liste("commandes_resto", None, None, 500)):
        db.maj("plats_carte", pid, {"disponible": False})
        return {"supprime": False, "indisponible": True}
    db.supprimer("plats_carte", {"_id": pid})
    return {"supprime": True}


# ----------------------------------------------------------------- commandes
def _montrer(c: dict, u: dict, cache: dict) -> dict:
    """Commande prête pour l'écran : numéro de chambre, nom du client masqué selon le rôle."""
    r = cache["res"].get(c.get("reservation_id")) if c.get("reservation_id") else None
    ch = cache["ch"].get(r["chambre_id"]) if r else None
    cl = cache["cl"].get(r["client_id"]) if r else None
    c["chambre"] = ch["numero"] if ch else ""
    c["client"] = (f"{cl['nom']} {cl.get('prenom', '')}".strip() if voit_identites(u) else f"Client {cl['code']}") if cl else ""
    c["type_libelle"] = TYPES.get(c["type"], c["type"])
    return c


@router.get("/restauration/commandes")
def commandes(statut: str | None = None, jour: date | None = None, u: dict = Depends(exiger("restauration"))):
    f: dict = {}
    if statut == "en_cours":
        f["statut"] = {"$in": ["nouvelle", "en_preparation", "prete"]}
    elif statut:
        f["statut"] = statut
    if jour:
        f["jour"] = jour.isoformat()
    lignes = db.liste("commandes_resto", f or None, [("_id", db.DESC)], 300)
    res = db.par_ids("reservations", {c["reservation_id"] for c in lignes if c.get("reservation_id")})
    cache = {"res": res, "ch": db.par_ids("chambres", {r["chambre_id"] for r in res.values()}), "cl": db.par_ids("clients", {r["client_id"] for r in res.values()})}
    return [_montrer(c, u, cache) for c in lignes]


@router.post("/restauration/commandes")
def commander(corps: CommandeIn, u: dict = Depends(exiger("restauration", True))):
    """Crée la commande : prix relevés dans la carte à cet instant (un changement de prix plus tard ne modifie pas la commande)."""
    if corps.type not in TYPES or corps.mode_paiement not in ("chambre", "immediat"):
        raise HTTPException(400, "Type de commande ou mode de paiement invalide.")
    r = db.get("reservations", corps.reservation_id) if corps.reservation_id else None
    if corps.reservation_id and not r:
        raise HTTPException(404, "Séjour introuvable.")
    if corps.type == "room_service" and (not r or r["statut"] != "arrivee"):
        raise HTTPException(409, "Le room service est réservé aux clients actuellement en séjour.")
    if corps.mode_paiement == "chambre" and (not r or r["statut"] != "arrivee"):
        raise HTTPException(409, "L'imputation sur la chambre exige un client en séjour.")
    lignes, montant = [], 0
    for l in corps.lignes:
        p = db.get("plats_carte", l.plat_id)
        if not p:
            raise HTTPException(404, f"Plat n° {l.plat_id} introuvable.")
        if not p["disponible"]:
            raise HTTPException(409, f"« {p['nom']} » n'est pas disponible.")
        lignes.append({"plat_id": p["id"], "nom": p["nom"], "categorie": p["categorie"], "quantite": l.quantite, "pu": p["prix"], "remarque": l.remarque})
        montant += p["prix"] * l.quantite
    numero = (db.maximum("commandes_resto", "numero") or 0) + 1
    c = db.inserer("commandes_resto", {"numero": numero, "type": corps.type, "reservation_id": corps.reservation_id, "table": corps.table, "lignes": lignes,
                                       "montant": montant, "mode_paiement": corps.mode_paiement, "heure_souhaitee": corps.heure_souhaitee, "notes": corps.notes,
                                       "statut": "nouvelle", "jour": db.aujourdhui(), "facture_id": None, "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "commande_resto", f"n°{numero} {montant} FCFA")
    return c


@router.post("/restauration/commandes/{cid}/{action}")
def avancer(cid: int, action: str, u: dict = Depends(exiger("restauration", True))):
    """Fait avancer la commande : préparer → prête → servir, ou annuler."""
    if action not in SUITE:
        raise HTTPException(404, "Action inconnue.")
    c = db.get("commandes_resto", cid)
    if not c:
        raise HTTPException(404, "Commande introuvable.")
    cible, depuis = SUITE[action]
    if c["statut"] not in depuis:
        raise HTTPException(409, f"Impossible : la commande est « {STATUTS[c['statut']].lower()} ».")
    db.maj("commandes_resto", cid, {"statut": cible, "maj_le": db.maintenant()})
    return db.get("commandes_resto", cid)


# ----------------------------------------------------------------- résumé
@router.get("/restauration/resume")
def resume(jour: date | None = None, u: dict = Depends(exiger("restauration"))):
    """Ventes du jour (commandes servies) : total, par catégorie, par type, plats les plus vendus ; commandes en cours."""
    j = (jour or date.today()).isoformat()
    servies = db.liste("commandes_resto", {"jour": j, "statut": "servie"})
    par_cat: dict = {}
    par_type: dict = {}
    plats: dict = {}
    for c in servies:
        par_type[c["type"]] = par_type.get(c["type"], 0) + c["montant"]
        for l in c["lignes"]:
            par_cat[l["categorie"]] = par_cat.get(l["categorie"], 0) + l["pu"] * l["quantite"]
            plats[l["nom"]] = plats.get(l["nom"], 0) + l["quantite"]
    return {"jour": j, "total": sum(c["montant"] for c in servies), "commandes": len(servies),
            "en_cours": db.compter("commandes_resto", {"statut": {"$in": ["nouvelle", "en_preparation", "prete"]}}),
            "par_categorie": [{"categorie": CATEGORIES.get(k, k), "total": v} for k, v in sorted(par_cat.items(), key=lambda x: -x[1])],
            "par_type": [{"type": TYPES.get(k, k), "total": v} for k, v in par_type.items()],
            "plats_populaires": [{"plat": k, "quantite": v} for k, v in sorted(plats.items(), key=lambda x: -x[1])[:5]]}
