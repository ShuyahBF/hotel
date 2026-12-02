"""Centre de Messagerie (calqué sur celui de SAWALI) : contacts, conversations, modèles, envoi groupé, transfert,
blocage, groupes, export CSV, fichiers joints, compteurs de notifications du menu (MongoDB).

Les listes sont calculées EN LOT (pas de requête par ligne) : non-lus par agrégation, derniers messages en une requête."""
import csv
import io
import re
from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .. import db, fichiers, reglages
from ..anonymisation import nom_client
from ..db import Cache, s2d
from ..security import DIRECTION, exiger, utilisateur_courant, voit_identites
from ..serial import iso, nom_conversation, s_message

router = APIRouter(prefix="/api", tags=["messagerie"])

GROUPES_PAR_DEFAUT = ["VIP", "Séjour longue durée", "Entreprise", "Séminaire", "À rappeler", "Réclamation"]
ROLES_ENVOI_GROUPE = DIRECTION + ["receptionniste", "vendeur"]


class MessageIn(BaseModel):
    corps: str = Field("", max_length=4096)
    media_url: str = ""
    media_type: str = ""
    media_nom: str = ""
    reponse_a_id: int | None = None
    modele: str = ""


def nouvelle_conversation(**champs) -> dict:
    """Document de conversation avec toutes ses valeurs par défaut (à passer à db.inserer)."""
    maintenant = db.maintenant()
    base = {"type": "client", "client_id": None, "titre": "", "visiteur_telephone": "", "visiteur_email": "", "canal": "reception",
            "groupes": [], "bloque": False, "alerte_gerant": True, "dernier_message_at": maintenant, "cree_le": maintenant,
            "is_test": False}
    base.update(champs)
    return base


def _acces_conv(c: dict, u: dict) -> None:
    """Un canal d'équipe est réservé aux rôles listés dans `groupes` (liste vide = tout le personnel)."""
    if c["type"] == "equipe" and c.get("groupes") and u["role"] not in c["groupes"]:
        raise HTTPException(403, "Ce canal n'est pas accessible à votre rôle.")


def poster(conv: dict, u: dict | None, m: MessageIn, test: bool = False, transfere: bool = False) -> dict:
    """Crée un message sortant (envoyé par le personnel). Un contact bloqué ne reçoit plus rien."""
    if conv.get("bloque"):
        raise HTTPException(409, "Ce contact est bloqué : déblocage nécessaire avant tout envoi.")
    if not m.corps.strip() and not m.media_url:
        raise HTTPException(400, "Écrivez un message ou joignez un fichier.")
    if m.media_url and not m.media_url.startswith("/uploads/"):
        raise HTTPException(400, "Pièce jointe invalide.")
    maintenant = db.maintenant()
    msg = db.inserer("messages", {
        "conversation_id": conv["id"], "direction": "sortant", "auteur_id": u["id"] if u else None, "corps": m.corps.strip(),
        "media_url": m.media_url, "media_type": m.media_type, "media_nom": m.media_nom, "reponse_a_id": m.reponse_a_id,
        "modele": m.modele, "transfere": transfere, "envoye_at": maintenant,
        # Canal d'équipe : le message est « distribué » à l'équipe immédiatement
        "distribue_at": maintenant if conv["type"] == "equipe" else None, "lu_at": None, "echec_at": None, "is_test": test})
    db.maj("conversations", conv["id"], {"dernier_message_at": maintenant})
    conv["dernier_message_at"] = maintenant
    return msg


# ------------------------------------------------------------------ calculs en lot pour la liste des contacts
def _non_lus_tous(convs: list[dict], u: dict) -> dict:
    """Messages non lus par conversation : entrants non lus (client) ou messages d'autres membres depuis ma dernière lecture (équipe)."""
    res = {c["id"]: 0 for c in convs}
    ids_client = [c["id"] for c in convs if c["type"] == "client"]
    if ids_client:
        for cid, n in db.compter_par("messages", "conversation_id",
                                     {"conversation_id": {"$in": ids_client}, "direction": "entrant", "lu_at": None}):
            res[cid] = n
    equipes = [c for c in convs if c["type"] != "client"]
    if equipes:
        lectures = {l["conversation_id"]: l["dernier_message_id"] for l in db.liste("lectures_conversations", {"utilisateur_id": u["id"]})}
        for c in equipes:
            # `$ne` couvre aussi les messages sans auteur
            res[c["id"]] = db.compter("messages", {"conversation_id": c["id"], "_id": {"$gt": lectures.get(c["id"], 0)},
                                                   "auteur_id": {"$ne": u["id"]}})
    return res


def _derniers_messages(ids: list[int]) -> dict:
    """Dernier message de chaque conversation : {conversation_id: message} (2 requêtes pour toutes les conversations)."""
    if not ids:
        return {}
    pipe = [{"$match": {"conversation_id": {"$in": ids}}}, {"$group": {"_id": "$conversation_id", "m": {"$max": "$_id"}}}]
    dernier_id = {r["_id"]: r["m"] for r in db.col("messages").aggregate(pipe)}
    msgs = db.par_ids("messages", dernier_id.values())
    return {cid: msgs[mid] for cid, mid in dernier_id.items() if mid in msgs}


def _statuts_clients(client_ids: list[int]) -> dict:
    """Statut du séjour le plus proche de chaque client (En séjour / Réservé / En attente) : {client_id: libellé}."""
    if not client_ids:
        return {}
    libelles = {"arrivee": "En séjour", "confirmee": "Réservé", "en_attente": "En attente"}
    res: dict = {}
    for r in db.liste("reservations", {"client_id": {"$in": client_ids}, "statut": {"$in": list(libelles)}}, [("date_arrivee", db.ASC)]):
        res.setdefault(r["client_id"], libelles[r["statut"]])
    return res


def _contacts_de(convs: list[dict], u: dict, cache: Cache | None = None) -> list[dict]:
    """Lignes de la liste des contacts (dernier message, non lus, groupes, canal) pour plusieurs conversations."""
    cache = cache or Cache()
    cache.charger("clients", [c["client_id"] for c in convs if c.get("client_id")])
    non_lus = _non_lus_tous(convs, u)
    derniers = _derniers_messages([c["id"] for c in convs])
    statuts = _statuts_clients([c["client_id"] for c in convs if c.get("client_id")])
    res = []
    for c in convs:
        dernier = derniers.get(c["id"])
        cl = cache.get("clients", c["client_id"]) if c.get("client_id") else None
        res.append({
            "id": c["id"], "client_id": c.get("client_id"), "type": c["type"], "nom": nom_conversation(c, u, cache),
            "code": cl["code"] if cl else None, "canal": c.get("canal", "reception"),
            "groupes": c.get("groupes", []) if c["type"] == "client" else [],
            "non_lus": non_lus.get(c["id"], 0), "bloque": c.get("bloque", False), "statut_client": statuts.get(c.get("client_id")),
            "dernier_message": ((dernier.get("corps") or f"[{dernier.get('media_type') or 'fichier'}]")[:90]) if dernier else "",
            "dernier_direction": dernier["direction"] if dernier else None,
            "dernier_message_at": iso(dernier["envoye_at"]) if dernier else iso(c.get("cree_le")),
            "alerte_gerant": c.get("alerte_gerant", True),
        })
    return res


def _contact(c: dict, u: dict) -> dict:
    """Ligne de contact d'UNE conversation."""
    return _contacts_de([c], u)[0]


@router.get("/messagerie/contacts")
def contacts(q: str | None = None, filtre: str = "tous", tri: str = "recent", u: dict = Depends(exiger("messagerie"))):
    """Contacts du Centre de Messagerie : conversations existantes + clients sans conversation (pour en démarrer une)."""
    convs = [c for c in db.liste("conversations") if not (c["type"] == "equipe" and c.get("groupes") and u["role"] not in c["groupes"])]
    cache = Cache()
    res = _contacts_de(convs, u, cache)
    ids = {c["client_id"] for c in db.liste("conversations") if c.get("client_id")}
    for cl in db.liste("clients", None, [("_id", db.DESC)], 500):
        if cl["id"] not in ids:
            res.append({"id": None, "client_id": cl["id"], "type": "client", "nom": nom_client(cl, u), "code": cl["code"],
                        "canal": "reception", "groupes": [], "non_lus": 0, "bloque": False, "statut_client": None,
                        "dernier_message": "", "dernier_direction": None, "dernier_message_at": None, "alerte_gerant": True})
    if q:
        t = q.strip().lower()

        # La recherche par nom n'est possible que pour les rôles qui voient les identités
        def ok(x):
            champs = [(x["code"] or "").lower()]
            if voit_identites(u) or x["type"] == "equipe":
                champs.append(x["nom"].lower())
            return any(t in ch for ch in champs)
        res = [x for x in res if ok(x)]
    if filtre == "nonlus":
        res = [x for x in res if x["non_lus"]]
    elif filtre == "clients":
        res = [x for x in res if x["type"] == "client" and x["client_id"]]
    elif filtre == "visiteurs":
        res = [x for x in res if x["type"] == "client" and not x["client_id"]]
    elif filtre == "equipe":
        res = [x for x in res if x["type"] == "equipe"]
    elif filtre == "bloques":
        res = [x for x in res if x["bloque"]]
    elif filtre.startswith("groupe:"):
        g = filtre[7:]
        res = [x for x in res if g in x["groupes"]]
    if tri == "alpha":
        res.sort(key=lambda x: x["nom"].lower())
    elif tri == "nonlus":
        res.sort(key=lambda x: (-x["non_lus"], x["dernier_message_at"] or ""), reverse=False)
    else:
        res.sort(key=lambda x: x["dernier_message_at"] or "", reverse=True)
    return res


@router.post("/messagerie/conversations")
def ouvrir(client_id: int, u: dict = Depends(exiger("messagerie", True))):
    """Ouvre (ou crée) la conversation d'un client."""
    if not db.get("clients", client_id):
        raise HTTPException(404, "Client introuvable.")
    c = db.un("conversations", {"client_id": client_id})
    if not c:
        c = db.inserer("conversations", nouvelle_conversation(type="client", client_id=client_id, canal="reception"))
    return _contact(c, u)


def _conv(cid: int, u: dict) -> dict:
    """Conversation par identifiant, avec contrôle d'accès."""
    c = db.get("conversations", cid)
    if not c:
        raise HTTPException(404, "Conversation introuvable.")
    _acces_conv(c, u)
    return c


@router.get("/messagerie/conversations/{cid}/messages")
def messages(cid: int, apres: int = 0, lire: bool = True, u: dict = Depends(exiger("messagerie"))):
    """Messages d'une conversation (200 derniers, ou seulement les nouveaux après `apres`) ; marque comme lus."""
    c = _conv(cid, u)
    if apres:
        liste = db.liste("messages", {"conversation_id": cid, "_id": {"$gt": apres}}, [("_id", db.ASC)])
    else:
        liste = list(reversed(db.liste("messages", {"conversation_id": cid}, [("_id", db.DESC)], 200)))
    if lire and liste:
        maintenant = db.maintenant()
        if c["type"] == "client":
            # Les messages reçus du client deviennent « lus » (et distribués)
            ids = [m["id"] for m in liste if m["direction"] == "entrant" and not m.get("lu_at")]
            if ids:
                db.maj_plusieurs("messages", {"_id": {"$in": ids}}, {"lu_at": maintenant, "distribue_at": maintenant})
                for m in liste:
                    if m["id"] in ids:
                        m["lu_at"] = m["distribue_at"] = maintenant
        else:
            dernier = max(m["id"] for m in liste)
            lect = db.un("lectures_conversations", {"conversation_id": cid, "utilisateur_id": u["id"]})
            if lect:
                db.maj("lectures_conversations", lect["id"], {"dernier_message_id": max(lect["dernier_message_id"], dernier)})
            else:
                db.inserer("lectures_conversations", {"conversation_id": cid, "utilisateur_id": u["id"], "dernier_message_id": dernier})
    cache = Cache()
    cache.charger("utilisateurs", [m.get("auteur_id") for m in liste])
    return {"conversation": _contacts_de([c], u, cache)[0], "messages": [s_message(m, u, c, cache) for m in liste]}


@router.post("/messagerie/conversations/{cid}/messages")
def envoyer(cid: int, corps: MessageIn, u: dict = Depends(exiger("messagerie", True))):
    """Envoie un message (texte, pièce jointe, réponse à un message, modèle)."""
    c = _conv(cid, u)
    client = db.get("clients", c["client_id"]) if c.get("client_id") else None
    # Les variables restantes ({{nom}}…) sont résolues ici, côté serveur : un rôle anonymisé n'a jamais vu le nom
    corps.corps = rendre_modele(corps.corps, client)
    m = poster(c, u, corps)
    return s_message(m, u, c)


class TransfertIn(BaseModel):
    message_ids: list[int] = Field(min_length=1, max_length=20)
    vers: list[int] = Field(min_length=1, max_length=20)


@router.post("/messagerie/transferer")
def transferer(corps: TransfertIn, u: dict = Depends(exiger("messagerie", True))):
    """Transfère des messages vers d'autres conversations (20 au plus), marqués « Transféré »."""
    msgs = db.liste("messages", {"_id": {"$in": corps.message_ids}}, [("_id", db.ASC)])
    for cid in {m["conversation_id"] for m in msgs}:
        _conv(cid, u)  # droit de lecture de la conversation d'origine
    envoyes = 0
    for vid in corps.vers:
        cible = _conv(vid, u)
        if cible.get("bloque"):
            continue
        for m in msgs:
            poster(cible, u, MessageIn(corps=m.get("corps", ""), media_url=m.get("media_url", ""), media_type=m.get("media_type", ""),
                                       media_nom=m.get("media_nom", "")), transfere=True)
            envoyes += 1
    return {"envoyes": envoyes}


class ConversationPatch(BaseModel):
    bloque: bool | None = None
    groupes: list[str] | None = None
    alerte_gerant: bool | None = None


@router.patch("/messagerie/conversations/{cid}")
def modifier(cid: int, corps: ConversationPatch, u: dict = Depends(exiger("messagerie", True))):
    """Bloque / débloque un contact, règle ses groupes ou l'alerte du gérant."""
    c = _conv(cid, u)
    champs: dict = {}
    if corps.bloque is not None:
        if u["role"] not in DIRECTION + ["receptionniste"]:
            raise HTTPException(403, "Le blocage est réservé à la direction et à la réception.")
        champs["bloque"] = corps.bloque
    if corps.groupes is not None and c["type"] == "client":
        champs["groupes"] = [g.strip()[:40] for g in corps.groupes if g.strip()][:10]
    if corps.alerte_gerant is not None:
        champs["alerte_gerant"] = corps.alerte_gerant
    if champs:
        db.maj("conversations", cid, champs)
        c.update(champs)
    return _contact(c, u)


@router.get("/messagerie/groupes")
def groupes(u: dict = Depends(exiger("messagerie"))):
    """Groupes de contacts : ceux par défaut + ceux déjà utilisés."""
    utilises = {g for c in db.col("conversations").find({}, {"groupes": 1}) for g in (c.get("groupes") or [])}
    return sorted(set(GROUPES_PAR_DEFAUT) | utilises)


# ------------------------------------------------------------------ modèles de messages
class ModeleIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    corps: str = Field(min_length=2, max_length=1000)


def _modele(m: dict) -> dict:
    return {"id": m["id"], "nom": m["nom"], "corps": m["corps"]}


@router.get("/messagerie/modeles")
def modeles(u: dict = Depends(exiger("messagerie"))):
    """Modèles de messages (liste déroulante du Centre de Messagerie)."""
    return [_modele(m) for m in db.liste("modeles_messages", None, [("nom", db.ASC)])]


@router.post("/messagerie/modeles")
def creer_modele(corps: ModeleIn, u: dict = Depends(exiger("messagerie", True))):
    """Crée un modèle (direction)."""
    if u["role"] not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    if db.existe("modeles_messages", {"nom": corps.nom}):
        raise HTTPException(409, "Un modèle porte déjà ce nom.")
    return _modele(db.inserer("modeles_messages", {"nom": corps.nom, "corps": corps.corps}))


@router.put("/messagerie/modeles/{mid}")
def modifier_modele(mid: int, corps: ModeleIn, u: dict = Depends(exiger("messagerie", True))):
    """Modifie un modèle (direction)."""
    if u["role"] not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    if not db.get("modeles_messages", mid):
        raise HTTPException(404, "Modèle introuvable.")
    if db.existe("modeles_messages", {"nom": corps.nom, "_id": {"$ne": mid}}):
        raise HTTPException(409, "Un modèle porte déjà ce nom.")
    db.maj("modeles_messages", mid, {"nom": corps.nom, "corps": corps.corps})
    return _modele(db.get("modeles_messages", mid))


@router.delete("/messagerie/modeles/{mid}")
def supprimer_modele(mid: int, u: dict = Depends(exiger("messagerie", True))):
    """Supprime un modèle (direction)."""
    if u["role"] not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    db.supprimer("modeles_messages", {"_id": mid})
    return {"ok": True}


def rendre_modele(corps: str, client: dict | None, avec_nom: bool = True) -> str:
    """Remplace {{nom}}, {{code}}, {{arrivee}}, {{depart}}, {{chambre}}, {{hotel}} par les valeurs du client / de son séjour."""
    resa = None
    if client:
        resa = db.un("reservations", {"client_id": client["id"], "statut": {"$in": ["arrivee", "confirmee", "en_attente"]}},
                     [("date_arrivee", db.ASC)]) or db.un("reservations", {"client_id": client["id"]}, [("date_arrivee", db.DESC)])
    chambre = db.get("chambres", resa["chambre_id"]) if resa else None
    fr = lambda s: s2d(s).strftime("%d/%m/%Y")  # noqa: E731 — date ISO → JJ/MM/AAAA
    val = {
        "nom": (f"{client.get('prenom', '')} {client['nom']}".strip() if client else "").strip() or "cher client",
        "code": resa["code"] if resa else "", "arrivee": fr(resa["date_arrivee"]) if resa else "",
        "depart": fr(resa["date_depart"]) if resa else "", "chambre": chambre["numero"] if chambre else "",
        "hotel": reglages.lire("hotel_nom"),
    }
    if not avec_nom:
        val.pop("nom")  # {{nom}} reste dans le texte : il sera remplacé par le serveur à l'envoi
    return re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda m: str(val.get(m.group(1), m.group(0))), corps)


@router.get("/messagerie/modeles/{mid}/rendu")
def rendu(mid: int, conversation_id: int | None = None, u: dict = Depends(exiger("messagerie"))):
    """Texte d'un modèle personnalisé pour une conversation (prénom et nom du client : jamais envoyés à un rôle anonymisé)."""
    m = db.get("modeles_messages", mid)
    if not m:
        raise HTTPException(404, "Modèle introuvable.")
    c = db.get("conversations", conversation_id) if conversation_id else None
    client = db.get("clients", c["client_id"]) if c and c.get("client_id") else None
    return {"corps": rendre_modele(m["corps"], client, avec_nom=voit_identites(u)), "modele": m["nom"]}


# ------------------------------------------------------------------ envoi groupé
class EnvoiGroupe(BaseModel):
    client_ids: list[int] = Field(min_length=1, max_length=300)
    modele_id: int | None = None
    corps: str = ""


@router.post("/messagerie/envoi-groupe")
def envoi_groupe(corps: EnvoiGroupe, u: dict = Depends(exiger("messagerie", True))):
    """Envoie un modèle (ou un texte) à plusieurs clients ; chacun reçoit un message personnalisé. Les contacts bloqués sont ignorés."""
    if u["role"] not in ROLES_ENVOI_GROUPE:
        raise HTTPException(403, "Envoi groupé réservé à la direction, la réception et la vente.")
    modele = db.get("modeles_messages", corps.modele_id) if corps.modele_id else None
    base = modele["corps"] if modele else corps.corps.strip()
    if not base:
        raise HTTPException(400, "Choisissez un modèle ou écrivez un message.")
    envoyes, ignores = 0, 0
    for cid in dict.fromkeys(corps.client_ids):
        cl = db.get("clients", cid)
        if not cl:
            continue
        c = db.un("conversations", {"client_id": cid})
        if not c:
            c = db.inserer("conversations", nouvelle_conversation(type="client", client_id=cid, canal="reception"))
        if c.get("bloque"):
            ignores += 1
            continue
        poster(c, u, MessageIn(corps=rendre_modele(base, cl), modele=modele["nom"] if modele else ""))
        envoyes += 1
    return {"envoyes": envoyes, "ignores": ignores}


# ------------------------------------------------------------------ fichiers, export, compteurs
@router.post("/messagerie/fichier")
async def envoyer_fichier(fichier: UploadFile = File(...), u: dict = Depends(exiger("messagerie", True))):
    """Envoie une pièce jointe (image, PDF, note vocale) avant de l'ajouter à un message."""
    return await fichiers.enregistrer(fichier, fichiers.IMAGES | fichiers.DOCUMENTS | fichiers.AUDIO)


@router.get("/messagerie/contacts/export.csv")
def export_csv(u: dict = Depends(exiger("messagerie"))):
    """Export CSV de la liste des contacts (identités anonymisées selon le rôle)."""
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";")
    w.writerow(["Contact", "Code client", "Canal", "Groupes", "Non lus", "Dernier message", "Date"])
    convs = [c for c in db.liste("conversations", {"type": {"$ne": "equipe"}}, [("dernier_message_at", db.DESC)])]
    for x in _contacts_de(convs, u):
        w.writerow([x["nom"], x["code"] or "", x["canal"], ", ".join(x["groupes"]), x["non_lus"], x["dernier_message"], x["dernier_message_at"]])
    return Response("﻿" + sortie.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="contacts-messagerie.csv"'})


@router.get("/notifications/compteurs")
def compteurs(u: dict = Depends(utilisateur_courant)):
    """Nombres affichés dans les bulles du menu : messages non lus, réservations en attente, arrivées du jour,
    prestations à faire (les miennes pour le personnel d'étage), factures à encaisser."""
    from ..security import PERMS
    res = {"messagerie": 0, "reservations": 0, "arrivees": 0, "services": 0, "factures": 0}
    if u["role"] in PERMS["messagerie"]["lecture"]:
        convs = [c for c in db.liste("conversations", {"bloque": {"$ne": True}})
                 if not (c["type"] == "equipe" and c.get("groupes") and u["role"] not in c["groupes"])]
        res["messagerie"] = sum(_non_lus_tous(convs, u).values())
    if u["role"] in PERMS["reservations"]["lecture"]:
        res["reservations"] = db.compter("reservations", {"statut": "en_attente"})
        res["arrivees"] = db.compter("reservations", {"date_arrivee": {"$lte": db.aujourdhui()}, "statut": "confirmee"})
    f = {"statut": {"$in": ["a_faire", "en_cours"]}}
    if u["role"] in ("agent_etage", "maintenance"):
        f["assigne_id"] = u["id"]
    res["services"] = db.compter("services", f)
    if u["role"] in PERMS["factures"]["lecture"]:
        res["factures"] = db.compter("factures", {"statut": {"$in": ["emise", "partielle"]}})
    return res
