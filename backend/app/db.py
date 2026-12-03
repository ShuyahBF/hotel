"""Accès à MongoDB (pymongo) : petites fonctions communes à tout le serveur.

CONVENTIONS DE STOCKAGE (valables pour toutes les collections) :
  - chaque document a un identifiant ENTIER (champ `_id` en base, exposé sous le nom `id` dans les dictionnaires renvoyés) ;
    les identifiants viennent de la collection `compteurs` (1, 2, 3…), donc le site et l'API ne changent pas ;
  - les DATES (arrivée, départ, jour…) sont stockées en texte ISO « AAAA-MM-JJ » (triable et comparable comme du texte) ;
  - les DATES-HEURES (créé le, arrivée réelle…) sont de vrais `datetime` UTC naïfs ;
  - les listes et dictionnaires (lignes de facture, commodités…) sont stockés tels quels (JSON natif de MongoDB) ;
  - les montants sont des entiers en FCFA.
"""
from datetime import date, datetime

from pymongo import ASCENDING, DESCENDING, MongoClient, ReturnDocument

from . import config

ASC, DESC = ASCENDING, DESCENDING
_base = None


def base():
    """Base MongoDB (connexion créée au premier appel)."""
    global _base
    if _base is None:
        if not config.MONGO_URL:
            raise RuntimeError("Variable MONGO_URL absente : indiquez l'adresse du cluster MongoDB (comme pour SAWALI).")
        _base = MongoClient(config.MONGO_URL, serverSelectionTimeoutMS=15000, appname="hotel-sng")[config.DB_NAME]
    return _base


def utiliser_base(b) -> None:
    """Remplace la base (tests automatiques : base en mémoire)."""
    global _base
    _base = b


def col(nom: str):
    """Collection MongoDB brute (pour les cas particuliers)."""
    return base()[nom]


# ------------------------------------------------------------------ dates
def d2s(d: date | None) -> str | None:
    """Date → texte ISO « AAAA-MM-JJ » (None reste None)."""
    return d.isoformat() if d else None


def s2d(s: str | None) -> date | None:
    """Texte ISO « AAAA-MM-JJ » → date."""
    return date.fromisoformat(s[:10]) if s else None


def aujourdhui() -> str:
    """Date du jour en texte ISO."""
    return date.today().isoformat()


def maintenant() -> datetime:
    """Date et heure courantes (UTC, sans fuseau)."""
    return datetime.utcnow()


# ------------------------------------------------------------------ lecture
def _sortie(d: dict | None) -> dict | None:
    """Document MongoDB → dictionnaire avec `id` (au lieu de `_id`)."""
    if d is None:
        return None
    d = dict(d)
    d["id"] = d.pop("_id")
    return d


def get(nom: str, ident) -> dict | None:
    """Document par identifiant (None si absent)."""
    if ident is None:
        return None
    return _sortie(col(nom).find_one({"_id": ident}))


def un(nom: str, filtre: dict | None = None, tri: list | None = None) -> dict | None:
    """Premier document qui correspond au filtre."""
    return _sortie(col(nom).find_one(filtre or {}, sort=tri))


def liste(nom: str, filtre: dict | None = None, tri: list | None = None, limite: int = 0, saut: int = 0) -> list[dict]:
    """Documents qui correspondent au filtre. `tri` = [("champ", ASC ou DESC), …]."""
    cur = col(nom).find(filtre or {})
    if tri:
        cur = cur.sort(tri)
    if saut:
        cur = cur.skip(saut)
    if limite:
        cur = cur.limit(limite)
    return [_sortie(d) for d in cur]


def compter(nom: str, filtre: dict | None = None) -> int:
    """Nombre de documents qui correspondent au filtre."""
    return col(nom).count_documents(filtre or {})


def existe(nom: str, filtre: dict) -> bool:
    """Vrai s'il existe au moins un document."""
    return col(nom).count_documents(filtre, limit=1) > 0


def par_ids(nom: str, ids) -> dict:
    """Plusieurs documents d'un coup : {id: document} (évite une requête par ligne)."""
    ids = list({i for i in ids if i is not None})
    if not ids:
        return {}
    return {d["_id"]: _sortie(d) for d in col(nom).find({"_id": {"$in": ids}})}


def somme(nom: str, champ: str, filtre: dict | None = None) -> int:
    """Somme d'un champ numérique."""
    r = list(col(nom).aggregate([{"$match": filtre or {}}, {"$group": {"_id": None, "t": {"$sum": f"${champ}"}}}]))
    return int(r[0]["t"]) if r else 0


def somme_par(nom: str, champ: str, groupe: str, filtre: dict | None = None) -> dict:
    """Somme d'un champ par valeur d'un autre champ : {valeur_du_groupe: total}."""
    pipe = [{"$match": filtre or {}}, {"$group": {"_id": f"${groupe}", "t": {"$sum": f"${champ}"}}}]
    return {r["_id"]: int(r["t"]) for r in col(nom).aggregate(pipe)}


def compter_par(nom: str, groupe: str | list[str], filtre: dict | None = None) -> list[tuple]:
    """Nombre de documents par valeur d'un (ou plusieurs) champ(s) : [(valeur(s)…, nombre), …]."""
    champs = [groupe] if isinstance(groupe, str) else groupe
    _id = {c: f"${c}" for c in champs}
    pipe = [{"$match": filtre or {}}, {"$group": {"_id": _id, "n": {"$sum": 1}}}]
    return [(*[r["_id"][c] for c in champs], r["n"]) for r in col(nom).aggregate(pipe)]


def maximum(nom: str, champ: str, filtre: dict | None = None):
    """Plus grande valeur d'un champ (None si aucun document)."""
    d = col(nom).find_one(filtre or {}, sort=[(champ, DESC)], projection=[champ])
    return d.get(champ) if d else None


# ------------------------------------------------------------------ écriture
def prochain_id(nom: str) -> int:
    """Identifiant entier suivant pour une collection (compteur atomique)."""
    r = col("compteurs").find_one_and_update({"_id": nom}, {"$inc": {"n": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return int(r["n"])


def inserer(nom: str, doc: dict) -> dict:
    """Ajoute un document : lui donne un identifiant entier et l'enregistre. Retourne le document (avec `id`)."""
    d = dict(doc)
    d.pop("id", None)
    d["_id"] = prochain_id(nom)
    col(nom).insert_one(d)
    return _sortie(d)


def inserer_plusieurs(nom: str, docs: list[dict]) -> list[dict]:
    """Ajoute plusieurs documents en une seule requête (génération des données de test)."""
    if not docs:
        return []
    n = col("compteurs").find_one_and_update({"_id": nom}, {"$inc": {"n": len(docs)}}, upsert=True, return_document=ReturnDocument.AFTER)["n"]
    debut = int(n) - len(docs) + 1
    sortie = []
    for i, doc in enumerate(docs):
        d = dict(doc)
        d.pop("id", None)
        d["_id"] = debut + i
        sortie.append(d)
    col(nom).insert_many(sortie)
    return [_sortie(d) for d in sortie]


def maj(nom: str, ident, champs: dict) -> None:
    """Modifie des champs d'un document (les autres champs restent inchangés)."""
    col(nom).update_one({"_id": ident}, {"$set": champs})


def maj_plusieurs(nom: str, filtre: dict, champs: dict) -> int:
    """Modifie des champs de tous les documents qui correspondent au filtre."""
    return col(nom).update_many(filtre, {"$set": champs}).modified_count


def supprimer(nom: str, filtre: dict) -> int:
    """Supprime les documents qui correspondent au filtre ; retourne leur nombre."""
    return col(nom).delete_many(filtre).deleted_count


def sauver(nom: str, doc: dict) -> None:
    """Réenregistre un document complet (dictionnaire déjà muté, avec `id`)."""
    d = dict(doc)
    ident = d.pop("id")
    col(nom).replace_one({"_id": ident}, d)


def regex(texte: str) -> dict:
    """Filtre « contient ce texte, sans tenir compte de la casse » : col.find({"nom": regex("abc")})."""
    import re
    return {"$regex": re.escape(texte), "$options": "i"}


# ------------------------------------------------------------------ cache de lecture (une requête de l'API)
class Cache:
    """Mémorise les documents déjà lus pendant UNE requête (les listes les chargent d'un coup avec `charger`)."""

    def __init__(self):
        self._d: dict[str, dict] = {}

    def charger(self, nom: str, ids) -> None:
        """Précharge plusieurs documents en une seule requête."""
        manquants = [i for i in set(ids) if i is not None and i not in self._d.setdefault(nom, {})]
        if manquants:
            self._d[nom].update(par_ids(nom, manquants))

    def get(self, nom: str, ident) -> dict | None:
        """Document par identifiant (lu en base une seule fois)."""
        if ident is None:
            return None
        mem = self._d.setdefault(nom, {})
        if ident not in mem:
            mem[ident] = get(nom, ident)
        return mem[ident]


# ------------------------------------------------------------------ index
INDEX = {
    "utilisateurs": [("email", True), ("role", False), ("is_test", False)],
    "commodites": [("code", True)],
    "chambres": [("numero", True), ("statut", False), ("is_test", False)],
    "clients": [("code", True), ("telephone", False), ("email", False), ("is_test", False)],
    "reservations": [("code", True), ("chambre_id", False), ("client_id", False), ("statut", False), ("date_arrivee", False), ("date_depart", False), ("is_test", False)],
    "vehicules": [("immatriculation", True), ("statut", False), ("is_test", False)],
    "locations": [("vehicule_id", False), ("statut", False), ("reservation_id", False), ("is_test", False)],
    "navettes": [("jour", False), ("statut", False), ("reservation_id", False), ("is_test", False)],
    "taux_change": [("devise", False)],
    "operations_change": [("jour", False), ("devise", False), ("is_test", False)],
    "idempotence": [("cree_le", False)],
    "plats_carte": [("categorie", False), ("is_test", False)],
    "commandes_resto": [("numero", True), ("statut", False), ("jour", False), ("reservation_id", False), ("is_test", False)],
    "pressings": [("code", True)],
    "tarifs_pressing": [("pressing_id", False)],
    "tickets_pressing": [("numero", True), ("pressing_id", False), ("statut", False), ("jour", False), ("reservation_id", False), ("is_test", False)],
    "salles": [("nom", True)],
    "reservations_salles": [("salle_id", False), ("date", False), ("statut", False), ("client_id", False), ("is_test", False)],
    "postes_tel": [("numero", True)],
    "tarifs_appels": [("categorie", True)],
    "appels": [("jour", False), ("reservation_id", False), ("reference", False), ("is_test", False)],
    "reveils": [("jour", False), ("statut", False), ("reservation_id", False)],
    "messages_clients": [("remis", False), ("reservation_id", False)],
    "regles_saison": [("actif", False), ("priorite", False)],
    "terminaux": [("jeton_hash", False), ("code_hash", False)],
    "cartes_nfc": [("hash", True), ("client_id", False)],
    "sms_paiements": [("empreinte", True), ("statut", False), ("recu_le", False)],
    "enquetes": [("jeton", True), ("reservation_id", False)],
    "menus": [("date", True)],
    "entreprises": [("code", True), ("nom", False), ("is_test", False)],
    "factures": [("entreprise_id", False), ("numero", True), ("reservation_id", False), ("client_id", False), ("statut", False), ("is_test", False)],
    "paiements": [("facture_id", False), ("reservation_id", False), ("cree_le", False), ("is_test", False)],
    "services": [("chambre_id", False), ("reservation_id", False), ("assigne_id", False), ("statut", False), ("date_prevue", False), ("is_test", False)],
    "pointages": [("utilisateur_id", False), ("debut", False)],
    "plannings": [("utilisateur_id", False), ("jour", False)],
    "conversations": [("client_id", False), ("jeton_visiteur", False), ("type", False), ("is_test", False)],
    "messages": [("conversation_id", False), ("envoye_at", False), ("is_test", False)],
    "modeles_messages": [("nom", True)],
    "audit": [("cree_le", False)],
    "lectures_conversations": [("conversation_id", False), ("utilisateur_id", False)],
}


def creer_index() -> None:
    """Crée les index (idempotent). Les index uniques empêchent les doublons de numéros, codes et e-mails."""
    for nom, champs in INDEX.items():
        for champ, unique in champs:
            if champ == "jeton_visiteur":
                # unique seulement quand le jeton existe (les conversations sans jeton n'en ont pas)
                col(nom).create_index(champ, unique=True, partialFilterExpression={champ: {"$type": "string"}})
            else:
                col(nom).create_index(champ, unique=unique)
