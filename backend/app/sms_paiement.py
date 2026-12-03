"""Analyse des SMS de paiement mobile (Orange Money, Moov Money, Wave…) — logique PURE, sans base ni réseau.

Le serveur ne garde un SMS que s'il ressemble à un paiement REÇU avec un montant ; tout autre SMS est ignoré
(aucun SMS personnel n'est stocké). Un SMS reconnu n'encaisse JAMAIS rien tout seul : il attend la confirmation d'une personne.
"""
import re
import unicodedata

# Mots annonçant de l'argent REÇU / de l'argent SORTI (liste élargie comme dans auRor : dépôt, versement, crédit de…)
_ENTRANT = ("recu", "received", "credite", "depot", "vous avez recu", "paiement recu", "transfert recu", "versement", "credit de")
_SORTANT = ("envoye", "retrait", "achat", "paiement effectue", "vous avez paye", "debite", "transfert effectue", "sent")

# Montant : « 15 000 FCFA », « 15.000 F », « 15000 XOF »
_MONTANT = re.compile(r"(\d{1,3}(?:[  .,]\d{3})+|\d+)(?:[.,]\d{1,2})?\s*(?:fcfa|f\s?cfa|xof|cfa|f\b)", re.I)
_REF = re.compile(r"(?:trans(?:action)?\s*id|id\s*(?:de\s*)?trans(?:action)?|txn\s*id|ref(?:erence)?|id)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9._-]{5,})", re.I)
# Comme dans auRor : « nouveau solde 20 000 FCFA » n'est pas le montant du paiement ; le numéro de transaction Orange porte la date (MP261113.1339.xxx)
_SOLDE = re.compile(r"(?:nouveau\s+)?solde(?:\s+(?:actuel|disponible|est|apres|après))?(?:\s*(?:est|:|de|=))*\s*(\d{1,3}(?:[  .,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)", re.I)
_REF_ORANGE = re.compile(r"([A-Z]{2}\d{6}\.\d{4}\.[A-Z0-9]+)")
# Promotion : on additionne des points (code USSD, « composez », validité, pourcentage, verbes d'offre) ; les signes d'une vraie transaction en retirent. 4 points : promo.
_SEUIL_PROMO = 4
_RE_USSD = re.compile(r"\*\d{2,4}(\*[\w#*]*)?#")
_RE_APPEL = re.compile(r"stop \*|envoyez stop|composez|tapez")
_RE_VALIDITE = re.compile(r"jusqu|valable|a partir de")
_RE_POURCENT = re.compile(r"[0-9]\s?%")
_RE_OFFRE = re.compile(r"beneficiez|profitez|gagnez|gagner|retirez|reglez|rechargez|abonnez|obtenez|offre|promo|bonus|cadeau|vous accompagne|decouvrez|felicitations|tentez|jeu concours|cliquez")
_RE_VRAIE_FORME = re.compile(r"(debit|credit)\s*montant\s*:")
_RE_VOUS_AVEZ = re.compile(r"vous avez (recu|envoye|paye|transfere|effectu|recharge)")
_TEL = re.compile(r"(?:\+?226[ .-]?)?((?:[0-9][ .-]?){8})")


def _sans_accents(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn").lower()


def _entier(brut: str) -> int:
    return int(re.sub(r"\D", "", brut))


def _nombre(brut: str) -> int:
    """« 8,300.00 » → 8300 ; « 20 000 » → 20000 ; « 15.000 » → 15000 ; « 6403.5 » → 6404 (francs entiers)."""
    t = re.sub(r"[\s  ]", "", brut)
    dern = max(t.rfind("."), t.rfind(","))
    if dern < 0:
        return int(t)
    apres, avant = t[dern + 1:], t[:dern]
    seps = set(re.sub(r"[^.,]", "", t))
    decimale = len(seps) > 1 or (t.count(t[dern]) == 1 and not (len(apres) == 3 and 1 <= len(avant) <= 3))
    if not decimale:
        return int(re.sub(r"\D", "", t))
    n = int(re.sub(r"\D", "", avant) or 0)
    return n + 1 if apres[:1] >= "5" else n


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


def est_promo(texte: str) -> bool:
    """Vrai si le SMS ressemble à une promotion (même principe de points que dans auRor)."""
    s = _sans_accents(texte)
    pts = sum(1 for r in (_RE_USSD, _RE_APPEL, _RE_VALIDITE, _RE_POURCENT, _RE_OFFRE) if r.search(s))
    if _RE_USSD.search(s) and (_RE_VALIDITE.search(s) or _RE_APPEL.search(s)) and not (_RE_VRAIE_FORME.search(s) or _REF_ORANGE.search(texte)):
        return True            # code à composer + validité : promotion, même si le texte parle d'argent « reçu »
    if _RE_VRAIE_FORME.search(s) or _RE_VOUS_AVEZ.search(s) or _REF_ORANGE.search(texte):
        pts -= 3
    return pts >= _SEUIL_PROMO


def analyser(expediteur: str, texte: str) -> dict | None:
    """Rend {montant, mode, reference, tel, solde} pour un paiement reçu, ou None si le SMS n'en est pas un."""
    s = _sans_accents(texte)
    if est_promo(texte):
        return None
    if any(m in s for m in _SORTANT) and not any(m in s for m in _ENTRANT):
        return None
    if not any(m in s for m in _ENTRANT):
        return None
    # Premier montant qui n'est PAS celui du solde annoncé après « solde »
    sol = _SOLDE.search(texte)
    bornes = (sol.start(), sol.end()) if sol else None
    m = next((x for x in _MONTANT.finditer(texte) if not bornes or x.start() < bornes[0] or x.start() >= bornes[1]), None)
    if not m:
        return None
    montant = _entier(m.group(1))
    if montant <= 0:
        return None
    ref = _REF.search(texte) or _REF_ORANGE.search(texte)
    ref_txt = ref.group(1).rstrip(".-_") if ref else ""
    # Téléphone de l'expéditeur : 8 chiffres qui ne font pas partie du montant ni de la référence
    reste = texte.replace(m.group(0), " ")
    if sol:
        reste = reste.replace(sol.group(0), " ")
    if ref:
        reste = reste.replace(ref_txt, " ")
    t = _TEL.search(reste)
    tel = re.sub(r"\D", "", t.group(1)) if t else ""
    solde = _nombre(sol.group(1)) if sol else None   # solde annoncé après le paiement (si le SMS le donne)
    return {"montant": montant, "mode": operateur(expediteur, texte), "reference": ref_txt, "tel": tel, "solde": solde}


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
