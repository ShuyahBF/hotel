"""Analyse des SMS de paiement mobile (Orange Money, Moov Money, Wave…) — logique PURE, sans base ni réseau.

Le serveur ne garde un SMS que s'il ressemble à un paiement REÇU avec un montant ; tout autre SMS est ignoré
(aucun SMS personnel n'est stocké). Un SMS reconnu n'encaisse JAMAIS rien tout seul : il attend la confirmation d'une personne.
"""
import re
import unicodedata

# Mots annonçant de l'argent REÇU / de l'argent SORTI
_ENTRANT = ("recu", "received", "credite", "depot", "vous avez recu", "paiement recu", "transfert recu")
_SORTANT = ("envoye", "retrait", "achat", "paiement effectue", "vous avez paye", "debite", "transfert effectue", "sent")

# Montant : « 15 000 FCFA », « 15.000 F », « 15000 XOF »
_MONTANT = re.compile(r"(\d{1,3}(?:[  .,]\d{3})+|\d+)(?:[.,]\d{1,2})?\s*(?:fcfa|f\s?cfa|xof|cfa|f\b)", re.I)
_REF = re.compile(r"(?:trans(?:action)?\s*id|id\s*(?:de\s*)?trans(?:action)?|txn\s*id|ref(?:erence)?|id)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9._-]{5,})", re.I)
_TEL = re.compile(r"(?:\+?226[ .-]?)?((?:[0-9][ .-]?){8})")


def _sans_accents(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn").lower()


def _entier(brut: str) -> int:
    return int(re.sub(r"\D", "", brut))


def operateur(expediteur: str, texte: str) -> str:
    """Clé du mode de paiement (celle de l'application) d'après l'expéditeur, puis le texte."""
    s = _sans_accents(f"{expediteur} {texte}")
    if "orange" in s:
        return "orange_money"
    if "moov" in s:
        return "moov_money"
    if "wave" in s:
        return "wave"
    return "mobile_money"


def analyser(expediteur: str, texte: str) -> dict | None:
    """Rend {montant, mode, reference, tel} pour un paiement reçu, ou None si le SMS n'en est pas un."""
    s = _sans_accents(texte)
    if any(m in s for m in _SORTANT) and not any(m in s for m in _ENTRANT):
        return None
    if not any(m in s for m in _ENTRANT):
        return None
    m = _MONTANT.search(texte)
    if not m:
        return None
    montant = _entier(m.group(1))
    if montant <= 0:
        return None
    ref = _REF.search(texte)
    ref_txt = ref.group(1).rstrip(".-_") if ref else ""
    # Téléphone de l'expéditeur : 8 chiffres qui ne font pas partie du montant ni de la référence
    reste = texte.replace(m.group(0), " ")
    if ref:
        reste = reste.replace(ref_txt, " ")
    t = _TEL.search(reste)
    tel = re.sub(r"\D", "", t.group(1)) if t else ""
    return {"montant": montant, "mode": operateur(expediteur, texte), "reference": ref_txt, "tel": tel}


def suggerer(sms: dict, factures: list[dict]) -> list[dict]:
    """Classe les factures ouvertes selon leur ressemblance avec le SMS : [{facture_id, score, raisons}], meilleures d'abord (3 au plus).

    `factures` : [{id, numero, solde, tel}] (tel = téléphone du client, en clair).
    """
    brut = _sans_accents(sms.get("texte", ""))
    t8 = sms.get("tel", "")[-8:]
    res = []
    for f in factures:
        if f["solde"] <= 0:
            continue
        score, raisons = 0, []
        if sms["montant"] == f["solde"]:
            score += 3; raisons.append("montant = solde")
        elif sms["montant"] < f["solde"]:
            score += 1; raisons.append("acompte")
        else:
            continue   # jamais au-delà du solde
        if t8 and len(t8) == 8 and f.get("tel", "").replace(" ", "")[-8:] == t8:
            score += 4; raisons.append("même téléphone")
        if f["numero"] and _sans_accents(f["numero"]) in brut:
            score += 5; raisons.append("numéro de facture cité")
        res.append({"facture_id": f["id"], "numero": f["numero"], "solde": f["solde"], "score": score, "raisons": raisons})
    res.sort(key=lambda x: -x["score"])
    return res[:3]
