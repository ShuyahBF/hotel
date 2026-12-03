"""Fiche de renseignements client (FICHE DE POLICE) : préremplie depuis la fiche client et le séjour, complétée à l'arrivée,
avec des scans / photos de la pièce d'identité (CNIB, passeport…) gardés dans un stockage PRIVÉ (jamais d'adresse publique).
Contient des données personnelles : réservée aux rôles autorisés à voir les identités (direction par défaut)."""
import secrets
from datetime import date
from pathlib import Path

from bson import Binary
from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from .. import db, fichiers, reglages, tarifs
from ..security import exiger, voit_identites
from ..serial import iso
from .auth import audit

router = APIRouter(prefix="/api", tags=["fiche-police"])

# Listes fermées du modèle officiel de fiche
SITUATIONS = ("celibataire", "marie", "autre")
PIECES = ("cnib", "passeport", "carte_consulaire", "autre")
TRANSPORTS = ("avion", "vehicule", "commun")
MOTIFS = ("tourisme", "affaires", "mission", "conference", "famille", "transit", "autre")
REGLEMENTS = ("especes", "mobile_money", "carte", "virement")
MAX_PIECES = 4
TYPES_PIECES = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}


class FicheIn(BaseModel):
    """Champs du modèle de fiche (tous facultatifs : la réception complète ce qu'elle peut ; une ligne vide reste à remplir à la main)."""
    nom: str = Field("", max_length=120)
    prenoms: str = Field("", max_length=160)
    date_naissance: str = Field("", max_length=10)
    lieu_naissance: str = Field("", max_length=120)
    nationalite: str = Field("", max_length=80)
    pere: str = Field("", max_length=160)
    mere: str = Field("", max_length=160)
    situation_matrimoniale: str = ""
    profession: str = Field("", max_length=120)
    nature_piece: str = ""
    nature_piece_autre: str = Field("", max_length=60)
    numero_piece: str = Field("", max_length=60)
    piece_delivree_le: str = Field("", max_length=10)
    piece_delivree_a: str = Field("", max_length=120)
    piece_valable_jusqu: str = Field("", max_length=10)
    domicile: str = Field("", max_length=160)
    adresse: str = Field("", max_length=200)
    telephone: str = Field("", max_length=40)
    email: str = Field("", max_length=160)
    venant_de: str = Field("", max_length=120)
    allant_a: str = Field("", max_length=120)
    transport: str = ""
    immatriculation: str = Field("", max_length=40)
    date_arrivee: str = Field("", max_length=10)
    heure_arrivee: str = Field("", max_length=5)
    date_depart: str = Field("", max_length=10)
    motif: str = ""
    motif_autre: str = Field("", max_length=80)
    nb_adultes: int = Field(1, ge=0, le=20)
    nb_enfants: int = Field(0, ge=0, le=20)
    mode_reglement: str = ""
    organisme_payeur: str = Field("", max_length=160)
    fait_a: str = Field("", max_length=80)
    fait_le: str = Field("", max_length=10)


class MajFiche(BaseModel):
    fiche: FicheIn
    maj_client: bool = False  # recopie l'identité saisie dans la fiche client (nom, naissance, pièce, adresse…)


def _controler(f: FicheIn) -> None:
    """Valeurs des listes fermées et dates au format AAAA-MM-JJ."""
    for champ, liste in (("situation_matrimoniale", SITUATIONS), ("nature_piece", PIECES), ("transport", TRANSPORTS), ("motif", MOTIFS), ("mode_reglement", REGLEMENTS)):
        if getattr(f, champ) and getattr(f, champ) not in liste:
            raise HTTPException(400, f"Valeur inconnue pour « {champ} ».")
    for champ in ("date_naissance", "piece_delivree_le", "piece_valable_jusqu", "date_arrivee", "date_depart", "fait_le"):
        v = getattr(f, champ)
        if v:
            try:
                date.fromisoformat(v)
            except ValueError:
                raise HTTPException(400, f"Date invalide pour « {champ} » (AAAA-MM-JJ).")


def _piece_depuis_client(type_piece: str) -> str:
    """Type de pièce de la fiche client (texte libre) → liste fermée de la fiche de police."""
    t = (type_piece or "").lower()
    return "cnib" if ("cnib" in t or "identité" in t or "identite" in t or "cni" in t) else "passeport" if "pass" in t else "carte_consulaire" if "consul" in t else "autre" if t else ""


def _motif_depuis_client(motif: str) -> str:
    t = (motif or "").lower()
    for cle, mots in (("tourisme", ("tour", "loisir", "vacance")), ("affaires", ("affaire", "business")), ("mission", ("mission",)), ("conference", ("conf", "sémin", "semin")),
                      ("famille", ("famil", "privé", "prive")), ("transit", ("transit",))):
        if any(m in t for m in mots):
            return cle
    return "autre" if t else ""


def preremplir(r: dict, c: dict, ch: dict) -> dict:
    """Fiche préremplie avec ce que l'on sait déjà : fiche client, séjour, chambre."""
    ent = db.get("entreprises", r["entreprise_id"]) if r.get("entreprise_id") else None
    return {
        "nom": (c.get("nom") or "").upper(), "prenoms": c.get("prenom") or "", "date_naissance": iso(c.get("date_naissance")) or "", "lieu_naissance": c.get("lieu_naissance") or "",
        "nationalite": c.get("nationalite") or "", "pere": "", "mere": "", "situation_matrimoniale": "", "profession": c.get("profession") or "",
        "nature_piece": _piece_depuis_client(c.get("type_piece")), "nature_piece_autre": "", "numero_piece": c.get("numero_piece") or "",
        "piece_delivree_le": "", "piece_delivree_a": "", "piece_valable_jusqu": "",
        "domicile": ", ".join(x for x in (c.get("ville"), c.get("pays")) if x), "adresse": c.get("adresse") or "", "telephone": c.get("telephone") or "", "email": c.get("email") or "",
        "venant_de": "", "allant_a": "", "transport": "vehicule" if c.get("immatriculation") else "", "immatriculation": c.get("immatriculation") or "",
        "date_arrivee": r["date_arrivee"], "heure_arrivee": (iso(r.get("checkin_at")) or "")[11:16], "date_depart": r["date_depart"],
        "motif": _motif_depuis_client(c.get("motif_sejour")), "motif_autre": "", "nb_adultes": r["nb_adultes"], "nb_enfants": r["nb_enfants"],
        "mode_reglement": "", "organisme_payeur": ent["nom"] if ent else (c.get("entreprise") or ""), "fait_a": "", "fait_le": date.today().isoformat(),
    }


def _reservation(rid: int, u: dict) -> dict:
    """Réservation + contrôle du droit de voir les identités (la fiche contient des données personnelles)."""
    if not voit_identites(u):
        raise HTTPException(403, "La fiche de police contient des données personnelles : accès réservé à la direction.")
    r = db.get("reservations", rid)
    if not r:
        raise HTTPException(404, "Réservation introuvable.")
    return r


def _pieces(rid: int) -> list[dict]:
    """Scans attachés (sans le contenu)."""
    return [{"id": p["_id"], "nom": p["nom"], "type": p["type_mime"], "taille": p["taille"], "cree_le": iso(p["cree_le"])}
            for p in db.col("pieces_identite").find({"reservation_id": rid}, {"contenu": 0}).sort("cree_le", 1)]


@router.get("/reservations/{rid}/fiche-police")
def lire(rid: int, u: dict = Depends(exiger("reservations"))):
    """Fiche de police du séjour : valeurs enregistrées par-dessus le préremplissage, établissement, scans joints."""
    r = _reservation(rid, u)
    c, ch = db.get("clients", r["client_id"]), db.get("chambres", r["chambre_id"])
    base = preremplir(r, c, ch)
    sauvee = r.get("fiche_police")
    return {"hotel": {k: reglages.lire(k) for k in ("hotel_nom", "hotel_categorie", "hotel_telephone", "hotel_adresse", "hotel_ifu", "hotel_rccm")},
            "format_impression": reglages.lire("impression_format"), "numero_enregistrement": r.get("fiche_numero") or "", "chambre": ch["numero"],
            "reservation": r["code"], "enregistree": bool(sauvee), "fiche": {**base, **(sauvee or {})}, "pieces": _pieces(rid)}


@router.put("/reservations/{rid}/fiche-police")
def enregistrer(rid: int, corps: MajFiche, u: dict = Depends(exiger("reservations", True))):
    """Enregistre la fiche (numéro d'enregistrement attribué à la première fois) ; avec `maj_client`, l'identité est recopiée dans la fiche client."""
    r = _reservation(rid, u)
    if r["statut"] in ("annulee", "no_show"):
        raise HTTPException(409, "Réservation annulée : modification impossible.")
    _controler(corps.fiche)
    champs = {"fiche_police": corps.fiche.model_dump()}
    if not r.get("fiche_numero"):
        champs["fiche_numero"] = tarifs.prochain_numero("reservations", "fiche_numero", "FP", 5)
    db.maj("reservations", rid, champs)
    if corps.maj_client:
        f = corps.fiche
        type_piece = {"cnib": "CNIB", "passeport": "Passeport", "carte_consulaire": "Carte consulaire", "autre": f.nature_piece_autre or "Autre"}.get(f.nature_piece, "")
        maj = {"nom": f.nom, "prenom": f.prenoms, "lieu_naissance": f.lieu_naissance, "nationalite": f.nationalite, "profession": f.profession,
               "type_piece": type_piece, "numero_piece": f.numero_piece, "adresse": f.adresse, "telephone": f.telephone, "email": f.email, "immatriculation": f.immatriculation}
        if f.date_naissance:
            maj["date_naissance"] = f.date_naissance
        # Seules les valeurs renseignées remplacent la fiche client (jamais d'effacement par une ligne vide)
        db.maj("clients", r["client_id"], {k: v for k, v in maj.items() if v})
    audit(u["id"], "fiche_police", f"{r['code']} {champs.get('fiche_numero', r.get('fiche_numero', ''))}")
    return lire(rid, u)


@router.post("/reservations/{rid}/fiche-police/pieces")
async def joindre_piece(rid: int, fichier: UploadFile, u: dict = Depends(exiger("reservations", True))):
    """Joint un scan ou une photo de la pièce d'identité (JPEG, PNG, WebP ou PDF, 8 Mo au plus, 4 par séjour). Les images sont réduites."""
    r = _reservation(rid, u)
    if db.col("pieces_identite").count_documents({"reservation_id": rid}) >= MAX_PIECES:
        raise HTTPException(409, f"{MAX_PIECES} pièces au plus par séjour : supprimez-en une.")
    ext = Path(fichier.filename or "").suffix.lower()
    if ext not in TYPES_PIECES:
        raise HTTPException(400, "Type de fichier non autorisé (JPEG, PNG, WebP ou PDF).")
    contenu = await fichier.read(8 * 1024 * 1024 + 1)
    if len(contenu) > 8 * 1024 * 1024:
        raise HTTPException(413, "Fichier trop volumineux (8 Mo au plus).")
    if ext == ".pdf":
        if not contenu.startswith(b"%PDF"):
            raise HTTPException(400, "Le contenu du fichier ne correspond pas à son type.")
        mime = "application/pdf"
    else:
        try:
            contenu, mime = fichiers._reduire(contenu, 1600, 82), "image/jpeg"
        except Exception:
            raise HTTPException(400, "Image illisible ou corrompue.")
    pid = secrets.token_hex(12)
    db.col("pieces_identite").insert_one({"_id": pid, "reservation_id": rid, "nom": (fichier.filename or "piece")[:120], "type_mime": mime, "taille": len(contenu),
                                          "contenu": Binary(contenu), "cree_par_id": u["id"], "cree_le": db.maintenant(), "is_test": bool(r.get("is_test"))})
    audit(u["id"], "piece_identite_jointe", r["code"])
    return {"pieces": _pieces(rid)}


@router.get("/pieces-identite/{pid}")
def voir_piece(pid: str, u: dict = Depends(exiger("reservations"))):
    """Contenu d'un scan (authentification obligatoire, rôles voyant les identités, jamais mis en cache)."""
    if not voit_identites(u):
        raise HTTPException(403, "Accès réservé à la direction.")
    p = db.col("pieces_identite").find_one({"_id": pid})
    if not p:
        raise HTTPException(404, "Pièce introuvable.")
    audit(u["id"], "piece_identite_consultee", pid[:8])
    return Response(bytes(p["contenu"]), media_type=p["type_mime"], headers={"Cache-Control": "private, no-store", "Content-Disposition": f'inline; filename="{p["nom"]}"'})


@router.delete("/pieces-identite/{pid}")
def supprimer_piece(pid: str, u: dict = Depends(exiger("reservations", True))):
    """Supprime un scan."""
    if not voit_identites(u):
        raise HTTPException(403, "Accès réservé à la direction.")
    p = db.col("pieces_identite").find_one({"_id": pid}, {"reservation_id": 1})
    if not p:
        raise HTTPException(404, "Pièce introuvable.")
    db.col("pieces_identite").delete_one({"_id": pid})
    audit(u["id"], "piece_identite_supprimee", pid[:8])
    return {"pieces": _pieces(p["reservation_id"])}
