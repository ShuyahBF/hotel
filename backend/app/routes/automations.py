"""Automations : réglage des notifications WhatsApp au responsable, essai d'envoi, journal."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import automations, db, reglages, whatsapp
from ..security import exiger
from ..serial import iso
from .auth import audit

router = APIRouter(prefix="/api", tags=["automations"])


class AutomationIn(BaseModel):
    actif: bool = False
    texte: str = Field("", max_length=600)   # vide = texte par défaut
    modele: str = Field("", max_length=120)  # modèle Meta approuvé (facultatif)
    langue: str = Field("fr", max_length=10)


@router.get("/automations")
def lire(u: dict = Depends(exiger("automations"))):
    """Responsable, état de WhatsApp, automations (une par événement) et 50 derniers envois."""
    cfg = automations.config()
    return {"responsable": {"nom": reglages.lire("responsable_nom"), "whatsapp": reglages.lire("responsable_whatsapp")},
            "whatsapp_actif": whatsapp.actif(),
            "evenements": [{"cle": k, "libelle": v[0], "variables": v[2], "texte_defaut": v[1], **cfg[k]} for k, v in automations.EVENEMENTS.items()],
            "journal": [{"id": j["id"], "evenement": automations.EVENEMENTS.get(j["evenement"], (j["evenement"],))[0], "statut": j["statut"],
                         "detail": j.get("detail", ""), "date": iso(j["cree_le"])} for j in db.liste("automations_journal", {}, [("_id", db.DESC)], 50)]}


@router.put("/automations/{evenement}")
def modifier(evenement: str, corps: AutomationIn, u: dict = Depends(exiger("automations", True))):
    """Active / désactive une automation et personnalise son texte (variables entre accolades)."""
    if evenement not in automations.EVENEMENTS:
        raise HTTPException(404, "Événement inconnu.")
    texte = corps.texte.strip()
    if texte:
        try:  # le texte doit rester utilisable : seules les variables de l'événement sont acceptées
            texte.format_map({k: "x" for k in ("code", "client", "chambre", "arrivee", "depart", "montant", "solde", "mode", "numero",
                                               "entreprise", "encours", "plafond", "expediteur", "extrait")})
        except (ValueError, KeyError, IndexError):
            raise HTTPException(400, "Texte invalide : utilisez seulement les variables proposées, entre accolades (ex. {client}).")
    enreg = dict(reglages.lire("automations") or {})
    enreg[evenement] = {"actif": corps.actif, "texte": texte, "modele": corps.modele.strip(), "langue": corps.langue.strip() or "fr"}
    reglages.ecrire("automations", enreg)
    audit(u["id"], "automation_modifiee", f"{evenement} : {'active' if corps.actif else 'inactive'}")
    return next(e for e in lire(u)["evenements"] if e["cle"] == evenement)


@router.post("/automations/test")
def tester(u: dict = Depends(exiger("automations", True))):
    """Envoie un message d'essai au responsable."""
    try:
        tel = automations.envoyer_test(u)
    except ValueError as e:
        raise HTTPException(409, str(e))
    except whatsapp.ErreurWhatsApp as e:
        raise HTTPException(502, str(e))
    return {"envoye_a": tel[:6] + "••••" + tel[-2:]}
