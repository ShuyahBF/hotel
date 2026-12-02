"""Générateur de DONNÉES DE TEST (réservé au super-administrateur).

Tout ce qui est créé ici porte `is_test = True` : la suppression retire uniquement ces lignes (jamais les
données réelles saisies par l'hôtel). Les dates sont calculées par rapport à AUJOURD'HUI pour que le site
soit toujours « vivant » (arrivées du jour, séjours en cours, réservations à venir).
"""
import random
import re
import secrets
import unicodedata
from datetime import date, datetime, timedelta

from sqlalchemy import func, or_, update
from sqlalchemy.orm import Session

from . import security, tarifs
from .models import (Audit, Chambre, Client, Conversation, Facture, Message, Paiement, Planning, Pointage, Reservation,
                     ServiceChambre, Utilisateur)
from .routes.clients import prochain_code
from .routes.factures import lignes_reservation, ligne_service, recalculer_statut
from .routes.reservations import nouveau_code
from .routes.services import calculer_montant, creer_service, lignes_minibar_initiales

NOMS = ["OUEDRAOGO", "SAWADOGO", "KABORE", "ZONGO", "TRAORE", "COMPAORE", "SANOU", "OUATTARA", "BADINI", "SOME", "DIALLO",
        "SIMPORE", "TAPSOBA", "NIKIEMA", "YAMEOGO", "BELEM", "KONATE", "COULIBALY", "ILBOUDO", "BARRY", "ZIDA", "THIOMBIANO"]
PRENOMS_F = ["Awa", "Fatimata", "Aminata", "Salimata", "Mariam", "Rasmata", "Alimata", "Christelle", "Estelle", "Nadège", "Josiane", "Pauline"]
PRENOMS_M = ["Boureima", "Adama", "Ibrahim", "Issouf", "Moussa", "Abdoul", "Jean-Baptiste", "Eric", "Serge", "Yacouba", "Hamidou", "Lassané"]
ETRANGERS = [  # (nationalité, pays, nom, prénom, sexe)
    ("Française", "France", "MARTIN", "Claire", "F"), ("Française", "France", "BERNARD", "Julien", "M"),
    ("Ivoirienne", "Côte d'Ivoire", "KOUASSI", "Yao", "M"), ("Ivoirienne", "Côte d'Ivoire", "BAMBA", "Mariam", "F"),
    ("Malienne", "Mali", "KEITA", "Seydou", "M"), ("Togolaise", "Togo", "AGBODJAN", "Kossi", "M"),
    ("Béninoise", "Bénin", "HOUNKPATIN", "Rodrigue", "M"), ("Nigérienne", "Niger", "MAMANE", "Hadiza", "F"),
    ("Sénégalaise", "Sénégal", "NDIAYE", "Ousmane", "M"), ("Ghanéenne", "Ghana", "MENSAH", "Kwame", "M"),
    ("Libanaise", "Liban", "HADDAD", "Karim", "M"), ("Canadienne", "Canada", "TREMBLAY", "Sophie", "F"),
    ("Allemande", "Allemagne", "SCHMIDT", "Lukas", "M"), ("Chinoise", "Chine", "WANG", "Li", "M"),
]
VILLES = ["Ouagadougou", "Bobo-Dioulasso", "Koudougou", "Ouahigouya", "Banfora", "Fada N'Gourma", "Kaya", "Dédougou"]
METIERS = ["Commerçant", "Ingénieur", "Enseignante", "Médecin", "Consultant", "Étudiant", "Chauffeur", "Comptable", "Entrepreneur", "Fonctionnaire", "Journaliste"]
MOTIFS = ["Affaires", "Tourisme", "Famille", "Mission", "Séminaire", "Santé", "Études"]
PIECES = ["Carte nationale d'identité (CNIB)", "Passeport", "Permis de conduire", "Carte consulaire"]

# (numéro, nom, type, catégorie, meublé, étage, capacité, lits, pièces, m², nuit, commodités en plus de la ventilation)
ECO = ["douche", "eau_chaude", "penderie", "moustiquaire"]
CONF = ["climatisation", "wifi", "tv_nationale", "douche", "eau_chaude", "penderie", "bureau", "telephone"]
SUP = CONF + ["tv_satellite", "minibar", "coffre_fort", "seche_cheveux", "articles_toilette", "room_service", "ascenseur"]
SUITE = SUP + ["baignoire", "salon", "balcon", "peignoirs", "fer_repasser", "vue_ville", "petit_dejeuner"]
STUDIO = ["climatisation", "wifi", "tv_nationale", "douche", "eau_chaude", "cuisine_equipee", "refrigerateur", "penderie", "groupe_electrogene"]
APPART = STUDIO + ["tv_satellite", "salon", "lave_linge", "micro_ondes", "balcon", "fer_repasser", "parking"]
NON_MEUBLE = ["douche", "eau_chaude", "climatisation", "groupe_electrogene", "parking", "penderie"]
CHAMBRES = [
    ("101", "Chambre Standard Ventilée", "chambre", "Standard", True, 1, 2, 1, 1, 16, 12000, ECO),
    ("102", "Chambre Standard Ventilée", "chambre", "Standard", True, 1, 2, 1, 1, 16, 12000, ECO),
    ("103", "Chambre Standard Ventilée", "chambre", "Standard", True, 1, 3, 2, 1, 18, 14000, ECO + ["tv_nationale"]),
    ("104", "Chambre Standard Climatisée", "chambre", "Standard", True, 1, 2, 1, 1, 18, 18000, ECO + ["climatisation", "tv_nationale", "wifi"]),
    ("105", "Chambre Standard Climatisée", "chambre", "Standard", True, 1, 2, 1, 1, 18, 18000, ECO + ["climatisation", "tv_nationale", "wifi"]),
    ("106", "Chambre Standard Climatisée", "chambre", "Standard", True, 1, 3, 2, 1, 20, 20000, ECO + ["climatisation", "tv_nationale", "wifi", "bureau"]),
    ("201", "Chambre Confort", "chambre", "Confort", True, 2, 2, 1, 1, 22, 28000, CONF + ["minibar", "tv_satellite"]),
    ("202", "Chambre Confort", "chambre", "Confort", True, 2, 2, 1, 1, 22, 28000, CONF + ["minibar", "tv_satellite"]),
    ("203", "Chambre Confort Twin", "chambre", "Confort", True, 2, 2, 2, 1, 24, 30000, CONF + ["minibar", "tv_satellite"]),
    ("204", "Chambre Supérieure", "chambre", "Supérieure", True, 2, 2, 1, 1, 26, 35000, SUP),
    ("205", "Chambre Supérieure", "chambre", "Supérieure", True, 2, 3, 2, 1, 28, 38000, SUP),
    ("206", "Chambre Supérieure", "chambre", "Supérieure", True, 2, 2, 1, 1, 26, 35000, SUP + ["balcon"]),
    ("207", "Chambre Familiale", "chambre", "Familiale", True, 2, 4, 3, 1, 34, 45000, SUP + ["balcon"]),
    ("301", "Junior Suite", "chambre", "Suite", True, 3, 2, 1, 2, 40, 55000, SUITE),
    ("302", "Junior Suite", "chambre", "Suite", True, 3, 2, 1, 2, 40, 55000, SUITE),
    ("303", "Suite Prestige", "chambre", "Suite", True, 3, 3, 2, 2, 55, 75000, SUITE + ["navette_aeroport", "conciergerie"]),
    ("304", "Suite Présidentielle", "chambre", "Suite", True, 3, 4, 2, 3, 80, 110000, SUITE + ["navette_aeroport", "conciergerie", "salle_sport", "piscine"]),
    ("A1", "Studio Meublé", "appartement", "Studio", True, 4, 2, 1, 1, 30, 30000, STUDIO),
    ("A2", "Studio Meublé", "appartement", "Studio", True, 4, 2, 1, 1, 32, 32000, STUDIO + ["tv_satellite"]),
    ("A3", "Appartement 2 Pièces Meublé", "appartement", "Appartement", True, 4, 4, 2, 2, 55, 50000, APPART),
    ("A4", "Appartement 2 Pièces Meublé", "appartement", "Appartement", True, 4, 4, 2, 2, 55, 50000, APPART),
    ("A5", "Appartement 3 Pièces Meublé", "appartement", "Appartement", True, 5, 6, 3, 3, 85, 75000, APPART + ["bureau", "securite_24h"]),
    ("A6", "Appartement 3 Pièces Meublé", "appartement", "Appartement", True, 5, 6, 3, 3, 85, 75000, APPART + ["bureau", "securite_24h"]),
    ("B1", "Studio Non Meublé", "appartement", "Studio", False, 5, 2, 1, 1, 30, 18000, NON_MEUBLE),
    ("B2", "Appartement 2 Pièces Non Meublé", "appartement", "Appartement", False, 5, 4, 2, 2, 55, 28000, NON_MEUBLE + ["balcon"]),
    ("B3", "Appartement 3 Pièces Non Meublé", "appartement", "Appartement", False, 5, 6, 3, 3, 85, 42000, NON_MEUBLE + ["balcon", "securite_24h"]),
    ("B4", "Villa 4 Pièces Non Meublée", "appartement", "Villa", False, 0, 8, 4, 4, 140, 65000, NON_MEUBLE + ["parking", "securite_24h", "balcon"]),
]

PERSONNEL = [  # (rôle, prénom, nom, poste)
    ("admin", "Salif", "OUEDRAOGO", "Administrateur du site"), ("gerant", "Rakiswendé", "KABORE", "Gérant de l'hôtel"),
    ("receptionniste", "Aïcha", "ZONGO", "Réceptionniste de jour"), ("receptionniste", "Désiré", "SOME", "Réceptionniste de nuit"),
    ("vendeur", "Clarisse", "TAPSOBA", "Chargée des ventes"), ("vendeur", "Wendyam", "NIKIEMA", "Chargé des ventes"),
    ("caissier", "Estelle", "SIMPORE", "Caissière"), ("caissier", "Boukary", "SANOU", "Caissier"),
    ("comptable", "Fatoumata", "COULIBALY", "Comptable"), ("gouvernante", "Pauline", "YAMEOGO", "Gouvernante générale"),
    ("agent_etage", "Alimata", "BELEM", "Femme de chambre"), ("agent_etage", "Salamata", "ILBOUDO", "Femme de chambre"),
    ("agent_etage", "Idrissa", "KONATE", "Agent d'étage"), ("agent_etage", "Nadège", "ZIDA", "Femme de chambre"),
    ("maintenance", "Hamidou", "THIOMBIANO", "Technicien polyvalent"),
]

CONVERSATIONS = [  # (message du client, réponse de l'hôtel)
    ("Bonjour, avez-vous une chambre climatisée disponible pour ce week-end ?", "Bonjour ! Oui, nous avons des chambres Confort et Supérieure. Pour combien de personnes ?"),
    ("Je voudrais réserver un appartement meublé pour un mois, quel est le tarif ?", "Bonjour, nos appartements meublés à partir de 2 pièces sont proposés au mois avec tarif dégressif. Je vous prépare un proforma."),
    ("Pouvez-vous me confirmer l'heure d'arrivée ?", "L'arrivée se fait à partir de 14h00. Pensez à votre pièce d'identité."),
    ("Y a-t-il un parking sécurisé et le wifi ?", "Oui, parking sécurisé et wifi haut débit dans toutes les chambres climatisées."),
    ("Merci pour le séjour, tout était parfait !", "Merci à vous, nous espérons vous revoir très bientôt."),
    ("Est-il possible d'avoir un départ tardif demain ?", "Départ tardif possible jusqu'à 15h selon disponibilité, supplément de 5 000 FCFA."),
    ("Pouvez-vous envoyer la facture de mon séjour ?", "Bien sûr, la facture est disponible à la réception ; je vous l'envoie en pièce jointe dès qu'elle est émise."),
    ("Navette depuis l'aéroport possible ?", "Oui, navette sur demande 24h à l'avance : indiquez-nous votre numéro de vol."),
    ("J'ai besoin du repassage de 5 chemises svp.", "C'est noté, une femme de chambre passera récupérer le linge dans la matinée."),
    ("Le mini-bar de la chambre est vide, pouvez-vous le recharger ?", "Nous passons faire l'inventaire et recharger le mini-bar dans l'heure."),
]
VISITEURS = [("Mohamed Cissé", "mohamed.cisse@gmail.com", "Bonjour, vos tarifs à la semaine pour un studio ?"),
             ("Grace Mensah", "+233 24 555 01 22", "Hello, do you speak English? I need a room for 3 nights."),
             ("Aline Bationo", "aline.bationo@gmail.com", "Je cherche une salle pour un séminaire de 20 personnes, c'est possible ?"),
             ("Paul Kientega", "+226 70 22 33 44", "Une chambre libre demain soir svp ?")]
CANAL_MESSAGES = {
    "Équipe Générale": ["Bonne journée à toute l'équipe ! Rappel : réunion du personnel demain à 8h.", "Le taux d'occupation du week-end dépasse 85 %, soyez vigilants sur l'accueil."],
    "Réception": ["Le client de la 204 demande un départ tardif, accord donné jusqu'à 15h.", "Arrivée groupe de 6 personnes à 18h : préparer les fiches de renseignements."],
    "Étages et Ménage": ["La chambre 103 est prête, vous pouvez la libérer.", "Merci de vérifier l'inventaire des mini-bars des chambres 201 à 207 avant midi."],
    "Caisse et Comptabilité": ["Clôture de caisse d'hier validée.", "Deux factures restent partiellement payées : relance à faire."],
    "Direction": ["Point hebdomadaire : taux d'occupation et impayés à présenter vendredi."],
}


def _tel(r: random.Random) -> str:
    """Numéro de téléphone fictif (format burkinabè : +226 XX XX XX XX)."""
    pref = r.choice(["70", "71", "72", "73", "74", "75", "76", "77", "78", "60", "61", "66", "01", "07"])
    return f"+226 {pref} {r.randint(10, 99)} {r.randint(10, 99)} {r.randint(10, 99)}"


def _sans_accent(t: str) -> str:
    """Minuscules sans accents ni espaces (pour fabriquer des e-mails fictifs)."""
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", t.lower()).encode("ascii", "ignore").decode())


def etat(db: Session) -> dict:
    """Nombre de lignes de test par table (pour l'écran du super-administrateur)."""
    return {nom: db.query(func.count(m.id)).filter(m.is_test.is_(True)).scalar() for nom, m in (
        ("chambres", Chambre), ("clients", Client), ("reservations", Reservation), ("factures", Facture), ("paiements", Paiement),
        ("services", ServiceChambre), ("conversations", Conversation), ("messages", Message), ("personnel", Utilisateur),
        ("pointages", Pointage), ("plannings", Planning))}


def generer(db: Session, mot_de_passe: str, auteur: Utilisateur | None = None) -> dict:
    """Génère un hôtel de démonstration complet. Retourne les compteurs. Refuse si des données de test existent déjà."""
    if etat(db)["chambres"] or etat(db)["clients"]:
        raise ValueError("Des données de test existent déjà : supprimez-les avant d'en générer de nouvelles.")
    r = random.Random()
    auj, maintenant = date.today(), datetime.utcnow()

    # ---------------------------------------------------------------- personnel
    mdp = security.hacher(mot_de_passe)
    pers: list[Utilisateur] = []
    for role, prenom, nom, poste in PERSONNEL:
        u = Utilisateur(email=f"{_sans_accent(prenom)}.{_sans_accent(nom)}@hotel-demo.test", nom=nom, prenom=prenom, role=role,
                        poste=poste, telephone=_tel(r), date_embauche=auj - timedelta(days=r.randint(90, 1800)),
                        mot_de_passe=mdp, is_test=True)
        db.add(u)
        pers.append(u)
    db.flush()
    par_role = lambda *roles: [u for u in pers if u.role in roles]  # noqa: E731
    receptions, caissiers = par_role("receptionniste", "vendeur"), par_role("caissier", "receptionniste")

    # ---------------------------------------------------------------- chambres
    chs: list[Chambre] = []
    for i, (num, nom, typ, cat, meuble, etage, cap, lits, pieces, m2, nuit, comm) in enumerate(CHAMBRES):
        sem = round(nuit * (5.2 if typ == "appartement" else 6.0) / 500) * 500
        mois = round(nuit * (16 if typ == "appartement" else 21) / 1000) * 1000
        desc = (f"{nom} de {m2} m² au {'rez-de-chaussée' if etage == 0 else f'{etage}e étage'}, {lits} lit(s), "
                f"{'meublé(e) et équipé(e)' if meuble else 'non meublé(e) : idéal pour installer votre propre mobilier'}. "
                f"Séjour à la nuit, à la semaine ou au mois.")
        c = Chambre(numero=num, nom=nom, type=typ, categorie=cat, meuble=meuble, etage=etage, capacite=cap, nb_lits=lits,
                    nb_pieces=pieces, superficie=m2, tarif_nuit=nuit, tarif_semaine=sem, tarif_mois=mois, description=desc,
                    commodites=["ventilation"] + comm, style=i, is_test=True)
        db.add(c)
        chs.append(c)
    db.flush()
    hors_service = chs[-3]      # une chambre hors service (aucune réservation générée)
    hors_service.statut = "hors_service"

    # ---------------------------------------------------------------- clients
    clients: list[Client] = []
    def nouveau_client(nom, prenom, sexe, nat, pays, i):
        dn = auj - timedelta(days=r.randint(20 * 365, 62 * 365))
        c = Client(code=prochain_code(db), nom=nom, prenom=prenom, sexe=sexe, date_naissance=dn, lieu_naissance=r.choice(VILLES),
                   nationalite=nat, profession=r.choice(METIERS), type_piece=r.choice(PIECES[:2] if nat != "Burkinabè" else PIECES),
                   numero_piece=("B" if r.random() < .6 else "P") + str(r.randint(10_000_000, 99_999_999)),
                   adresse=f"Secteur {r.randint(1, 30)}, {r.choice(VILLES)}", ville=r.choice(VILLES) if nat == "Burkinabè" else "",
                   pays=pays, telephone=_tel(r), email=f"{_sans_accent(prenom)}.{_sans_accent(nom)}@gmail.com",
                   immatriculation=f"11 {chr(65 + r.randint(0, 25))}{chr(65 + r.randint(0, 25))} {r.randint(1000, 9999)}" if r.random() < .35 else "",
                   motif_sejour=r.choice(MOTIFS), entreprise=r.choice(["", "", "SONABEL", "Orange Burkina", "Coris Bank", "ONG Solidarité", "Faso Transport"]),
                   cree_le=maintenant - timedelta(days=r.randint(0, 180)), is_test=True)
        db.add(c)
        db.flush()
        clients.append(c)
    # Premier client : exemple d'identification local imposé par les règles du propriétaire (BADINI Awa, awa.badini@gmail.com)
    nouveau_client("BADINI", "Awa", "F", "Burkinabè", "Burkina Faso", 0)
    for i in range(1, 70):
        sexe = r.choice("FM")
        nouveau_client(r.choice(NOMS), r.choice(PRENOMS_F if sexe == "F" else PRENOMS_M), sexe, "Burkinabè", "Burkina Faso", i)
    for nom_e in ETRANGERS:
        nouveau_client(nom_e[2], nom_e[3], nom_e[4], nom_e[0], nom_e[1], 0)
    # Évite les e-mails en doublon des tirages aléatoires
    vus: set[str] = set()
    for c in clients:
        base, k = c.email, 1
        while c.email in vus:
            c.email = base.replace("@", f"{k}@")
            k += 1
        vus.add(c.email)

    # ---------------------------------------------------------------- réservations (par chambre, séjours successifs)
    resas: list[Reservation] = []
    debut = auj - timedelta(days=150)
    limite = auj + timedelta(days=60)
    for ch in chs:
        if ch is hors_service:
            continue
        appart = ch.type == "appartement"
        curseur = debut + timedelta(days=r.randint(0, 20))
        prec_en_sejour = False
        while curseur < limite:
            type_s = r.choices(["nuit", "semaine", "mois"], [25, 35, 40] if appart else [82, 14, 4])[0]
            nombre = r.randint(1, 5) if type_s == "nuit" else r.randint(1, 3)
            depart = tarifs.depart_pour(type_s, curseur, nombre)
            cl = r.choice(clients)
            adultes = r.randint(1, max(1, min(ch.capacite, 3)))
            lead = r.randint(0, 25)
            if depart < auj or (depart == auj and r.random() < .5):
                statut = "depart"
            elif curseur <= auj <= depart:
                # Un départ attendu aujourd'hui (client encore en séjour) ; si le séjour suivant commence aujourd'hui, il reste « confirmé »
                statut = "arrivee"
            else:
                statut = None
            if curseur == auj and prec_en_sejour:
                statut = "confirmee"
            if statut is None:
                statut = r.choices(["confirmee", "en_attente", "annulee"], [68, 22, 10])[0]
            elif statut == "depart" and r.random() < .09:
                statut = r.choice(["annulee", "no_show"])
            source = r.choices(["reception", "site", "telephone", "agence"], [38, 32, 22, 8])[0]
            cree = datetime.combine(curseur, datetime.min.time()) - timedelta(days=lead) + timedelta(hours=r.randint(8, 18))
            if cree > maintenant:
                cree = maintenant - timedelta(hours=r.randint(1, 20))
            if statut == "en_attente" and source == "site":
                cree = maintenant - timedelta(hours=r.randint(1, 10))  # option encore valable (délai de 24 h)
            total = tarifs.prix_sejour(ch, type_s, curseur, depart)
            res = Reservation(code="T" + secrets.token_hex(6), chambre_id=ch.id, client_id=cl.id, type_sejour=type_s, date_arrivee=curseur,
                              date_depart=depart, nb_adultes=adultes, nb_enfants=r.choice([0, 0, 0, 1]) if ch.capacite > adultes else 0,
                              statut=statut, source=source, montant_total=total, acompte_demande=-(-total * 30 // 100 // 100) * 100,
                              demandes=r.choice(["", "", "Arrivée tardive", "Lit bébé", "Étage élevé", "Facture au nom de l'entreprise", ""]),
                              cree_par_id=r.choice(receptions).id if source != "site" else None, cree_le=cree, is_test=True)
            if statut in ("depart", "arrivee"):
                res.checkin_at = datetime.combine(curseur, datetime.min.time()) + timedelta(hours=r.randint(13, 20))
                res.checkin_par_id = r.choice(receptions).id
            if statut == "depart":
                res.checkout_at = datetime.combine(depart, datetime.min.time()) + timedelta(hours=r.randint(8, 12))
                res.checkout_par_id = r.choice(receptions).id
            db.add(res)
            resas.append(res)
            prec_en_sejour = statut == "arrivee" and depart == auj
            curseur = depart + timedelta(days=r.choice([0, 0, 1, 2, 3, 5, 8]))
    db.flush()
    # Codes de réservation séquentiels par ordre de création
    for res in sorted(resas, key=lambda x: x.cree_le):
        res.code = nouveau_code(db)
        db.flush()
    for res in resas:
        if res.statut == "arrivee":
            res.chambre.statut = "occupee"
    # Deux chambres libres sans séjour dans les 4 prochains jours passent en maintenance
    libres = [c for c in chs if c.statut == "libre" and not any(
        y.chambre_id == c.id and y.statut in tarifs.STATUTS_BLOQUANTS and y.date_arrivee < auj + timedelta(days=4) and y.date_depart > auj
        for y in resas)]
    for c in libres[:2]:
        c.statut = "maintenance"
    # Arrivées du jour : transforme quelques réservations « confirmées » de la fenêtre en arrivées attendues aujourd'hui
    futures = [x for x in resas if x.statut == "confirmee" and x.chambre.statut == "libre" and x.date_arrivee > auj]
    deja = {x.chambre_id for x in resas if x.date_arrivee == auj}
    pris = 0
    for x in sorted(futures, key=lambda x: x.date_arrivee):
        if pris >= 3 or x.chambre_id in deja:
            continue
        # La séquence de la chambre doit rester cohérente : on ne décale que si aucune autre réservation ne gêne
        avant = [y for y in resas if y.chambre_id == x.chambre_id and y is not x and y.statut in tarifs.STATUTS_BLOQUANTS
                 and y.date_arrivee < x.date_depart and y.date_depart > auj]
        if not avant:
            nuits = (x.date_depart - x.date_arrivee).days
            x.date_arrivee, x.date_depart = auj, auj + timedelta(days=nuits)
            x.montant_total = tarifs.prix_sejour(x.chambre, x.type_sejour, x.date_arrivee, x.date_depart)
            x.cree_le = min(x.cree_le, maintenant - timedelta(days=2))
            deja.add(x.chambre_id)
            pris += 1

    # ---------------------------------------------------------------- services, factures, paiements
    agents = par_role("agent_etage")
    def agent():
        return r.choice(agents)

    def paiement(montant, mode, quand, res, fac=None, en_ligne=False):
        p = Paiement(reservation_id=res.id, facture_id=fac.id if fac else None, montant=montant, mode=mode,
                     reference=f"T{r.randint(100000, 999999)}", statut="reussi", source="en_ligne" if en_ligne else "caisse",
                     encaisse_par_id=None if en_ligne else r.choice(caissiers).id, cree_le=quand, is_test=True)
        db.add(p)
        return p

    for res in resas:
        ch = res.chambre
        reel = res.statut in ("depart", "arrivee")
        # Prestations réalisées pendant le séjour
        svc: list[ServiceChambre] = []
        if reel:
            jour_s = min(res.date_arrivee + timedelta(days=1), auj)
            if "minibar" in ch.commodites and r.random() < .65:
                lignes = lignes_minibar_initiales(db)
                for l in lignes:
                    l["qte_apres"] = max(0, l["qte_avant"] - r.choice([0, 0, 1, 1, 2]))
                s = creer_service(db, ch, "minibar", jour_s, res.id, agent(), "Inventaire mini-bar", lignes, True)
                svc.append(s)
            if r.random() < .3:
                pieces = r.randint(2, 8)
                lignes = [{"libelle": "Chemise / pantalon repassé", "quantite": pieces, "pu": 500}]
                svc.append(creer_service(db, ch, "repassage", jour_s, res.id, agent(), "", lignes, True))
            if r.random() < .12:
                svc.append(creer_service(db, ch, "blanchisserie", jour_s, res.id, agent(), "", [{"libelle": "Lessive complète", "quantite": 1, "pu": 3500}], True))
            if r.random() < .18:
                svc.append(creer_service(db, ch, "room_service", jour_s, res.id, agent(), "Repas en chambre", [{"libelle": "Plat du jour et boisson", "quantite": r.randint(1, 3), "pu": 4500}], True))
            if res.statut == "depart" or r.random() < .5:
                svc.append(creer_service(db, ch, "menage", jour_s, res.id, agent(), "Ménage quotidien", None, True))
            for s in svc:
                s.montant = calculer_montant(s.type, s.lignes)
                if res.statut == "depart" or s.date_prevue < auj:
                    s.statut = "termine"
                    s.debut_at = datetime.combine(s.date_prevue, datetime.min.time()) + timedelta(hours=9)
                    s.fin_at = s.debut_at + timedelta(minutes=r.randint(20, 55))
                s.cree_le = datetime.combine(s.date_prevue, datetime.min.time())
            if res.statut == "depart":
                fin = res.date_depart
                m = creer_service(db, ch, "menage", fin, res.id, agent(), "Remise en état après départ", None, True)
                m.cree_le = datetime.combine(fin, datetime.min.time()) + timedelta(hours=12)
                if fin < auj or r.random() < .5:
                    m.statut, m.debut_at = "termine", datetime.combine(fin, datetime.min.time()) + timedelta(hours=13)
                    m.fin_at = m.debut_at + timedelta(minutes=r.randint(25, 50))
        db.flush()
        # Facture et paiements
        if res.statut == "depart":
            lignes, services = lignes_reservation(db, res, True)
            fac = Facture(numero=tarifs.numero_facture(db, "facture"), type="facture", statut="emise", reservation_id=res.id,
                          client_id=res.client_id, date_emission=res.date_depart, lignes=lignes, tva_taux=18,
                          emis_par_id=r.choice(caissiers).id, is_test=True, cree_le=res.checkout_at)
            db.add(fac)
            db.flush()
            for s in services:
                s.facture_id = fac.id
            total = tarifs.total_facture(lignes, 0, 18)["total_ttc"]
            mode = r.choices(["especes", "orange_money", "moov_money", "carte", "virement", "wave"], [30, 28, 14, 14, 8, 6])[0]
            sort = r.random()
            if res.source == "site" or (r.random() < .4):
                acompte = min(total, res.acompte_demande)
                paiement(acompte, r.choice(["orange_money", "moov_money", "wave", "carte"]), res.cree_le + timedelta(minutes=r.randint(5, 600)), res, fac, res.source == "site")
                total_paye = acompte
            else:
                total_paye = 0
            reste = total - total_paye
            if sort < .88:
                if reste:
                    paiement(reste, mode, res.checkout_at, res, fac)
            elif sort < .95:
                partie = round(reste * .6 / 500) * 500
                if partie:
                    paiement(partie, mode, res.checkout_at, res, fac)
            db.flush()
            recalculer_statut(db, fac)
        elif res.statut == "arrivee":
            total = res.montant_total
            if r.random() < .55:
                paiement(total if r.random() < .4 else min(total, res.acompte_demande), r.choice(["especes", "orange_money", "carte", "wave"]), res.checkin_at, res)
        elif res.statut == "confirmee":
            if res.source == "site" or r.random() < .55:
                paiement(res.acompte_demande, r.choice(["orange_money", "moov_money", "wave", "carte"]), res.cree_le + timedelta(minutes=r.randint(5, 400)), res, None, res.source == "site")
            if r.random() < .25:
                lignes, _ = lignes_reservation(db, res, False)
                db.add(Facture(numero=tarifs.numero_facture(db, "proforma"), type="proforma", statut="proforma", reservation_id=res.id,
                               client_id=res.client_id, lignes=lignes, tva_taux=18, emis_par_id=r.choice(receptions).id,
                               date_emission=min(auj, res.cree_le.date()), is_test=True, cree_le=res.cree_le))
                db.flush()
        db.flush()
    # Chambres dont le départ est prévu aujourd'hui ou déjà parties aujourd'hui : en nettoyage avec ménage à faire
    for ch in chs:
        if ch.statut == "maintenance":
            creer_service(db, ch, "maintenance", auj, None, par_role("maintenance")[0], "Climatiseur à vérifier / fuite robinet", [], True)
    for res in resas:
        if res.statut == "depart" and res.date_depart == auj and res.chambre.statut == "libre":
            res.chambre.statut = "nettoyage"
    db.flush()

    # ---------------------------------------------------------------- messagerie
    avec_resa = [x for x in resas if x.statut in ("arrivee", "confirmee", "depart")]
    choisis = r.sample(avec_resa, min(24, len(avec_resa)))
    deja_client: set[int] = set()
    n_conv = 0
    for res in choisis:
        if res.client_id in deja_client:
            continue
        deja_client.add(res.client_id)
        q, rep = r.choice(CONVERSATIONS)
        t0 = maintenant - timedelta(days=r.randint(0, 9), hours=r.randint(0, 20))
        canal = r.choice(["whatsapp", "reception", "site", "reception"])
        conv = Conversation(type="client", client_id=res.client_id, canal=canal, is_test=True, cree_le=t0,
                            groupes=r.choice([[], [], ["VIP"], ["Séjour longue durée"], ["Entreprise"], ["À rappeler"]]))
        db.add(conv)
        db.flush()
        m1 = Message(conversation_id=conv.id, direction="entrant", corps=q, envoye_at=t0, is_test=True)
        db.add(m1)
        non_lu = r.random() < .4
        if not non_lu:
            m1.distribue_at = m1.lu_at = t0 + timedelta(minutes=2)
            t1 = t0 + timedelta(minutes=r.randint(3, 40))
            m2 = Message(conversation_id=conv.id, direction="sortant", auteur_id=r.choice(receptions).id, corps=rep, envoye_at=t1,
                         distribue_at=t1 + timedelta(seconds=20), lu_at=t1 + timedelta(minutes=5) if r.random() < .7 else None, is_test=True)
            db.add(m2)
            db.flush()
            if r.random() < .5:
                t2 = t1 + timedelta(minutes=r.randint(10, 300))
                db.add(Message(conversation_id=conv.id, direction="entrant", corps=r.choice(["Merci beaucoup !", "D'accord, c'est noté.", "Parfait, à bientôt."]),
                               envoye_at=t2, reponse_a_id=m2.id, distribue_at=t2, lu_at=None if r.random() < .3 else t2 + timedelta(minutes=1), is_test=True))
                t1 = t2
            conv.dernier_message_at = t1
        else:
            conv.dernier_message_at = t0
        n_conv += 1
    for nom, contact, texte in VISITEURS:
        t0 = maintenant - timedelta(hours=r.randint(1, 50))
        est_mail = "@" in contact
        conv = Conversation(type="client", titre=nom, canal="site", jeton_visiteur=secrets.token_urlsafe(24), is_test=True, cree_le=t0,
                            visiteur_email=contact if est_mail else "", visiteur_telephone="" if est_mail else contact, dernier_message_at=t0)
        db.add(conv)
        db.flush()
        db.add(Message(conversation_id=conv.id, direction="entrant", corps=texte, envoye_at=t0, is_test=True))
        n_conv += 1
    # Canaux d'équipe (créés au démarrage, non test) : messages de test signés par le personnel de test
    for conv in db.query(Conversation).filter(Conversation.type == "equipe"):
        for i, texte in enumerate(CANAL_MESSAGES.get(conv.titre, [])):
            auteurs = [u for u in pers if not conv.groupes or u.role in conv.groupes] or pers
            t = maintenant - timedelta(hours=r.randint(2, 70))
            db.add(Message(conversation_id=conv.id, direction="sortant", auteur_id=r.choice(auteurs).id, corps=texte, envoye_at=t,
                           distribue_at=t, is_test=True))
            conv.dernier_message_at = max(conv.dernier_message_at, t)

    # ---------------------------------------------------------------- pointages et planning
    for u in pers:
        for j in range(1, 15):
            jour = auj - timedelta(days=j)
            if jour.weekday() == 6 and r.random() < .7:
                continue
            h = {"receptionniste": r.choice([6, 14, 22]), "gouvernante": 7}.get(u.role, r.choice([7, 7, 8]))
            d = datetime.combine(jour, datetime.min.time()) + timedelta(hours=h, minutes=r.randint(0, 20))
            db.add(Pointage(utilisateur_id=u.id, debut=d, fin=d + timedelta(hours=r.choice([8, 8, 9]), minutes=r.randint(0, 25)), is_test=True))
        if u.role not in ("admin",) and maintenant.hour >= 8 and r.random() < .75:
            db.add(Pointage(utilisateur_id=u.id, debut=maintenant - timedelta(hours=r.randint(1, 6)), fin=None, is_test=True))
        lundi = auj - timedelta(days=auj.weekday() + 7)
        repos = r.randint(0, 6)
        for k in range(21):
            jour = lundi + timedelta(days=k)
            eq = "repos" if k % 7 == repos else "nuit" if u.role == "receptionniste" and u.prenom == "Désiré" else r.choice(["matin", "matin", "apres_midi"])
            db.add(Planning(utilisateur_id=u.id, jour=jour, equipe=eq, is_test=True))

    db.add(Audit(utilisateur_id=auteur.id if auteur else None, action="donnees_test_generees"))
    db.commit()
    return etat(db)


def supprimer(db: Session) -> dict:
    """Supprime UNIQUEMENT les données de test (jamais les données réelles). Retourne les compteurs supprimés et conservés."""
    avant = etat(db)
    ids = lambda m: [i for (i,) in db.query(m.id).filter(m.is_test.is_(True))]  # noqa: E731
    resa_test, fac_test = ids(Reservation), ids(Facture)
    conv_test = ids(Conversation)

    # Messages (y compris ceux postés dans une conversation de test par un compte réel)
    db.execute(update(Message).where(or_(Message.is_test.is_(True), Message.conversation_id.in_(conv_test))).values(reponse_a_id=None))
    db.query(Message).filter(or_(Message.is_test.is_(True), Message.conversation_id.in_(conv_test))).delete(synchronize_session=False)
    db.query(Conversation).filter(Conversation.is_test.is_(True)).delete(synchronize_session=False)
    # Paiements, prestations, factures, réservations
    db.query(Paiement).filter(or_(Paiement.is_test.is_(True), Paiement.reservation_id.in_(resa_test), Paiement.facture_id.in_(fac_test))).delete(synchronize_session=False)
    db.execute(update(ServiceChambre).where(ServiceChambre.facture_id.in_(fac_test)).values(facture_id=None))
    db.query(ServiceChambre).filter(or_(ServiceChambre.is_test.is_(True), ServiceChambre.reservation_id.in_(resa_test))).delete(synchronize_session=False)
    db.query(Facture).filter(or_(Facture.is_test.is_(True), Facture.reservation_id.in_(resa_test))).delete(synchronize_session=False)
    db.query(Reservation).filter(Reservation.is_test.is_(True)).delete(synchronize_session=False)
    # Personnel : pointages et plannings d'abord, puis références dans les données réelles mises à NULL
    users_test = ids(Utilisateur)
    db.query(Pointage).filter(or_(Pointage.is_test.is_(True), Pointage.utilisateur_id.in_(users_test))).delete(synchronize_session=False)
    db.query(Planning).filter(or_(Planning.is_test.is_(True), Planning.utilisateur_id.in_(users_test))).delete(synchronize_session=False)
    from .models import LectureConversation
    db.query(LectureConversation).filter(LectureConversation.utilisateur_id.in_(users_test)).delete(synchronize_session=False)
    for modele, col in ((Reservation, "checkin_par_id"), (Reservation, "checkout_par_id"), (Reservation, "cree_par_id"), (Facture, "emis_par_id"),
                        (Paiement, "encaisse_par_id"), (ServiceChambre, "assigne_id"), (Message, "auteur_id"), (Audit, "utilisateur_id")):
        db.execute(update(modele).where(getattr(modele, col).in_(users_test)).values({col: None}))
    db.query(Utilisateur).filter(Utilisateur.is_test.is_(True)).delete(synchronize_session=False)
    # Clients et chambres de test : conservés seulement s'ils servent à des données réelles
    utilises_cl = {i for (i,) in db.query(Reservation.client_id).distinct()} | {i for (i,) in db.query(Facture.client_id).distinct()} | \
        {i for (i,) in db.query(Conversation.client_id).filter(Conversation.client_id.isnot(None)).distinct()}
    db.query(Client).filter(Client.is_test.is_(True), ~Client.id.in_(utilises_cl or [0])).delete(synchronize_session=False)
    utilises_ch = {i for (i,) in db.query(Reservation.chambre_id).distinct()} | {i for (i,) in db.query(ServiceChambre.chambre_id).distinct()}
    db.query(Chambre).filter(Chambre.is_test.is_(True), ~Chambre.id.in_(utilises_ch or [0])).delete(synchronize_session=False)
    db.add(Audit(action="donnees_test_supprimees"))
    db.commit()
    apres = etat(db)
    return {"supprimees": {k: avant[k] - apres[k] for k in avant}, "conservees": {k: v for k, v in apres.items() if v}}
