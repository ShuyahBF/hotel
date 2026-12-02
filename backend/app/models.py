"""Tables de la base de données.

Tous les montants sont des ENTIERS en FCFA (pas de décimales).
Les lignes créées par le générateur de données de test portent `is_test = True` :
seul le super-administrateur peut les générer ou les supprimer.
"""
from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def maintenant() -> datetime:
    """Date et heure courantes (UTC, sans fuseau) : valeur par défaut des colonnes « créé le »."""
    return datetime.utcnow()


class Utilisateur(Base):
    """Compte du personnel de l'hôtel (connexion + fiche de personnel)."""
    __tablename__ = "utilisateurs"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    nom: Mapped[str] = mapped_column(String(80))
    prenom: Mapped[str] = mapped_column(String(80), default="")
    telephone: Mapped[str] = mapped_column(String(40), default="")
    role: Mapped[str] = mapped_column(String(30), index=True)
    poste: Mapped[str] = mapped_column(String(80), default="")
    mot_de_passe: Mapped[str] = mapped_column(String(300))
    actif: Mapped[bool] = mapped_column(Boolean, default=True)
    date_embauche: Mapped[date | None] = mapped_column(Date, nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Commodite(Base):
    """Commodité proposée dans les chambres (catalogue : ventilation, clim, wifi, TV, mini-bar…)."""
    __tablename__ = "commodites"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    libelle: Mapped[str] = mapped_column(String(80))
    categorie: Mapped[str] = mapped_column(String(40), default="Confort")
    icone: Mapped[str] = mapped_column(String(40), default="check")
    standard: Mapped[bool] = mapped_column(Boolean, default=False)  # incluse dans toutes les chambres (ventilation)


class Chambre(Base):
    """Chambre ou appartement (meublé ou non), vendu à la nuit, à la semaine ou au mois."""
    __tablename__ = "chambres"
    id: Mapped[int] = mapped_column(primary_key=True)
    numero: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    nom: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20), default="chambre")  # chambre | appartement
    categorie: Mapped[str] = mapped_column(String(40), default="Standard")
    meuble: Mapped[bool] = mapped_column(Boolean, default=True)
    etage: Mapped[int] = mapped_column(Integer, default=0)
    capacite: Mapped[int] = mapped_column(Integer, default=2)
    nb_lits: Mapped[int] = mapped_column(Integer, default=1)
    nb_pieces: Mapped[int] = mapped_column(Integer, default=1)
    superficie: Mapped[int] = mapped_column(Integer, default=20)
    tarif_nuit: Mapped[int] = mapped_column(Integer, default=0)
    tarif_semaine: Mapped[int] = mapped_column(Integer, default=0)
    tarif_mois: Mapped[int] = mapped_column(Integer, default=0)
    statut: Mapped[str] = mapped_column(String(20), default="libre", index=True)  # libre|occupee|nettoyage|maintenance|hors_service
    description: Mapped[str] = mapped_column(Text, default="")
    commodites: Mapped[list] = mapped_column(JSON, default=list)  # codes de commodités
    photos: Mapped[list] = mapped_column(JSON, default=list)  # URL de photos envoyées (sinon illustration générée)
    style: Mapped[int] = mapped_column(Integer, default=0)  # graine de l'illustration générée
    actif: Mapped[bool] = mapped_column(Boolean, default=True)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Client(Base):
    """Fiche de renseignements d'un client (obligatoire à l'arrivée)."""
    __tablename__ = "clients"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)  # C0001
    nom: Mapped[str] = mapped_column(String(80))
    prenom: Mapped[str] = mapped_column(String(80), default="")
    sexe: Mapped[str] = mapped_column(String(10), default="")
    date_naissance: Mapped[date | None] = mapped_column(Date, nullable=True)
    lieu_naissance: Mapped[str] = mapped_column(String(80), default="")
    nationalite: Mapped[str] = mapped_column(String(60), default="")
    profession: Mapped[str] = mapped_column(String(80), default="")
    type_piece: Mapped[str] = mapped_column(String(40), default="")
    numero_piece: Mapped[str] = mapped_column(String(60), default="")
    adresse: Mapped[str] = mapped_column(String(200), default="")
    ville: Mapped[str] = mapped_column(String(80), default="")
    pays: Mapped[str] = mapped_column(String(60), default="")
    telephone: Mapped[str] = mapped_column(String(40), default="", index=True)
    email: Mapped[str] = mapped_column(String(160), default="", index=True)
    immatriculation: Mapped[str] = mapped_column(String(30), default="")
    motif_sejour: Mapped[str] = mapped_column(String(60), default="")
    entreprise: Mapped[str] = mapped_column(String(120), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Reservation(Base):
    """Réservation d'une chambre pour un séjour (nuit, semaine ou mois)."""
    __tablename__ = "reservations"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(14), unique=True, index=True)  # R-2026-00001
    chambre_id: Mapped[int] = mapped_column(ForeignKey("chambres.id"), index=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id"), index=True)
    type_sejour: Mapped[str] = mapped_column(String(10), default="nuit")  # nuit | semaine | mois
    date_arrivee: Mapped[date] = mapped_column(Date, index=True)
    date_depart: Mapped[date] = mapped_column(Date, index=True)
    nb_adultes: Mapped[int] = mapped_column(Integer, default=1)
    nb_enfants: Mapped[int] = mapped_column(Integer, default=0)
    # en_attente | confirmee | arrivee (client dans l'hôtel) | depart | annulee | no_show
    statut: Mapped[str] = mapped_column(String(15), default="en_attente", index=True)
    source: Mapped[str] = mapped_column(String(15), default="reception")  # site | reception | telephone | agence
    montant_total: Mapped[int] = mapped_column(Integer, default=0)
    acompte_demande: Mapped[int] = mapped_column(Integer, default=0)
    demandes: Mapped[str] = mapped_column(Text, default="")
    checkin_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkout_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkin_par_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    checkout_par_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    cree_par_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)

    chambre: Mapped[Chambre] = relationship(lazy="joined")
    client: Mapped[Client] = relationship(lazy="joined")


class Facture(Base):
    """Facture ou proforma (même table : le type change quand le proforma est converti)."""
    __tablename__ = "factures"
    id: Mapped[int] = mapped_column(primary_key=True)
    numero: Mapped[str] = mapped_column(String(20), unique=True, index=True)  # PRO-2026-0001 / FAC-2026-0001
    type: Mapped[str] = mapped_column(String(10), default="proforma")  # proforma | facture
    statut: Mapped[str] = mapped_column(String(10), default="brouillon")  # proforma|emise|partielle|payee|annulee
    reservation_id: Mapped[int | None] = mapped_column(ForeignKey("reservations.id"), nullable=True, index=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id"), index=True)
    date_emission: Mapped[date] = mapped_column(Date, default=date.today, index=True)
    lignes: Mapped[list] = mapped_column(JSON, default=list)  # [{libelle, quantite, pu, service_id?}] (montants TTC)
    remise: Mapped[int] = mapped_column(Integer, default=0)
    tva_taux: Mapped[int] = mapped_column(Integer, default=18)
    total_ttc: Mapped[int] = mapped_column(Integer, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    emis_par_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)

    client: Mapped[Client] = relationship(lazy="joined")


class Paiement(Base):
    """Encaissement (acompte de réservation, règlement de facture)."""
    __tablename__ = "paiements"
    id: Mapped[int] = mapped_column(primary_key=True)
    facture_id: Mapped[int | None] = mapped_column(ForeignKey("factures.id"), nullable=True, index=True)
    reservation_id: Mapped[int | None] = mapped_column(ForeignKey("reservations.id"), nullable=True, index=True)
    montant: Mapped[int] = mapped_column(Integer)
    mode: Mapped[str] = mapped_column(String(20))  # especes|orange_money|moov_money|wave|carte|virement|cheque
    reference: Mapped[str] = mapped_column(String(80), default="")
    statut: Mapped[str] = mapped_column(String(12), default="reussi")  # reussi | echoue | rembourse
    source: Mapped[str] = mapped_column(String(10), default="caisse")  # caisse | en_ligne
    encaisse_par_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant, index=True)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class ArticleMinibar(Base):
    """Article du mini-bar (catalogue et dotation standard par chambre)."""
    __tablename__ = "articles_minibar"
    id: Mapped[int] = mapped_column(primary_key=True)
    nom: Mapped[str] = mapped_column(String(80))
    categorie: Mapped[str] = mapped_column(String(40), default="Boissons")
    prix: Mapped[int] = mapped_column(Integer, default=0)
    dotation: Mapped[int] = mapped_column(Integer, default=2)  # quantité remise dans chaque mini-bar
    actif: Mapped[bool] = mapped_column(Boolean, default=True)


class ServiceChambre(Base):
    """Fiche de service de chambre : ménage, repassage, inventaire mini-bar, blanchisserie, maintenance…

    Chaque prestation porte le membre du personnel affecté (`assigne_id`)."""
    __tablename__ = "services"
    id: Mapped[int] = mapped_column(primary_key=True)
    chambre_id: Mapped[int] = mapped_column(ForeignKey("chambres.id"), index=True)
    reservation_id: Mapped[int | None] = mapped_column(ForeignKey("reservations.id"), nullable=True, index=True)
    # menage|repassage|minibar|blanchisserie|room_service|petit_dejeuner|maintenance|autre
    type: Mapped[str] = mapped_column(String(20), index=True)
    statut: Mapped[str] = mapped_column(String(12), default="a_faire", index=True)  # a_faire|en_cours|termine|annule
    assigne_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True, index=True)
    lignes: Mapped[list] = mapped_column(JSON, default=list)  # mini-bar : [{article, qte_avant, qte_apres, prix}] ; autres : [{libelle, quantite, pu}]
    montant: Mapped[int] = mapped_column(Integer, default=0)  # montant à facturer
    notes: Mapped[str] = mapped_column(Text, default="")
    date_prevue: Mapped[date] = mapped_column(Date, default=date.today)
    debut_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    fin_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    facture_id: Mapped[int | None] = mapped_column(ForeignKey("factures.id"), nullable=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)

    chambre: Mapped[Chambre] = relationship(lazy="joined")


class Pointage(Base):
    """Arrivée / départ du personnel (pointage)."""
    __tablename__ = "pointages"
    id: Mapped[int] = mapped_column(primary_key=True)
    utilisateur_id: Mapped[int] = mapped_column(ForeignKey("utilisateurs.id"), index=True)
    debut: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    fin: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Planning(Base):
    """Équipe de travail d'un membre du personnel pour un jour donné."""
    __tablename__ = "plannings"
    id: Mapped[int] = mapped_column(primary_key=True)
    utilisateur_id: Mapped[int] = mapped_column(ForeignKey("utilisateurs.id"), index=True)
    jour: Mapped[date] = mapped_column(Date, index=True)
    equipe: Mapped[str] = mapped_column(String(12))  # matin | apres_midi | nuit | repos
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Conversation(Base):
    """Fil de discussion du Centre de messagerie : un client / visiteur, ou un canal d'équipe."""
    __tablename__ = "conversations"
    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(10), default="client", index=True)  # client | equipe
    client_id: Mapped[int | None] = mapped_column(ForeignKey("clients.id"), nullable=True, index=True)
    titre: Mapped[str] = mapped_column(String(120), default="")  # canal d'équipe ou visiteur sans fiche
    visiteur_telephone: Mapped[str] = mapped_column(String(40), default="")
    visiteur_email: Mapped[str] = mapped_column(String(160), default="")
    jeton_visiteur: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True, index=True)
    canal: Mapped[str] = mapped_column(String(12), default="reception")  # site | reception | whatsapp | interne
    groupes: Mapped[list] = mapped_column(JSON, default=list)
    bloque: Mapped[bool] = mapped_column(Boolean, default=False)
    alerte_gerant: Mapped[bool] = mapped_column(Boolean, default=True)
    dernier_message_at: Mapped[datetime] = mapped_column(DateTime, default=maintenant, index=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)

    client: Mapped[Client | None] = relationship(lazy="joined")


class Message(Base):
    """Message d'une conversation. `direction` est vue de l'hôtel : entrant = reçu du client."""
    __tablename__ = "messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id"), index=True)
    direction: Mapped[str] = mapped_column(String(10))  # entrant | sortant
    auteur_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    corps: Mapped[str] = mapped_column(Text, default="")
    media_url: Mapped[str] = mapped_column(String(300), default="")
    media_type: Mapped[str] = mapped_column(String(20), default="")  # image | document | audio
    media_nom: Mapped[str] = mapped_column(String(160), default="")
    reponse_a_id: Mapped[int | None] = mapped_column(ForeignKey("messages.id"), nullable=True)
    modele: Mapped[str] = mapped_column(String(80), default="")
    transfere: Mapped[bool] = mapped_column(Boolean, default=False)
    envoye_at: Mapped[datetime] = mapped_column(DateTime, default=maintenant, index=True)
    distribue_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    lu_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    echec_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class ModeleMessage(Base):
    """Modèle de message réutilisable (confirmation, rappel d'arrivée, remerciement…)."""
    __tablename__ = "modeles_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    nom: Mapped[str] = mapped_column(String(80), unique=True)
    corps: Mapped[str] = mapped_column(Text)  # variables : {{nom}} {{code}} {{arrivee}} {{depart}} {{chambre}} {{hotel}}


class Parametre(Base):
    """Réglage de l'établissement (clé / valeur JSON)."""
    __tablename__ = "parametres"
    cle: Mapped[str] = mapped_column(String(60), primary_key=True)
    valeur: Mapped[dict | list | str | int | None] = mapped_column(JSON, nullable=True)


class Audit(Base):
    """Journal des actions sensibles (connexions, générations de données de test, annulations…)."""
    __tablename__ = "audit"
    id: Mapped[int] = mapped_column(primary_key=True)
    utilisateur_id: Mapped[int | None] = mapped_column(ForeignKey("utilisateurs.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(60))
    detail: Mapped[str] = mapped_column(String(300), default="")
    cree_le: Mapped[datetime] = mapped_column(DateTime, default=maintenant, index=True)


class LectureConversation(Base):
    """Dernier message lu par un membre du personnel dans un canal d'équipe (pour les messages non lus)."""
    __tablename__ = "lectures_conversations"
    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id"), index=True)
    utilisateur_id: Mapped[int] = mapped_column(ForeignKey("utilisateurs.id"), index=True)
    dernier_message_id: Mapped[int] = mapped_column(Integer, default=0)
