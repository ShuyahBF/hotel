"""Conversion des lignes de la base en JSON, avec anonymisation selon le rôle de l'utilisateur."""
import re
from datetime import date, datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from .anonymisation import masque, nom_client, nom_personnel
from .models import (Chambre, Client, Conversation, Facture, Message, Paiement, Reservation, ServiceChambre,
                     Utilisateur)
from .security import ROLES, voit_identites
from .tarifs import total_facture


def iso(v):
    """Date / date-heure au format texte ISO (None reste None)."""
    return v.isoformat() if isinstance(v, (date, datetime)) else v


def s_chambre(c: Chambre) -> dict:
    """Chambre ou appartement (aucune donnée personnelle)."""
    return {
        "id": c.id, "numero": c.numero, "nom": c.nom, "type": c.type, "categorie": c.categorie, "meuble": c.meuble,
        "etage": c.etage, "capacite": c.capacite, "nb_lits": c.nb_lits, "nb_pieces": c.nb_pieces,
        "superficie": c.superficie, "tarif_nuit": c.tarif_nuit, "tarif_semaine": c.tarif_semaine,
        "tarif_mois": c.tarif_mois, "statut": c.statut, "description": c.description,
        "commodites": c.commodites or [], "photos": c.photos or [], "style": c.style, "actif": c.actif,
    }


def s_client(c: Client, viewer: Utilisateur) -> dict:
    """Fiche client : coordonnées et pièce d'identité masquées pour les rôles non autorisés."""
    return {
        "id": c.id, "code": c.code, "nom_affiche": nom_client(c, viewer),
        "nom": c.nom if voit_identites(viewer) else None, "prenom": c.prenom if voit_identites(viewer) else None,
        "sexe": c.sexe, "date_naissance": iso(c.date_naissance) if voit_identites(viewer) else None,
        "lieu_naissance": masque(c.lieu_naissance, viewer), "nationalite": c.nationalite, "profession": c.profession,
        "type_piece": c.type_piece, "numero_piece": masque(c.numero_piece, viewer),
        "adresse": masque(c.adresse, viewer), "ville": c.ville, "pays": c.pays,
        "telephone": masque(c.telephone, viewer), "email": masque(c.email, viewer),
        "immatriculation": masque(c.immatriculation, viewer), "motif_sejour": c.motif_sejour,
        "entreprise": masque(c.entreprise, viewer), "notes": masque(c.notes, viewer), "cree_le": iso(c.cree_le),
        "anonymise": not voit_identites(viewer),
        "fiche_complete": bool(c.nom and c.type_piece and c.numero_piece and c.nationalite and c.telephone),
    }


def paye_reservation(db: Session, rid: int) -> int:
    """Total encaissé (paiements réussis) pour une réservation."""
    return int(db.query(func.coalesce(func.sum(Paiement.montant), 0)).filter(
        Paiement.reservation_id == rid, Paiement.statut == "reussi").scalar() or 0)


def s_reservation(db: Session, r: Reservation, viewer: Utilisateur) -> dict:
    """Réservation avec chambre, client (anonymisé si besoin), montants et agents d'arrivée / départ."""
    paye = paye_reservation(db, r.id)
    # Prestations terminées et facturables (mini-bar consommé, repassage…) : elles s'ajoutent au montant dû
    services = int(db.query(func.coalesce(func.sum(ServiceChambre.montant), 0)).filter(
        ServiceChambre.reservation_id == r.id, ServiceChambre.statut == "termine").scalar() or 0)
    total_du = r.montant_total + services
    return {
        "id": r.id, "code": r.code, "chambre_id": r.chambre_id, "chambre": f"{r.chambre.numero} · {r.chambre.nom}",
        "chambre_numero": r.chambre.numero, "chambre_type": r.chambre.type, "client_id": r.client_id,
        "client": nom_client(r.client, viewer), "client_code": r.client.code, "type_sejour": r.type_sejour,
        "date_arrivee": iso(r.date_arrivee), "date_depart": iso(r.date_depart),
        "nuits": (r.date_depart - r.date_arrivee).days, "nb_adultes": r.nb_adultes, "nb_enfants": r.nb_enfants,
        "statut": r.statut, "source": r.source, "montant_total": r.montant_total, "acompte_demande": r.acompte_demande,
        "montant_services": services, "total_du": total_du, "paye": paye, "solde": max(0, total_du - paye),
        "demandes": r.demandes,
        "checkin_at": iso(r.checkin_at), "checkout_at": iso(r.checkout_at),
        "checkin_par": nom_personnel(db.get(Utilisateur, r.checkin_par_id), viewer) if r.checkin_par_id else None,
        "checkout_par": nom_personnel(db.get(Utilisateur, r.checkout_par_id), viewer) if r.checkout_par_id else None,
        "cree_le": iso(r.cree_le),
    }


def s_facture(db: Session, f: Facture, viewer: Utilisateur, detail: bool = False) -> dict:
    """Facture / proforma avec totaux, montant payé et solde."""
    tot = total_facture(f.lignes or [], f.remise, f.tva_taux)
    paye = int(db.query(func.coalesce(func.sum(Paiement.montant), 0)).filter(
        Paiement.facture_id == f.id, Paiement.statut == "reussi").scalar() or 0)
    res = {
        "id": f.id, "numero": f.numero, "type": f.type, "statut": f.statut, "reservation_id": f.reservation_id,
        "client_id": f.client_id, "client": nom_client(f.client, viewer), "client_code": f.client.code,
        "date_emission": iso(f.date_emission), "total_ttc": tot["total_ttc"], "total_ht": tot["total_ht"],
        "tva": tot["tva"], "tva_taux": f.tva_taux, "remise": f.remise, "paye": paye,
        "solde": max(0, tot["total_ttc"] - paye) if f.statut != "annulee" else 0,
    }
    if detail:
        res["lignes"] = f.lignes or []
        res["sous_total"] = tot["sous_total"]
        res["notes"] = f.notes
        res["emis_par"] = nom_personnel(db.get(Utilisateur, f.emis_par_id), viewer) if f.emis_par_id else None
        res["client_detail"] = {
            "adresse": masque(f.client.adresse, viewer), "telephone": masque(f.client.telephone, viewer),
            "email": masque(f.client.email, viewer), "entreprise": masque(f.client.entreprise, viewer),
        }
        res["paiements"] = [s_paiement(db, p, viewer) for p in
                            db.query(Paiement).filter(Paiement.facture_id == f.id).order_by(Paiement.cree_le)]
    return res


def s_paiement(db: Session, p: Paiement, viewer: Utilisateur) -> dict:
    """Paiement avec le nom (ou l'alias) de l'agent qui a encaissé."""
    return {
        "id": p.id, "facture_id": p.facture_id, "reservation_id": p.reservation_id, "montant": p.montant,
        "mode": p.mode, "reference": p.reference, "statut": p.statut, "source": p.source,
        "encaisse_par": nom_personnel(db.get(Utilisateur, p.encaisse_par_id), viewer) if p.encaisse_par_id else None,
        "cree_le": iso(p.cree_le),
    }


def s_service(db: Session, s: ServiceChambre, viewer: Utilisateur) -> dict:
    """Fiche de service : chaque prestation porte le nom (ou l'alias) du personnel affecté."""
    return {
        "id": s.id, "chambre_id": s.chambre_id, "chambre": f"{s.chambre.numero} · {s.chambre.nom}",
        "reservation_id": s.reservation_id, "type": s.type, "statut": s.statut, "assigne_id": s.assigne_id,
        "agent": nom_personnel(db.get(Utilisateur, s.assigne_id), viewer) if s.assigne_id else None,
        "lignes": s.lignes or [], "montant": s.montant, "notes": s.notes, "date_prevue": iso(s.date_prevue),
        "debut_at": iso(s.debut_at), "fin_at": iso(s.fin_at), "facture_id": s.facture_id, "cree_le": iso(s.cree_le),
    }


def s_personnel(u: Utilisateur, viewer: Utilisateur) -> dict:
    """Fiche du personnel (nom réel ou alias selon le rôle de celui qui regarde)."""
    visible = voit_identites(viewer) or viewer.id == u.id
    return {
        "id": u.id, "nom_affiche": nom_personnel(u, viewer), "nom": u.nom if visible else None,
        "prenom": u.prenom if visible else None, "email": u.email if visible else None,
        "telephone": u.telephone if visible else None, "role": u.role, "role_libelle": ROLES.get(u.role, u.role),
        "poste": u.poste, "actif": u.actif, "date_embauche": iso(u.date_embauche) if visible else None,
        "is_test": u.is_test, "anonymise": not visible,
    }


def nom_conversation(c: Conversation, viewer: Utilisateur) -> str:
    """Titre d'une conversation : client (ou alias), visiteur du site, ou canal d'équipe."""
    if c.type == "equipe":
        return c.titre
    if c.client:
        return nom_client(c.client, viewer)
    return c.titre if voit_identites(viewer) else f"Visiteur {c.id:04d}"


def _masquer_noms(texte: str, conv: Conversation | None, viewer: Utilisateur) -> str:
    """Pour un rôle anonymisé, le nom et le prénom du client cités dans un message sont remplacés par des points."""
    if not texte or conv is None or conv.client is None or voit_identites(viewer):
        return texte
    for mot in {conv.client.nom, conv.client.prenom}:
        if mot and len(mot.strip()) >= 3:
            texte = re.sub(re.escape(mot.strip()), "••••", texte, flags=re.IGNORECASE)
    return texte


def s_message(db: Session, m: Message, viewer: Utilisateur, conv: Conversation | None = None) -> dict:
    """Message : nom de l'agent expéditeur anonymisé si besoin ; statut d'envoi (envoyé / distribué / lu)."""
    statut = "echec" if m.echec_at else "lu" if m.lu_at else "distribue" if m.distribue_at else "envoye"
    auteur = None
    if m.auteur_id:
        auteur = nom_personnel(db.get(Utilisateur, m.auteur_id), viewer)
    elif m.direction == "entrant" and conv is not None:
        auteur = nom_conversation(conv, viewer)
    return {
        "id": m.id, "conversation_id": m.conversation_id, "direction": m.direction, "auteur": auteur,
        "corps": _masquer_noms(m.corps, conv, viewer), "media_url": m.media_url, "media_type": m.media_type, "media_nom": m.media_nom,
        "reponse_a_id": m.reponse_a_id, "modele": m.modele, "transfere": m.transfere, "envoye_at": iso(m.envoye_at),
        "statut": statut, "mon_message": bool(m.auteur_id and m.auteur_id == viewer.id),
    }
