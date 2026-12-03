"""État des intégrations PawaPay et WhatsApp (pour la page Paramètres et le Centre de Messagerie)."""
import os

from fastapi import APIRouter, Depends, Request

from .. import liluvine, pawapay, whatsapp
from ..security import exiger

router = APIRouter(prefix="/api", tags=["integrations"])


def _base(request: Request) -> str:
    return os.getenv("PUBLIC_BASE_URL") or str(request.base_url).rstrip("/")


@router.get("/paiement-en-ligne/etat")
def etat_paiement(request: Request, u: dict = Depends(exiger("parametres"))):
    """État du paiement en ligne. Les adresses de rappel (qui contiennent le secret) ne sont montrées qu'à ceux qui peuvent modifier les paramètres."""
    r = pawapay.reglages()
    admin = u["role"] in ("super_admin", "admin")
    res = {"fournisseur": "pawapay" if pawapay.actif() else "simulation", "cle_definie": bool(r["token"]), "environnement": r["env"], "pays": r["pays"],
           "secret_defini": bool(r["secret"])}
    if admin and r["secret"]:
        base = _base(request)
        res["rappel_depots"] = f"{base}/api/webhooks/pawapay/deposits/{r['secret']}"
        res["rappel_remboursements"] = f"{base}/api/webhooks/pawapay/refunds/{r['secret']}"
    return res


@router.get("/whatsapp/etat")
def etat_whatsapp(request: Request, u: dict = Depends(exiger("messagerie"))):
    """État de WhatsApp : configuré ou non, modèles approuvés disponibles ; l'adresse du webhook n'est montrée qu'aux administrateurs."""
    r = whatsapp.reglages()
    admin = u["role"] in ("super_admin", "admin")
    res = {"fournisseur": "liluvine" if whatsapp.via_liluvine() else "meta", "configure": whatsapp.actif(), "modeles_actifs": bool(r["waba"]), "verification_definie": bool(r["verify"]),
           "signature_activee": bool(r["app_secret"])}
    if admin:
        res["adresse_webhook"] = f"{_base(request)}/api/webhooks/whatsapp"
        res["adresse_retour_liluvine"] = f"{_base(request)}/api/webhooks/liluvine-retour"  # à saisir dans SAWALI (URL de retour de l'émetteur)
        res["liluvine"] = {"url_definie": bool(liluvine.reglages()["url"]), "emetteur": liluvine.reglages()["emetteur"], "cle_definie": bool(liluvine.reglages()["cle"])}
    return res


@router.get("/whatsapp/modeles")
def modeles_whatsapp(u: dict = Depends(exiger("messagerie"))):
    """Modèles de messages APPROUVÉS par Meta (pour écrire à un client hors de la fenêtre de 24 h)."""
    return whatsapp.modeles_approuves()
