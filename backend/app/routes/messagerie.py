"""Centre de Messagerie (calqué sur celui de SAWALI) : contacts, conversations, modèles, envoi groupé, transfert,
blocage, groupes, export CSV, fichiers joints, compteurs de notifications du menu."""
import csv
import io
import re
from datetime import date, datetime

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import fichiers, reglages
from ..anonymisation import nom_client
from ..db import get_db
from ..models import (Client, Conversation, LectureConversation, Message, ModeleMessage, Reservation, ServiceChambre,
                      Utilisateur, Facture)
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


def _acces_conv(c: Conversation, u: Utilisateur) -> None:
    """Un canal d'équipe est réservé aux rôles listés dans `groupes` (liste vide = tout le personnel)."""
    if c.type == "equipe" and c.groupes and u.role not in c.groupes:
        raise HTTPException(403, "Ce canal n'est pas accessible à votre rôle.")


def poster(db: Session, c: Conversation, u: Utilisateur | None, m: MessageIn, test: bool = False,
           transfere: bool = False) -> Message:
    """Crée un message sortant (envoyé par le personnel). Un contact bloqué ne reçoit plus rien."""
    if c.bloque:
        raise HTTPException(409, "Ce contact est bloqué : déblocage nécessaire avant tout envoi.")
    if not m.corps.strip() and not m.media_url:
        raise HTTPException(400, "Écrivez un message ou joignez un fichier.")
    if m.media_url and not m.media_url.startswith("/uploads/"):
        raise HTTPException(400, "Pièce jointe invalide.")
    msg = Message(conversation_id=c.id, direction="sortant", auteur_id=u.id if u else None, corps=m.corps.strip(),
                  media_url=m.media_url, media_type=m.media_type, media_nom=m.media_nom, reponse_a_id=m.reponse_a_id,
                  modele=m.modele, transfere=transfere, is_test=test)
    # Canal d'équipe : le message est « distribué » à l'équipe immédiatement
    if c.type == "equipe":
        msg.distribue_at = datetime.utcnow()
    db.add(msg)
    c.dernier_message_at = datetime.utcnow()
    return msg


def _non_lus(db: Session, c: Conversation, u: Utilisateur) -> int:
    """Messages non lus : entrants non lus (client) ou messages d'autres membres depuis ma dernière lecture (équipe)."""
    if c.type == "client":
        return db.query(func.count(Message.id)).filter(Message.conversation_id == c.id, Message.direction == "entrant",
                                                       Message.lu_at.is_(None)).scalar()
    lect = db.query(LectureConversation).filter(LectureConversation.conversation_id == c.id,
                                                LectureConversation.utilisateur_id == u.id).first()
    return db.query(func.count(Message.id)).filter(Message.conversation_id == c.id, Message.id > (lect.dernier_message_id if lect else 0),
                                                   or_(Message.auteur_id != u.id, Message.auteur_id.is_(None))).scalar()


def _contact(db: Session, c: Conversation, u: Utilisateur) -> dict:
    """Ligne de la liste des contacts : dernier message, non lus, groupes, canal."""
    dernier = db.query(Message).filter(Message.conversation_id == c.id).order_by(Message.id.desc()).first()
    cl = c.client
    statut = None
    if cl:
        r = db.query(Reservation).filter(Reservation.client_id == cl.id, Reservation.statut.in_(("arrivee", "confirmee", "en_attente"))
                                         ).order_by(Reservation.date_arrivee).first()
        statut = {"arrivee": "En séjour", "confirmee": "Réservé", "en_attente": "En attente"}.get(r.statut) if r else None
    return {
        "id": c.id, "client_id": c.client_id, "type": c.type, "nom": nom_conversation(c, u),
        "code": cl.code if cl else None, "canal": c.canal, "groupes": c.groupes if c.type == "client" else [],
        "non_lus": _non_lus(db, c, u), "bloque": c.bloque, "statut_client": statut,
        "dernier_message": (dernier.corps or f"[{dernier.media_type or 'fichier'}]")[:90] if dernier else "",
        "dernier_direction": dernier.direction if dernier else None,
        "dernier_message_at": iso(dernier.envoye_at) if dernier else iso(c.cree_le), "alerte_gerant": c.alerte_gerant,
    }


@router.get("/messagerie/contacts")
def contacts(q: str | None = None, filtre: str = "tous", tri: str = "recent", u: Utilisateur = Depends(exiger("messagerie")),
             db: Session = Depends(get_db)):
    """Contacts du Centre de Messagerie : conversations existantes + clients sans conversation (pour en démarrer une)."""
    convs = db.query(Conversation).all()
    res = []
    for c in convs:
        if c.type == "equipe" and c.groupes and u.role not in c.groupes:
            continue
        res.append(_contact(db, c, u))
    ids = {c.client_id for c in convs if c.client_id}
    for cl in db.query(Client).order_by(Client.id.desc()).limit(500):
        if cl.id not in ids:
            res.append({"id": None, "client_id": cl.id, "type": "client", "nom": nom_client(cl, u), "code": cl.code,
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
def ouvrir(client_id: int, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Ouvre (ou crée) la conversation d'un client."""
    cl = db.get(Client, client_id)
    if not cl:
        raise HTTPException(404, "Client introuvable.")
    c = db.query(Conversation).filter(Conversation.client_id == client_id).first()
    if not c:
        c = Conversation(type="client", client_id=client_id, canal="reception")
        db.add(c)
        db.commit()
    return _contact(db, c, u)


def _conv(db: Session, cid: int, u: Utilisateur) -> Conversation:
    c = db.get(Conversation, cid)
    if not c:
        raise HTTPException(404, "Conversation introuvable.")
    _acces_conv(c, u)
    return c


@router.get("/messagerie/conversations/{cid}/messages")
def messages(cid: int, apres: int = 0, lire: bool = True, u: Utilisateur = Depends(exiger("messagerie")),
             db: Session = Depends(get_db)):
    """Messages d'une conversation (200 derniers, ou seulement les nouveaux après `apres`) ; marque comme lus."""
    c = _conv(db, cid, u)
    q = db.query(Message).filter(Message.conversation_id == cid)
    if apres:
        q = q.filter(Message.id > apres)
        liste = q.order_by(Message.id).all()
    else:
        liste = list(reversed(q.order_by(Message.id.desc()).limit(200).all()))
    if lire and liste:
        maintenant = datetime.utcnow()
        if c.type == "client":
            for m in liste:
                if m.direction == "entrant" and not m.lu_at:
                    m.lu_at = m.distribue_at = maintenant
        else:
            lect = db.query(LectureConversation).filter(LectureConversation.conversation_id == cid,
                                                        LectureConversation.utilisateur_id == u.id).first()
            dernier = max(m.id for m in liste)
            if lect:
                lect.dernier_message_id = max(lect.dernier_message_id, dernier)
            else:
                db.add(LectureConversation(conversation_id=cid, utilisateur_id=u.id, dernier_message_id=dernier))
        db.commit()
    return {"conversation": _contact(db, c, u), "messages": [s_message(db, m, u, c) for m in liste]}


@router.post("/messagerie/conversations/{cid}/messages")
def envoyer(cid: int, corps: MessageIn, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Envoie un message (texte, pièce jointe, réponse à un message, modèle)."""
    c = _conv(db, cid, u)
    # Les variables restantes ({{nom}}…) sont résolues ici, côté serveur : un rôle anonymisé n'a jamais vu le nom
    corps.corps = rendre_modele(db, corps.corps, c.client)
    m = poster(db, c, u, corps)
    db.commit()
    return s_message(db, m, u, c)


class TransfertIn(BaseModel):
    message_ids: list[int] = Field(min_length=1, max_length=20)
    vers: list[int] = Field(min_length=1, max_length=20)


@router.post("/messagerie/transferer")
def transferer(corps: TransfertIn, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Transfère des messages vers d'autres conversations (20 au plus), marqués « Transféré »."""
    msgs = db.query(Message).filter(Message.id.in_(corps.message_ids)).order_by(Message.id).all()
    for m in msgs:
        _conv(db, m.conversation_id, u)  # droit de lecture de la conversation d'origine
    envoyes = 0
    for vid in corps.vers:
        cible = _conv(db, vid, u)
        if cible.bloque:
            continue
        for m in msgs:
            poster(db, cible, u, MessageIn(corps=m.corps, media_url=m.media_url, media_type=m.media_type, media_nom=m.media_nom), transfere=True)
            envoyes += 1
    db.commit()
    return {"envoyes": envoyes}


class ConversationPatch(BaseModel):
    bloque: bool | None = None
    groupes: list[str] | None = None
    alerte_gerant: bool | None = None


@router.patch("/messagerie/conversations/{cid}")
def modifier(cid: int, corps: ConversationPatch, u: Utilisateur = Depends(exiger("messagerie", True)),
             db: Session = Depends(get_db)):
    """Bloque / débloque un contact, règle ses groupes ou l'alerte du gérant."""
    c = _conv(db, cid, u)
    if corps.bloque is not None:
        if u.role not in DIRECTION + ["receptionniste"]:
            raise HTTPException(403, "Le blocage est réservé à la direction et à la réception.")
        c.bloque = corps.bloque
    if corps.groupes is not None and c.type == "client":
        c.groupes = [g.strip()[:40] for g in corps.groupes if g.strip()][:10]
    if corps.alerte_gerant is not None:
        c.alerte_gerant = corps.alerte_gerant
    db.commit()
    return _contact(db, c, u)


@router.get("/messagerie/groupes")
def groupes(u: Utilisateur = Depends(exiger("messagerie")), db: Session = Depends(get_db)):
    """Groupes de contacts : ceux par défaut + ceux déjà utilisés."""
    utilises = {g for c in db.query(Conversation.groupes) for g in (c[0] or [])}
    return sorted(set(GROUPES_PAR_DEFAUT) | utilises)


# ------------------------------------------------------------------ modèles de messages
class ModeleIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    corps: str = Field(min_length=2, max_length=1000)


@router.get("/messagerie/modeles")
def modeles(u: Utilisateur = Depends(exiger("messagerie")), db: Session = Depends(get_db)):
    """Modèles de messages (liste déroulante du Centre de Messagerie)."""
    return [{"id": m.id, "nom": m.nom, "corps": m.corps} for m in db.query(ModeleMessage).order_by(ModeleMessage.nom)]


@router.post("/messagerie/modeles")
def creer_modele(corps: ModeleIn, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Crée un modèle (direction)."""
    if u.role not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    if db.query(ModeleMessage).filter(ModeleMessage.nom == corps.nom).first():
        raise HTTPException(409, "Un modèle porte déjà ce nom.")
    m = ModeleMessage(nom=corps.nom, corps=corps.corps)
    db.add(m)
    db.commit()
    return {"id": m.id, "nom": m.nom, "corps": m.corps}


@router.put("/messagerie/modeles/{mid}")
def modifier_modele(mid: int, corps: ModeleIn, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Modifie un modèle (direction)."""
    if u.role not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    m = db.get(ModeleMessage, mid)
    if not m:
        raise HTTPException(404, "Modèle introuvable.")
    m.nom, m.corps = corps.nom, corps.corps
    db.commit()
    return {"id": m.id, "nom": m.nom, "corps": m.corps}


@router.delete("/messagerie/modeles/{mid}")
def supprimer_modele(mid: int, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Supprime un modèle (direction)."""
    if u.role not in DIRECTION:
        raise HTTPException(403, "Réservé à la direction.")
    m = db.get(ModeleMessage, mid)
    if m:
        db.delete(m)
        db.commit()
    return {"ok": True}


def rendre_modele(db: Session, corps: str, client: Client | None, avec_nom: bool = True) -> str:
    """Remplace {{nom}}, {{code}}, {{arrivee}}, {{depart}}, {{chambre}}, {{hotel}} par les valeurs du client / de son séjour."""
    resa = None
    if client:
        resa = db.query(Reservation).filter(Reservation.client_id == client.id, Reservation.statut.in_(("arrivee", "confirmee", "en_attente"))
                                            ).order_by(Reservation.date_arrivee).first() or \
            db.query(Reservation).filter(Reservation.client_id == client.id).order_by(Reservation.date_arrivee.desc()).first()
    val = {
        "nom": (f"{client.prenom} {client.nom}".strip() if client else "").strip() or "cher client",
        "code": resa.code if resa else "", "arrivee": f"{resa.date_arrivee:%d/%m/%Y}" if resa else "",
        "depart": f"{resa.date_depart:%d/%m/%Y}" if resa else "", "chambre": resa.chambre.numero if resa else "",
        "hotel": reglages.lire(db, "hotel_nom"),
    }
    if not avec_nom:
        val.pop("nom")  # {{nom}} reste dans le texte : il sera remplacé par le serveur à l'envoi
    return re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda m: str(val.get(m.group(1), m.group(0))), corps)


@router.get("/messagerie/modeles/{mid}/rendu")
def rendu(mid: int, conversation_id: int | None = None, u: Utilisateur = Depends(exiger("messagerie")), db: Session = Depends(get_db)):
    """Texte d'un modèle personnalisé pour une conversation (prénom et nom du client : jamais envoyés à un rôle anonymisé)."""
    m = db.get(ModeleMessage, mid)
    if not m:
        raise HTTPException(404, "Modèle introuvable.")
    c = db.get(Conversation, conversation_id) if conversation_id else None
    texte = rendre_modele(db, m.corps, c.client if c else None, avec_nom=voit_identites(u))
    return {"corps": texte, "modele": m.nom}


# ------------------------------------------------------------------ envoi groupé
class EnvoiGroupe(BaseModel):
    client_ids: list[int] = Field(min_length=1, max_length=300)
    modele_id: int | None = None
    corps: str = ""


@router.post("/messagerie/envoi-groupe")
def envoi_groupe(corps: EnvoiGroupe, u: Utilisateur = Depends(exiger("messagerie", True)), db: Session = Depends(get_db)):
    """Envoie un modèle (ou un texte) à plusieurs clients ; chacun reçoit un message personnalisé. Les contacts bloqués sont ignorés."""
    if u.role not in ROLES_ENVOI_GROUPE:
        raise HTTPException(403, "Envoi groupé réservé à la direction, la réception et la vente.")
    modele = db.get(ModeleMessage, corps.modele_id) if corps.modele_id else None
    base = modele.corps if modele else corps.corps.strip()
    if not base:
        raise HTTPException(400, "Choisissez un modèle ou écrivez un message.")
    envoyes, ignores = 0, 0
    for cid in dict.fromkeys(corps.client_ids):
        cl = db.get(Client, cid)
        if not cl:
            continue
        c = db.query(Conversation).filter(Conversation.client_id == cid).first()
        if not c:
            c = Conversation(type="client", client_id=cid, canal="reception")
            db.add(c)
            db.flush()
        if c.bloque:
            ignores += 1
            continue
        poster(db, c, u, MessageIn(corps=rendre_modele(db, base, cl), modele=modele.nom if modele else ""))
        envoyes += 1
    db.commit()
    return {"envoyes": envoyes, "ignores": ignores}


# ------------------------------------------------------------------ fichiers, export, compteurs
@router.post("/messagerie/fichier")
async def envoyer_fichier(fichier: UploadFile = File(...), u: Utilisateur = Depends(exiger("messagerie", True))):
    """Envoie une pièce jointe (image, PDF, note vocale) avant de l'ajouter à un message."""
    return await fichiers.enregistrer(fichier, fichiers.IMAGES | fichiers.DOCUMENTS | fichiers.AUDIO)


@router.get("/messagerie/contacts/export.csv")
def export_csv(u: Utilisateur = Depends(exiger("messagerie"))
               , db: Session = Depends(get_db)):
    """Export CSV de la liste des contacts (identités anonymisées selon le rôle)."""
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";")
    w.writerow(["Contact", "Code client", "Canal", "Groupes", "Non lus", "Dernier message", "Date"])
    for c in db.query(Conversation).order_by(Conversation.dernier_message_at.desc()):
        if c.type == "equipe":
            continue
        x = _contact(db, c, u)
        w.writerow([x["nom"], x["code"] or "", x["canal"], ", ".join(x["groupes"]), x["non_lus"], x["dernier_message"], x["dernier_message_at"]])
    return Response("﻿" + sortie.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="contacts-messagerie.csv"'})


@router.get("/notifications/compteurs")
def compteurs(u: Utilisateur = Depends(utilisateur_courant), db: Session = Depends(get_db)):
    """Nombres affichés dans les bulles du menu : messages non lus, réservations en attente, arrivées du jour,
    prestations à faire (les miennes pour le personnel d'étage), factures à encaisser."""
    from ..security import PERMS
    res = {"messagerie": 0, "reservations": 0, "arrivees": 0, "services": 0, "factures": 0}
    if u.role in PERMS["messagerie"]["lecture"]:
        for c in db.query(Conversation):
            if c.type == "equipe" and c.groupes and u.role not in c.groupes:
                continue
            if not c.bloque:
                res["messagerie"] += _non_lus(db, c, u)
    if u.role in PERMS["reservations"]["lecture"]:
        res["reservations"] = db.query(func.count(Reservation.id)).filter(Reservation.statut == "en_attente").scalar()
        res["arrivees"] = db.query(func.count(Reservation.id)).filter(
            Reservation.date_arrivee <= date.today(), Reservation.statut == "confirmee").scalar()
    q = db.query(func.count(ServiceChambre.id)).filter(ServiceChambre.statut.in_(("a_faire", "en_cours")))
    if u.role in ("agent_etage", "maintenance"):
        q = q.filter(ServiceChambre.assigne_id == u.id)
    res["services"] = q.scalar()
    if u.role in PERMS["factures"]["lecture"]:
        res["factures"] = db.query(func.count(Facture.id)).filter(Facture.statut.in_(("emise", "partielle"))).scalar()
    return res
