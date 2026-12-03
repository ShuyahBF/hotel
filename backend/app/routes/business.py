"""Lot 8 — modules du mode Business : location de véhicules, navette aéroport, opérations de change.
Chaque module est refusé (403) hors du mode Business (voir modes.MODULE_FONCTION). Les locations et courses terminées,
rattachées à un séjour, sont facturées avec le séjour (lignes ajoutées par factures.lignes_reservation)."""
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import voit_identites, exiger
from .auth import audit

router = APIRouter(prefix="/api", tags=["business"])

# Statuts d'un véhicule du parc
STATUTS_VEHICULE = {"disponible": "Disponible", "loue": "Loué", "maintenance": "En maintenance", "hors_service": "Hors service"}
# Devises suivies pour le change (FCFA = monnaie locale)
DEVISES = ["EUR", "USD", "GBP", "CAD", "CHF", "NGN", "GHS", "MAD", "CNY"]
# Au-delà de ce montant (FCFA), le change exige une pièce d'identité (contrôle réglementaire)
SEUIL_IDENTITE_CHANGE = 500_000


# ----------------------------------------------------------------- véhicules
class VehiculeIn(BaseModel):
    immatriculation: str = Field(min_length=3, max_length=20)
    marque: str = Field(max_length=60)
    modele: str = Field(max_length=60)
    places: int = Field(5, ge=1, le=60)
    carburant: str = Field("essence", max_length=20)
    tarif_jour: int = Field(ge=0, le=100_000_000)      # FCFA par jour
    caution: int = Field(0, ge=0, le=100_000_000)
    avec_chauffeur: bool = False
    statut: str = "disponible"


class LocationIn(BaseModel):
    vehicule_id: int
    client_id: int | None = None
    reservation_id: int | None = None
    date_debut: date
    date_fin: date
    chauffeur: str = Field("", max_length=80)
    km_depart: int = Field(0, ge=0)
    notes: str = Field("", max_length=500)


def _jours(debut: date, fin: date) -> int:
    """Nombre de jours facturés (le jour de départ compte, minimum 1)."""
    return max(1, (fin - debut).days)


@router.get("/vehicules")
def vehicules(u: dict = Depends(exiger("vehicules"))):
    return db.liste("vehicules", None, [("_id", db.ASC)])


@router.post("/vehicules")
def creer_vehicule(corps: VehiculeIn, u: dict = Depends(exiger("vehicules", True))):
    if corps.statut not in STATUTS_VEHICULE:
        raise HTTPException(400, "Statut de véhicule inconnu.")
    imm = corps.immatriculation.strip().upper()
    if db.existe("vehicules", {"immatriculation": imm}):
        raise HTTPException(409, "Cette immatriculation existe déjà.")
    v = db.inserer("vehicules", {**corps.model_dump(), "immatriculation": imm, "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "vehicule_cree", imm)
    return v


@router.put("/vehicules/{vid}")
def modifier_vehicule(vid: int, corps: VehiculeIn, u: dict = Depends(exiger("vehicules", True))):
    if not db.get("vehicules", vid):
        raise HTTPException(404, "Véhicule introuvable.")
    if corps.statut not in STATUTS_VEHICULE:
        raise HTTPException(400, "Statut de véhicule inconnu.")
    db.maj("vehicules", vid, {**corps.model_dump(), "immatriculation": corps.immatriculation.strip().upper()})
    return db.get("vehicules", vid)


@router.get("/locations")
def locations(statut: str | None = None, u: dict = Depends(exiger("vehicules"))):
    f = {"statut": statut} if statut else None
    lignes = db.liste("locations", f, [("_id", db.DESC)], 300)
    vs = db.par_ids("vehicules", {l["vehicule_id"] for l in lignes})
    cs = db.par_ids("clients", {l["client_id"] for l in lignes if l.get("client_id")})
    for l in lignes:
        v = vs.get(l["vehicule_id"]) or {}
        l["vehicule"] = f"{v.get('marque', '')} {v.get('modele', '')} ({v.get('immatriculation', '')})".strip()
        c = cs.get(l.get("client_id"))
        # Anonymisation : seul un rôle autorisé voit le nom du client, les autres voient le code
        l["client"] = (f"{c['nom']} {c.get('prenom', '')}".strip() if voit_identites(u) else f"Client {c['code']}") if c else ""
    return lignes


@router.post("/locations")
def louer(corps: LocationIn, u: dict = Depends(exiger("vehicules", True))):
    """Ouvre une location : le véhicule doit être disponible et sans chevauchement de dates."""
    v = db.get("vehicules", corps.vehicule_id)
    if not v:
        raise HTTPException(404, "Véhicule introuvable.")
    if corps.date_fin < corps.date_debut:
        raise HTTPException(400, "La date de retour précède la date de départ.")
    if v["statut"] in ("maintenance", "hors_service"):
        raise HTTPException(409, f"Véhicule {STATUTS_VEHICULE[v['statut']].lower()}.")
    for l in db.liste("locations", {"vehicule_id": v["id"], "statut": {"$in": ["reservee", "en_cours"]}}):
        if corps.date_debut < date.fromisoformat(l["date_fin"]) and date.fromisoformat(l["date_debut"]) < corps.date_fin:
            raise HTTPException(409, "Ce véhicule est déjà réservé sur cette période.")
    if corps.client_id and not db.get("clients", corps.client_id):
        raise HTTPException(404, "Client introuvable.")
    montant = _jours(corps.date_debut, corps.date_fin) * v["tarif_jour"]
    loc = db.inserer("locations", {**corps.model_dump(mode="json"), "statut": "reservee", "montant": montant, "caution": v["caution"],
                                   "km_retour": None, "facture_id": None, "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "location_creee", f"{v['immatriculation']} {montant} FCFA")
    return loc


@router.post("/locations/{lid}/depart")
def depart_location(lid: int, u: dict = Depends(exiger("vehicules", True))):
    loc = db.get("locations", lid)
    if not loc or loc["statut"] != "reservee":
        raise HTTPException(409, "Location introuvable ou déjà partie.")
    db.maj("locations", lid, {"statut": "en_cours"})
    db.maj("vehicules", loc["vehicule_id"], {"statut": "loue"})
    return db.get("locations", lid)


class RetourIn(BaseModel):
    km_retour: int = Field(ge=0)
    supplement: int = Field(0, ge=0, le=100_000_000)  # dégâts, carburant, retard… en FCFA


@router.post("/locations/{lid}/retour")
def retour_location(lid: int, corps: RetourIn, u: dict = Depends(exiger("vehicules", True))):
    loc = db.get("locations", lid)
    if not loc or loc["statut"] != "en_cours":
        raise HTTPException(409, "Location introuvable ou non en cours.")
    if corps.km_retour < loc.get("km_depart", 0):
        raise HTTPException(400, "Le kilométrage de retour est inférieur à celui du départ.")
    db.maj("locations", lid, {"statut": "terminee", "km_retour": corps.km_retour, "montant": loc["montant"] + corps.supplement,
                              "supplement": corps.supplement})
    db.maj("vehicules", loc["vehicule_id"], {"statut": "disponible"})
    return db.get("locations", lid)


@router.post("/locations/{lid}/annuler")
def annuler_location(lid: int, u: dict = Depends(exiger("vehicules", True))):
    loc = db.get("locations", lid)
    if not loc or loc["statut"] not in ("reservee", "en_cours"):
        raise HTTPException(409, "Location introuvable ou déjà terminée.")
    if loc["statut"] == "en_cours":
        db.maj("vehicules", loc["vehicule_id"], {"statut": "disponible"})
    db.maj("locations", lid, {"statut": "annulee"})
    return db.get("locations", lid)


# ----------------------------------------------------------------- navette aéroport
SENS = {"arrivee": "Aéroport → Hôtel", "depart": "Hôtel → Aéroport"}
STATUTS_COURSE = {"demandee": "Demandée", "confirmee": "Confirmée", "en_route": "En route", "terminee": "Terminée", "annulee": "Annulée"}


class CourseIn(BaseModel):
    sens: str
    date_heure: datetime
    vol: str = Field("", max_length=20)
    passagers: int = Field(1, ge=1, le=60)
    bagages: int = Field(0, ge=0, le=100)
    client_id: int | None = None
    reservation_id: int | None = None
    chauffeur: str = Field("", max_length=80)
    vehicule_id: int | None = None
    tarif: int = Field(0, ge=0, le=100_000_000)   # FCFA, 0 = offerte
    notes: str = Field("", max_length=500)


@router.get("/navettes")
def navettes(jour: date | None = None, statut: str | None = None, u: dict = Depends(exiger("navette"))):
    f: dict = {"statut": statut} if statut else {}
    if jour:
        f["jour"] = jour.isoformat()
    lignes = db.liste("navettes", f or None, [("date_heure", db.ASC)], 300)
    cs = db.par_ids("clients", {l["client_id"] for l in lignes if l.get("client_id")})
    for l in lignes:
        c = cs.get(l.get("client_id"))
        l["client"] = (f"{c['nom']} {c.get('prenom', '')}".strip() if voit_identites(u) else f"Client {c['code']}") if c else ""
        l["sens_libelle"] = SENS.get(l["sens"], l["sens"])
    return lignes


@router.post("/navettes")
def creer_navette(corps: CourseIn, u: dict = Depends(exiger("navette", True))):
    if corps.sens not in SENS:
        raise HTTPException(400, "Sens de la navette inconnu (arrivée ou départ).")
    if corps.client_id and not db.get("clients", corps.client_id):
        raise HTTPException(404, "Client introuvable.")
    d = corps.model_dump(mode="json")
    n = db.inserer("navettes", {**d, "jour": corps.date_heure.date().isoformat(), "statut": "demandee", "facture_id": None,
                                "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "navette_creee", f"{corps.sens} {corps.date_heure:%d/%m %H:%M}")
    return n


@router.put("/navettes/{nid}")
def modifier_navette(nid: int, corps: CourseIn, u: dict = Depends(exiger("navette", True))):
    n = db.get("navettes", nid)
    if not n or n["statut"] in ("terminee", "annulee"):
        raise HTTPException(409, "Course introuvable ou déjà clôturée.")
    if corps.sens not in SENS:
        raise HTTPException(400, "Sens de la navette inconnu (arrivée ou départ).")
    db.maj("navettes", nid, {**corps.model_dump(mode="json"), "jour": corps.date_heure.date().isoformat()})
    return db.get("navettes", nid)


@router.post("/navettes/{nid}/{action}")
def etat_navette(nid: int, action: str, u: dict = Depends(exiger("navette", True))):
    """Fait avancer une course : confirmer → en route → terminer, ou annuler."""
    suite = {"confirmer": ("confirmee", {"demandee"}), "demarrer": ("en_route", {"demandee", "confirmee"}),
             "terminer": ("terminee", {"en_route", "confirmee"}), "annuler": ("annulee", {"demandee", "confirmee", "en_route"})}
    if action not in suite:
        raise HTTPException(404, "Action inconnue.")
    n = db.get("navettes", nid)
    if not n:
        raise HTTPException(404, "Course introuvable.")
    cible, depuis = suite[action]
    if n["statut"] not in depuis:
        raise HTTPException(409, f"Impossible : la course est « {STATUTS_COURSE[n['statut']].lower()} ».")
    db.maj("navettes", nid, {"statut": cible})
    return db.get("navettes", nid)


# ----------------------------------------------------------------- change
class TauxIn(BaseModel):
    devise: str
    achat: float = Field(gt=0)   # FCFA donnés au client contre 1 unité de devise reçue par l'hôtel
    vente: float = Field(gt=0)   # FCFA reçus du client contre 1 unité de devise remise


class ChangeIn(BaseModel):
    sens: str                     # « achat » : le client apporte la devise ; « vente » : le client reçoit la devise
    devise: str
    montant_devise: float = Field(gt=0, le=10_000_000)
    client_id: int | None = None
    piece_nature: str = Field("", max_length=30)
    piece_numero: str = Field("", max_length=40)
    reference: str = Field("", max_length=60)


@router.get("/change/taux")
def taux(u: dict = Depends(exiger("change"))):
    """Dernier taux enregistré de chaque devise."""
    res = {}
    for t in db.liste("taux_change", None, [("_id", db.ASC)]):
        res[t["devise"]] = t
    return {"devises": DEVISES, "taux": list(res.values()), "seuil_identite": SEUIL_IDENTITE_CHANGE}


@router.post("/change/taux")
def fixer_taux(corps: TauxIn, u: dict = Depends(exiger("change", True))):
    if corps.devise not in DEVISES:
        raise HTTPException(400, "Devise non suivie.")
    if corps.vente < corps.achat:
        raise HTTPException(400, "Le taux de vente ne peut pas être inférieur au taux d'achat.")
    t = db.inserer("taux_change", {"devise": corps.devise, "achat": corps.achat, "vente": corps.vente, "fixe_par_id": u["id"], "cree_le": db.maintenant()})
    audit(u["id"], "taux_change", f"{corps.devise} {corps.achat}/{corps.vente}")
    return t


@router.get("/change/operations")
def operations(jour: date | None = None, u: dict = Depends(exiger("change"))):
    f = {"jour": jour.isoformat()} if jour else None
    return db.liste("operations_change", f, [("_id", db.DESC)], 300)


@router.post("/change/operations")
def operation(corps: ChangeIn, u: dict = Depends(exiger("change", True))):
    """Enregistre une opération au dernier taux de la devise ; au-delà du seuil, la pièce d'identité est obligatoire."""
    if corps.sens not in ("achat", "vente") or corps.devise not in DEVISES:
        raise HTTPException(400, "Sens ou devise invalide.")
    t = db.un("taux_change", {"devise": corps.devise}, [("_id", db.DESC)])
    if not t:
        raise HTTPException(409, f"Aucun taux enregistré pour {corps.devise}.")
    taux_applique = t["achat"] if corps.sens == "achat" else t["vente"]
    montant_fcfa = round(corps.montant_devise * taux_applique)
    if montant_fcfa > SEUIL_IDENTITE_CHANGE and not (corps.piece_nature and corps.piece_numero):
        raise HTTPException(400, f"Au-delà de {SEUIL_IDENTITE_CHANGE:,} FCFA, la pièce d'identité du client est obligatoire.".replace(",", " "))
    marge = round(corps.montant_devise * (t["vente"] - t["achat"])) if corps.sens == "vente" else 0
    op = db.inserer("operations_change", {**corps.model_dump(), "taux": taux_applique, "montant_fcfa": montant_fcfa, "marge": marge,
                                          "jour": db.aujourdhui(), "caissier_id": u["id"], "cree_le": db.maintenant(), "is_test": False})
    audit(u["id"], "change", f"{corps.sens} {corps.montant_devise} {corps.devise} = {montant_fcfa} FCFA")
    return op


@router.get("/change/resume")
def resume_change(jour: date | None = None, u: dict = Depends(exiger("change"))):
    """Totaux de la journée par devise (achats, ventes, position nette) et marge estimée."""
    j = (jour or date.today()).isoformat()
    res: dict = {}
    for o in db.liste("operations_change", {"jour": j}):
        r = res.setdefault(o["devise"], {"devise": o["devise"], "achats": 0.0, "ventes": 0.0, "fcfa_verses": 0, "fcfa_recus": 0})
        if o["sens"] == "achat":
            r["achats"] += o["montant_devise"]; r["fcfa_verses"] += o["montant_fcfa"]
        else:
            r["ventes"] += o["montant_devise"]; r["fcfa_recus"] += o["montant_fcfa"]
    for r in res.values():
        r["position"] = round(r["achats"] - r["ventes"], 2)
    return {"jour": j, "devises": list(res.values()), "marge": sum(o["marge"] for o in db.liste("operations_change", {"jour": j}))}
