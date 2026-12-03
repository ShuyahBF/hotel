"""Générateur de DONNÉES DE TEST (réservé au super-administrateur) — version MongoDB.

Tout ce qui est créé ici porte `is_test = True` : la suppression retire uniquement ces documents (jamais les
données réelles saisies par l'hôtel). Les dates sont calculées par rapport à AUJOURD'HUI pour que le site
soit toujours « vivant » (arrivées du jour, séjours en cours, réservations à venir).

La base est distante : tout est préparé EN MÉMOIRE puis inséré par lots (une requête par collection).
"""
import random
import re
import secrets
import unicodedata
from datetime import date, datetime, timedelta

from . import photos_demo, db, reglages, security, tarifs

# Libellés des prestations (même texte que dans les factures)
_TYPES_SERVICE = {"menage": "Ménage", "repassage": "Repassage", "minibar": "Inventaire mini-bar", "blanchisserie": "Blanchisserie",
                  "room_service": "Room service", "petit_dejeuner": "Petit-déjeuner en chambre", "maintenance": "Maintenance",
                  "autre": "Autre prestation"}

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


# Collections qui portent le marqueur is_test : nom affiché → collection MongoDB
COLLECTIONS_TEST = (("chambres", "chambres"), ("clients", "clients"), ("reservations", "reservations"), ("factures", "factures"),
                    ("paiements", "paiements"), ("services", "services"), ("conversations", "conversations"),
                    ("messages", "messages"), ("personnel", "utilisateurs"), ("pointages", "pointages"), ("plannings", "plannings"), ("entreprises", "entreprises"))


def etat() -> dict:
    """Nombre de documents de test par collection (pour l'écran du super-administrateur)."""
    return {nom: db.compter(col, {"is_test": True}) for nom, col in COLLECTIONS_TEST}


def _montant(type_service: str, lignes: list[dict]) -> int:
    """Montant à facturer d'une prestation : mini-bar = (avant − après) × prix ; autres = quantité × prix unitaire."""
    if type_service == "minibar":
        return sum(max(0, int(l.get("qte_avant", 0)) - int(l.get("qte_apres", 0))) * int(l.get("prix", 0)) for l in lignes)
    return sum(int(l.get("quantite", 1)) * int(l.get("pu", 0)) for l in lignes)


def _ligne_service(s: dict, chambre: dict) -> dict:
    """Ligne de facture d'une prestation terminée (mini-bar : détail des articles consommés)."""
    lib = f"{_TYPES_SERVICE.get(s['type'], s['type'])} — chambre {chambre['numero']} ({s['date_prevue']:%d/%m/%Y})"
    if s["type"] == "minibar":
        conso = [f"{max(0, l['qte_avant'] - l['qte_apres'])} × {l['article']}" for l in s["lignes"] if l["qte_avant"] > l["qte_apres"]]
        lib += " : " + ", ".join(conso)
    return {"libelle": lib, "quantite": 1, "pu": s["montant"], "service_id": s.get("id")}


TAXES_EXEMPLE = [{"code": "tva", "nom": "TVA", "type": "pourcentage", "valeur": 18, "actif": True},
                 {"code": "tdt", "nom": "Taxe de développement touristique", "type": "par_nuit_personne", "valeur": 500, "actif": True}]


def _lignes_hebergement(res: dict, ch: dict, taxe: int) -> list[dict]:
    """Lignes d'hébergement d'une facture de séjour (les taxes sont comprises dans les prix)."""
    k = tarifs.nb_periodes(res["type_sejour"], res["date_arrivee"], res["date_depart"])
    unite = {"nuit": "nuit(s)", "semaine": "semaine(s)", "mois": "mois"}[res["type_sejour"]]
    detail = (f"Hébergement {ch['nom']} (n° {ch['numero']}) — {k} {unite}, du {res['date_arrivee']:%d/%m/%Y} "
              f"au {res['date_depart']:%d/%m/%Y}")
    if res["montant_total"] % k == 0:
        lignes = [{"libelle": detail, "quantite": k, "pu": res["montant_total"] // k}]
    else:
        lignes = [{"libelle": detail, "quantite": 1, "pu": res["montant_total"]}]
    return lignes


def _suite_numero(collection: str, champ: str, prefixe: str, largeur: int):
    """Fabrique un générateur de numéros séquentiels (prefixe-AAAA-NNNN) calculé UNE fois à partir du dernier numéro en base."""
    base = f"{prefixe}-{date.today().year}-"
    dernier = db.maximum(collection, champ, {champ: {"$regex": f"^{base}"}})
    compteur = [int(dernier.rsplit("-", 1)[1]) + 1 if dernier else 1]

    def suivant() -> str:
        n = compteur[0]
        compteur[0] += 1
        return f"{base}{n:0{largeur}d}"
    return suivant


def generer(mot_de_passe: str, auteur: dict | None = None) -> dict:
    """Génère un hôtel de démonstration complet. Retourne les compteurs. Refuse si des données de test existent déjà."""
    e0 = etat()
    if e0["chambres"] or e0["clients"]:
        raise ValueError("Des données de test existent déjà : supprimez-les avant d'en générer de nouvelles.")
    r = random.Random()
    auj, maintenant = date.today(), datetime.utcnow()
    debut_jour = lambda d: datetime.combine(d, datetime.min.time())  # noqa: E731 — date → minuit

    # ---------------------------------------------------------------- personnel (mot de passe haché UNE seule fois)
    mdp = security.hacher(mot_de_passe)
    docs = []
    for role, prenom, nom, poste in PERSONNEL:
        docs.append({"email": f"{_sans_accent(prenom)}.{_sans_accent(nom)}@hotel-demo.test", "nom": nom, "prenom": prenom, "role": role,
                     "poste": poste, "telephone": _tel(r), "date_embauche": (auj - timedelta(days=r.randint(90, 1800))).isoformat(),
                     "mot_de_passe": mdp, "actif": True, "cree_le": maintenant, "is_test": True})
    pers = db.inserer_plusieurs("utilisateurs", docs)
    par_role = lambda *roles: [u for u in pers if u["role"] in roles]  # noqa: E731
    receptions, caissiers = par_role("receptionniste", "vendeur"), par_role("caissier", "receptionniste")

    # ---------------------------------------------------------------- chambres
    docs = []
    for i, (num, nom, typ, cat, meuble, etage, cap, lits, pieces, m2, nuit, comm) in enumerate(CHAMBRES):
        sem = round(nuit * (5.2 if typ == "appartement" else 6.0) / 500) * 500
        mois = round(nuit * (16 if typ == "appartement" else 21) / 1000) * 1000
        desc = (f"{nom} de {m2} m² au {'rez-de-chaussée' if etage == 0 else f'{etage}e étage'}, {lits} lit(s), "
                f"{'meublé(e) et équipé(e)' if meuble else 'non meublé(e) : idéal pour installer votre propre mobilier'}. "
                f"Séjour à la nuit, à la semaine ou au mois.")
        docs.append({"numero": num, "nom": nom, "type": typ, "categorie": cat, "meuble": meuble, "etage": etage, "capacite": cap,
                     "nb_lits": lits, "nb_pieces": pieces, "superficie": m2, "tarif_nuit": nuit, "tarif_semaine": sem,
                     "tarif_mois": mois, "statut": "libre", "description": desc, "commodites": ["ventilation"] + comm,
                     "photos": [], "style": i, "actif": True, "is_test": True})
    chs = db.inserer_plusieurs("chambres", docs)
    statut_ch = {c["id"]: "libre" for c in chs}  # états des chambres, écrits en base à la fin (en lots)
    hors_service = chs[-3]                       # une chambre hors service (aucune réservation générée)
    statut_ch[hors_service["id"]] = "hors_service"

    # ---------------------------------------------------------------- clients
    dernier_code = db.maximum("clients", "code")
    n_code = [int(dernier_code[1:]) + 1 if dernier_code else 1]
    docs = []

    def nouveau_client(nom, prenom, sexe, nat, pays):
        """Prépare une fiche client fictive (insérée plus bas avec les autres)."""
        code = f"C{n_code[0]:04d}"
        n_code[0] += 1
        docs.append({
            "code": code, "nom": nom, "prenom": prenom, "sexe": sexe,
            "date_naissance": (auj - timedelta(days=r.randint(20 * 365, 62 * 365))).isoformat(), "lieu_naissance": r.choice(VILLES),
            "nationalite": nat, "profession": r.choice(METIERS),
            "type_piece": r.choice(PIECES[:2] if nat != "Burkinabè" else PIECES),
            "numero_piece": ("B" if r.random() < .6 else "P") + str(r.randint(10_000_000, 99_999_999)),
            "adresse": f"Secteur {r.randint(1, 30)}, {r.choice(VILLES)}", "ville": r.choice(VILLES) if nat == "Burkinabè" else "",
            "pays": pays, "telephone": _tel(r), "email": f"{_sans_accent(prenom)}.{_sans_accent(nom)}@gmail.com",
            "immatriculation": f"11 {chr(65 + r.randint(0, 25))}{chr(65 + r.randint(0, 25))} {r.randint(1000, 9999)}" if r.random() < .35 else "",
            "motif_sejour": r.choice(MOTIFS), "entreprise": r.choice(["", "", "SONABEL", "Orange Burkina", "Coris Bank", "ONG Solidarité", "Faso Transport"]),
            "notes": "", "cree_le": maintenant - timedelta(days=r.randint(0, 180)), "is_test": True})

    # Premier client : exemple d'identification local imposé par les règles du propriétaire (BADINI Awa, awa.badini@gmail.com)
    nouveau_client("BADINI", "Awa", "F", "Burkinabè", "Burkina Faso")
    for _ in range(1, 70):
        sexe = r.choice("FM")
        nouveau_client(r.choice(NOMS), r.choice(PRENOMS_F if sexe == "F" else PRENOMS_M), sexe, "Burkinabè", "Burkina Faso")
    for nom_e in ETRANGERS:
        nouveau_client(nom_e[2], nom_e[3], nom_e[4], nom_e[0], nom_e[1])
    # Évite les e-mails en doublon des tirages aléatoires
    vus: set[str] = set()
    for c in docs:
        base, k = c["email"], 1
        while c["email"] in vus:
            c["email"] = base.replace("@", f"{k}@")
            k += 1
        vus.add(c["email"])
    clients = db.inserer_plusieurs("clients", docs)

    # ---------------------------------------------------------------- réservations (par chambre, séjours successifs)
    resas: list[dict] = []
    debut = auj - timedelta(days=150)
    limite = auj + timedelta(days=60)
    for ch in chs:
        if ch is hors_service:
            continue
        appart = ch["type"] == "appartement"
        curseur = debut + timedelta(days=r.randint(0, 20))
        prec_en_sejour = False
        while curseur < limite:
            type_s = r.choices(["nuit", "semaine", "mois"], [25, 35, 40] if appart else [82, 14, 4])[0]
            nombre = r.randint(1, 5) if type_s == "nuit" else r.randint(1, 3)
            depart = tarifs.depart_pour(type_s, curseur, nombre)
            cl = r.choice(clients)
            adultes = r.randint(1, max(1, min(ch["capacite"], 3)))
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
            cree = debut_jour(curseur) - timedelta(days=lead) + timedelta(hours=r.randint(8, 18))
            if cree > maintenant:
                cree = maintenant - timedelta(hours=r.randint(1, 20))
            if statut == "en_attente" and source == "site":
                cree = maintenant - timedelta(hours=r.randint(1, 10))  # option encore valable (délai de 24 h)
            total = tarifs.prix_sejour(ch, type_s, curseur, depart)
            res = {"_ch": ch, "chambre_id": ch["id"], "client_id": cl["id"], "type_sejour": type_s, "date_arrivee": curseur,
                   "date_depart": depart, "nb_adultes": adultes, "nb_enfants": r.choice([0, 0, 0, 1]) if ch["capacite"] > adultes else 0,
                   "statut": statut, "source": source, "montant_total": total, "acompte_demande": -(-total * 30 // 100 // 100) * 100,
                   "demandes": r.choice(["", "", "Arrivée tardive", "Lit bébé", "Étage élevé", "Facture au nom de l'entreprise", ""]),
                   "checkin_at": None, "checkout_at": None, "checkin_par_id": None, "checkout_par_id": None,
                   "cree_par_id": r.choice(receptions)["id"] if source != "site" else None, "cree_le": cree, "is_test": True}
            if statut in ("depart", "arrivee"):
                res["checkin_at"] = debut_jour(curseur) + timedelta(hours=r.randint(13, 20))
                res["checkin_par_id"] = r.choice(receptions)["id"]
            if statut == "depart":
                res["checkout_at"] = debut_jour(depart) + timedelta(hours=r.randint(8, 12))
                res["checkout_par_id"] = r.choice(receptions)["id"]
            resas.append(res)
            prec_en_sejour = statut == "arrivee" and depart == auj
            curseur = depart + timedelta(days=r.choice([0, 0, 1, 2, 3, 5, 8]))
    for res in resas:
        if res["statut"] == "arrivee":
            statut_ch[res["chambre_id"]] = "occupee"
    # Deux chambres libres sans séjour dans les 4 prochains jours passent en maintenance
    libres = [c for c in chs if statut_ch[c["id"]] == "libre" and not any(
        y["chambre_id"] == c["id"] and y["statut"] in tarifs.STATUTS_BLOQUANTS and y["date_arrivee"] < auj + timedelta(days=4)
        and y["date_depart"] > auj for y in resas)]
    for c in libres[:2]:
        statut_ch[c["id"]] = "maintenance"
    # Arrivées du jour : transforme quelques réservations « confirmées » de la fenêtre en arrivées attendues aujourd'hui
    futures = [x for x in resas if x["statut"] == "confirmee" and statut_ch[x["chambre_id"]] == "libre" and x["date_arrivee"] > auj]
    deja = {x["chambre_id"] for x in resas if x["date_arrivee"] == auj}
    pris = 0
    for x in sorted(futures, key=lambda x: x["date_arrivee"]):
        if pris >= 3 or x["chambre_id"] in deja:
            continue
        # La séquence de la chambre doit rester cohérente : on ne décale que si aucune autre réservation ne gêne
        avant = [y for y in resas if y["chambre_id"] == x["chambre_id"] and y is not x and y["statut"] in tarifs.STATUTS_BLOQUANTS
                 and y["date_arrivee"] < x["date_depart"] and y["date_depart"] > auj]
        if not avant:
            nuits = (x["date_depart"] - x["date_arrivee"]).days
            x["date_arrivee"], x["date_depart"] = auj, auj + timedelta(days=nuits)
            x["montant_total"] = tarifs.prix_sejour(x["_ch"], x["type_sejour"], x["date_arrivee"], x["date_depart"])
            x["cree_le"] = min(x["cree_le"], maintenant - timedelta(days=2))
            deja.add(x["chambre_id"])
            pris += 1
    # Codes de réservation séquentiels par ordre de création, puis insertion en un seul lot
    resas.sort(key=lambda x: x["cree_le"])
    code_resa = _suite_numero("reservations", "code", "R", 5)
    for res in resas:
        res["code"] = code_resa()
    inserees = db.inserer_plusieurs("reservations", [
        {**{k: v for k, v in res.items() if k != "_ch"}, "date_arrivee": res["date_arrivee"].isoformat(), "date_depart": res["date_depart"].isoformat()}
        for res in resas])
    for res, d in zip(resas, inserees):
        res["id"] = d["id"]

    # ---------------------------------------------------------------- prestations, factures, paiements (préparés en mémoire)
    agents = par_role("agent_etage")
    agent = lambda: r.choice(agents)  # noqa: E731
    articles = db.liste("articles_minibar", {"actif": True}, [("_id", db.ASC)])
    taxe = int(reglages.lire("taxe_sejour") or 0)
    numero_fac, numero_pro = _suite_numero("factures", "numero", "FAC", 4), _suite_numero("factures", "numero", "PRO", 4)

    def minibar_lignes() -> list[dict]:
        """Dotation standard du mini-bar : quantité avant = quantité après = dotation."""
        return [{"article_id": a["id"], "article": a["nom"], "qte_avant": a["dotation"], "qte_apres": a["dotation"], "prix": a["prix"]} for a in articles]

    def svc(ch, type_s, jour, res, assigne, notes="", lignes=None) -> dict:
        """Prépare une fiche de service (jour = objet date, converti à l'insertion)."""
        if lignes is None:
            lignes = minibar_lignes() if type_s == "minibar" else []
        return {"chambre_id": ch["id"], "reservation_id": res["id"] if res else None, "type": type_s, "statut": "a_faire",
                "assigne_id": assigne["id"] if assigne else None, "lignes": lignes, "montant": _montant(type_s, lignes), "notes": notes,
                "date_prevue": jour, "debut_at": None, "fin_at": None, "facture_id": None, "cree_le": maintenant, "is_test": True, "_ch": ch}

    def paiement(montant, mode, quand, res, en_ligne=False) -> dict:
        """Prépare un paiement (rattaché plus tard à sa facture si elle existe)."""
        return {"reservation_id": res["id"], "facture_id": None, "montant": montant, "mode": mode, "reference": f"T{r.randint(100000, 999999)}",
                "statut": "reussi", "source": "en_ligne" if en_ligne else "caisse",
                "encaisse_par_id": None if en_ligne else r.choice(caissiers)["id"], "cree_le": quand, "is_test": True}

    lots = []  # un lot par réservation : prestations, facture éventuelle, paiements
    for res in resas:
        ch = res["_ch"]
        lot = {"res": res, "services": [], "facture": None, "paiements": []}
        reel = res["statut"] in ("depart", "arrivee")
        services = lot["services"]
        # Prestations réalisées pendant le séjour
        if reel:
            jour_s = min(res["date_arrivee"] + timedelta(days=1), auj)
            if "minibar" in ch["commodites"] and r.random() < .65:
                lignes = minibar_lignes()
                for l in lignes:
                    l["qte_apres"] = max(0, l["qte_avant"] - r.choice([0, 0, 1, 1, 2]))
                services.append(svc(ch, "minibar", jour_s, res, agent(), "Inventaire mini-bar", lignes))
            if r.random() < .3:
                services.append(svc(ch, "repassage", jour_s, res, agent(), "", [{"libelle": "Chemise / pantalon repassé", "quantite": r.randint(2, 8), "pu": 500}]))
            if r.random() < .12:
                services.append(svc(ch, "blanchisserie", jour_s, res, agent(), "", [{"libelle": "Lessive complète", "quantite": 1, "pu": 3500}]))
            if r.random() < .18:
                services.append(svc(ch, "room_service", jour_s, res, agent(), "Repas en chambre", [{"libelle": "Plat du jour et boisson", "quantite": r.randint(1, 3), "pu": 4500}]))
            if res["statut"] == "depart" or r.random() < .5:
                services.append(svc(ch, "menage", jour_s, res, agent(), "Ménage quotidien"))
            for s in services:
                if res["statut"] == "depart" or s["date_prevue"] < auj:
                    s["statut"] = "termine"
                    s["debut_at"] = debut_jour(s["date_prevue"]) + timedelta(hours=9)
                    s["fin_at"] = s["debut_at"] + timedelta(minutes=r.randint(20, 55))
                s["cree_le"] = debut_jour(s["date_prevue"])
            if res["statut"] == "depart":
                fin = res["date_depart"]
                m = svc(ch, "menage", fin, res, agent(), "Remise en état après départ")
                m["cree_le"] = debut_jour(fin) + timedelta(hours=12)
                if fin < auj or r.random() < .5:
                    m["statut"], m["debut_at"] = "termine", debut_jour(fin) + timedelta(hours=13)
                    m["fin_at"] = m["debut_at"] + timedelta(minutes=r.randint(25, 50))
                services.append(m)
        # Facture et paiements
        if res["statut"] == "depart":
            base = _lignes_hebergement(res, ch, taxe)
            facturables = [s for s in services if s["statut"] == "termine" and s["montant"] > 0]
            total = tarifs.total_facture(base + [_ligne_service(s, ch) for s in facturables], 0, 18)["total_ttc"]
            mode = r.choices(["especes", "orange_money", "moov_money", "carte", "virement", "wave"], [30, 28, 14, 14, 8, 6])[0]
            sort = r.random()
            pays = []
            if res["source"] == "site" or (r.random() < .4):
                acompte = min(total, res["acompte_demande"])
                pays.append(paiement(acompte, r.choice(["orange_money", "moov_money", "wave", "carte"]),
                                     res["cree_le"] + timedelta(minutes=r.randint(5, 600)), res, res["source"] == "site"))
                total_paye = acompte
            else:
                total_paye = 0
            reste = total - total_paye
            if sort < .88:
                if reste:
                    pays.append(paiement(reste, mode, res["checkout_at"], res))
            elif sort < .95:
                partie = round(reste * .6 / 500) * 500
                if partie:
                    pays.append(paiement(partie, mode, res["checkout_at"], res))
            paye = sum(p["montant"] for p in pays)
            lot["paiements"] = pays
            lot["facture"] = {"numero": numero_fac(), "type": "facture", "base": base, "services": facturables, "date": res["date_depart"],
                              "emis_par_id": r.choice(caissiers)["id"], "cree_le": res["checkout_at"],
                              "statut": "payee" if total > 0 and paye >= total else "partielle" if paye > 0 else "emise"}
        elif res["statut"] == "arrivee":
            total = res["montant_total"]
            if r.random() < .55:
                lot["paiements"].append(paiement(total if r.random() < .4 else min(total, res["acompte_demande"]),
                                                 r.choice(["especes", "orange_money", "carte", "wave"]), res["checkin_at"], res))
        elif res["statut"] == "confirmee":
            if res["source"] == "site" or r.random() < .55:
                lot["paiements"].append(paiement(res["acompte_demande"], r.choice(["orange_money", "moov_money", "wave", "carte"]),
                                                 res["cree_le"] + timedelta(minutes=r.randint(5, 400)), res, res["source"] == "site"))
            if r.random() < .25:
                lot["facture"] = {"numero": numero_pro(), "type": "proforma", "base": _lignes_hebergement(res, ch, taxe), "services": [],
                                  "date": min(auj, res["cree_le"].date()), "emis_par_id": r.choice(receptions)["id"], "cree_le": res["cree_le"],
                                  "statut": "proforma"}
        lots.append(lot)
    # Chambres en maintenance : fiche de maintenance ; chambres dont le départ a lieu aujourd'hui : nettoyage
    tous_services = [s for lot in lots for s in lot["services"]]
    for ch in chs:
        if statut_ch[ch["id"]] == "maintenance":
            tous_services.append(svc(ch, "maintenance", auj, None, par_role("maintenance")[0], "Climatiseur à vérifier / fuite robinet", []))
    for res in resas:
        if res["statut"] == "depart" and res["date_depart"] == auj and statut_ch[res["chambre_id"]] == "libre":
            statut_ch[res["chambre_id"]] = "nettoyage"

    # Insertion : 1) prestations (ids connus pour les lignes de facture), 2) factures, 3) lien prestation → facture, 4) paiements
    ins = db.inserer_plusieurs("services", [
        {**{k: v for k, v in s.items() if k != "_ch"}, "date_prevue": s["date_prevue"].isoformat()} for s in tous_services])
    for s, d in zip(tous_services, ins):
        s["id"] = d["id"]
    docs_fac, lots_fac = [], []
    for lot in lots:
        f = lot["facture"]
        if not f:
            continue
        res = lot["res"]
        lignes = f["base"] + [_ligne_service(s, res["_ch"]) for s in f["services"]]
        docs_fac.append({"numero": f["numero"], "type": f["type"], "statut": f["statut"], "reservation_id": res["id"],
                         "client_id": res["client_id"], "date_emission": f["date"].isoformat(), "lignes": lignes, "remise": 0, "tva_taux": 18,
                         # Taxes d'exemple (données de test) : TVA 18 % et taxe de développement touristique de 500 FCFA par nuit et par personne
                         "taxes": TAXES_EXEMPLE, "nuits": (res["date_depart"] - res["date_arrivee"]).days, "personnes": res["nb_adultes"],
                         "total_ttc": tarifs.total_facture(lignes, 0, 18)["total_ttc"], "notes": "", "emis_par_id": f["emis_par_id"],
                         "cree_le": f["cree_le"], "is_test": True})
        lots_fac.append(lot)
    factures = db.inserer_plusieurs("factures", docs_fac)
    # Lien prestation → facture : une requête par facture qui contient des prestations
    for lot, d in zip(lots_fac, factures):
        lot["facture_id"] = d["id"]
        ids_serv = [s["id"] for s in lot["facture"]["services"]]
        if ids_serv:
            db.maj_plusieurs("services", {"_id": {"$in": ids_serv}}, {"facture_id": d["id"]})
    docs_pay = []
    for lot in lots:
        for p in lot["paiements"]:
            if lot["facture"] and lot["facture"]["type"] == "facture":
                p["facture_id"] = lot["facture_id"]  # paiements d'une facture émise : rattachés à elle
            docs_pay.append(p)
    db.inserer_plusieurs("paiements", docs_pay)
    # États finaux des chambres (une requête par état)
    for etat_ch in ("occupee", "nettoyage", "maintenance", "hors_service"):
        ids = [i for i, s in statut_ch.items() if s == etat_ch]
        if ids:
            db.maj_plusieurs("chambres", {"_id": {"$in": ids}}, {"statut": etat_ch})

    # ---------------------------------------------------------------- messagerie
    def message(direction, corps, envoye, auteur_id=None, distribue=None, lu=None, reponse_a_id=None) -> dict:
        """Prépare un message (conversation_id ajouté après l'insertion des conversations)."""
        return {"direction": direction, "auteur_id": auteur_id, "corps": corps, "media_url": "", "media_type": "", "media_nom": "",
                "reponse_a_id": reponse_a_id, "modele": "", "transfere": False, "envoye_at": envoye, "distribue_at": distribue,
                "lu_at": lu, "echec_at": None, "is_test": True}

    avec_resa = [x for x in resas if x["statut"] in ("arrivee", "confirmee", "depart")]
    choisis = r.sample(avec_resa, min(24, len(avec_resa)))
    deja_client: set[int] = set()
    plans = []  # une conversation + ses messages (phase 1) + une éventuelle réponse (phase 2, qui cite le 2e message)
    for res in choisis:
        if res["client_id"] in deja_client:
            continue
        deja_client.add(res["client_id"])
        q, rep = r.choice(CONVERSATIONS)
        t0 = maintenant - timedelta(days=r.randint(0, 9), hours=r.randint(0, 20))
        canal = r.choice(["whatsapp", "reception", "site", "reception"])
        conv = {"type": "client", "client_id": res["client_id"], "titre": "", "visiteur_telephone": "", "visiteur_email": "", "canal": canal,
                "groupes": r.choice([[], [], ["VIP"], ["Séjour longue durée"], ["Entreprise"], ["À rappeler"]]), "bloque": False,
                "alerte_gerant": True, "dernier_message_at": t0, "cree_le": t0, "is_test": True}
        m1 = message("entrant", q, t0)
        msgs, reply = [m1], None
        if not (r.random() < .4):  # message déjà lu et répondu
            m1["distribue_at"] = m1["lu_at"] = t0 + timedelta(minutes=2)
            t1 = t0 + timedelta(minutes=r.randint(3, 40))
            msgs.append(message("sortant", rep, t1, r.choice(receptions)["id"], t1 + timedelta(seconds=20),
                                t1 + timedelta(minutes=5) if r.random() < .7 else None))
            if r.random() < .5:
                t2 = t1 + timedelta(minutes=r.randint(10, 300))
                reply = message("entrant", r.choice(["Merci beaucoup !", "D'accord, c'est noté.", "Parfait, à bientôt."]), t2,
                                distribue=t2, lu=None if r.random() < .3 else t2 + timedelta(minutes=1))
                t1 = t2
            conv["dernier_message_at"] = t1
        plans.append({"conv": conv, "msgs": msgs, "reply": reply})
    for nom, contact, texte in VISITEURS:
        t0 = maintenant - timedelta(hours=r.randint(1, 50))
        est_mail = "@" in contact
        conv = {"type": "client", "client_id": None, "titre": nom, "visiteur_telephone": "" if est_mail else contact,
                "visiteur_email": contact if est_mail else "", "jeton_visiteur": secrets.token_urlsafe(24), "canal": "site", "groupes": [],
                "bloque": False, "alerte_gerant": True, "dernier_message_at": t0, "cree_le": t0, "is_test": True}
        plans.append({"conv": conv, "msgs": [message("entrant", texte, t0)], "reply": None})
    convs = db.inserer_plusieurs("conversations", [p["conv"] for p in plans])
    phase1 = []
    for p, c in zip(plans, convs):
        for m in p["msgs"]:
            m["conversation_id"] = c["id"]
            phase1.append(m)
    # Canaux d'équipe (créés au démarrage, non test) : messages de test signés par le personnel de test
    for conv in db.liste("conversations", {"type": "equipe"}):
        dernier = conv.get("dernier_message_at") or maintenant
        for texte in CANAL_MESSAGES.get(conv.get("titre"), []):
            auteurs = [u for u in pers if not conv.get("groupes") or u["role"] in conv["groupes"]] or pers
            t = maintenant - timedelta(hours=r.randint(2, 70))
            m = message("sortant", texte, t, r.choice(auteurs)["id"], t)
            m["conversation_id"] = conv["id"]
            phase1.append(m)
            dernier = max(dernier, t)
        db.maj("conversations", conv["id"], {"dernier_message_at": dernier})
    inseres = db.inserer_plusieurs("messages", phase1)
    ids_msg = {id(m): d["id"] for m, d in zip(phase1, inseres)}
    # Phase 2 : les réponses citent le message de l'hôtel (2e message de la conversation)
    reponses = []
    for p, c in zip(plans, convs):
        if p["reply"]:
            p["reply"]["conversation_id"] = c["id"]
            p["reply"]["reponse_a_id"] = ids_msg[id(p["msgs"][1])]
            reponses.append(p["reply"])
    db.inserer_plusieurs("messages", reponses)

    # ---------------------------------------------------------------- pointages et planning
    pointages, plannings = [], []
    for u in pers:
        for j in range(1, 15):
            jour = auj - timedelta(days=j)
            if jour.weekday() == 6 and r.random() < .7:
                continue
            h = {"receptionniste": r.choice([6, 14, 22]), "gouvernante": 7}.get(u["role"], r.choice([7, 7, 8]))
            d = debut_jour(jour) + timedelta(hours=h, minutes=r.randint(0, 20))
            pointages.append({"utilisateur_id": u["id"], "debut": d, "fin": d + timedelta(hours=r.choice([8, 8, 9]), minutes=r.randint(0, 25)), "is_test": True})
        if u["role"] not in ("admin",) and maintenant.hour >= 8 and r.random() < .75:
            pointages.append({"utilisateur_id": u["id"], "debut": maintenant - timedelta(hours=r.randint(1, 6)), "fin": None, "is_test": True})
        lundi = auj - timedelta(days=auj.weekday() + 7)
        repos = r.randint(0, 6)
        for k in range(21):
            jour = lundi + timedelta(days=k)
            eq = "repos" if k % 7 == repos else "nuit" if u["role"] == "receptionniste" and u["prenom"] == "Désiré" else r.choice(["matin", "matin", "apres_midi"])
            plannings.append({"utilisateur_id": u["id"], "jour": jour.isoformat(), "equipe": eq, "is_test": True})
    db.inserer_plusieurs("pointages", pointages)
    db.inserer_plusieurs("plannings", plannings)

    db.inserer("audit", {"utilisateur_id": auteur["id"] if auteur else None, "action": "donnees_test_generees", "detail": "", "cree_le": maintenant})
    # Photos libres de droits sur les chambres et appartements (voir photos_demo.py)
    photos_demo.attacher_photos()
    attacher_entreprises()
    return etat()


# Entreprises fictives de démonstration : (nom, IFU, adresse, contact, plafond, délai de paiement en jours, remise %)
ENTREPRISES_TEST = (
    ("Faso Énergie SA", "00123456A", "Avenue Kwame N'Krumah, Ouagadougou", "TRAORÉ Mariam", 3_000_000, 30, 10),
    ("Sahel Télécom", "00234567B", "Zone du Bois, Ouagadougou", "OUÉDRAOGO Issa", 2_000_000, 45, 5),
    ("Banque Horizon", "00345678C", "Boulevard de la Révolution, Ouagadougou", "KABORÉ Fatimata", 5_000_000, 30, 12),
    ("ONG Solidarité Sahel", "00456789D", "Secteur 15, Ouagadougou", "SAWADOGO Paul", 800_000, 60, 0),
)


def attacher_entreprises() -> int:
    """Crée 4 entreprises fictives et leur rattache des séjours de test terminés (une seule fois : sans effet si elles existent).
    Une partie des factures est laissée impayée ou partiellement payée pour montrer la balance âgée et le lettrage."""
    from .routes.factures import recalculer_statut  # import tardif : évite une dépendance circulaire au démarrage
    # Sans séjours de test (base réelle), rien n'est créé : jamais d'entreprise fictive dans des données réelles
    if db.existe("entreprises", {"is_test": True}) or not db.existe("reservations", {"is_test": True, "statut": "depart"}):
        return 0
    r = random.Random(77)
    ents = []
    for i, (nom, ifu, adresse, contact, plafond, delai, remise) in enumerate(ENTREPRISES_TEST, 1):
        code = f"E{i:04d}" if not db.existe("entreprises", {"code": f"E{i:04d}"}) else f"E{db.compter('entreprises') + i:04d}"
        ents.append(db.inserer("entreprises", {
            "code": code, "nom": nom, "ifu": ifu, "rccm": f"BF-OUA-2020-B-{r.randint(1000, 9999)}", "adresse": adresse,
            "telephone": _tel(r), "email": f"compta@{_sans_accent(nom)}.test", "contact_nom": contact, "contact_telephone": _tel(r),
            "plafond": plafond, "delai_jours": delai, "remise_pct": remise, "notes": "Entreprise fictive (données de test).",
            "actif": True, "cree_le": db.maintenant(), "is_test": True}))
    sejours = db.liste("reservations", {"is_test": True, "statut": "depart", "entreprise_id": None}, [("date_arrivee", db.DESC)], 40)
    r.shuffle(sejours)
    for k, sj in enumerate(sejours[:12]):
        e = ents[k % len(ents)]
        db.maj("reservations", sj["id"], {"entreprise_id": e["id"]})
        for f in db.liste("factures", {"reservation_id": sj["id"], "type": "facture"}):
            db.maj("factures", f["id"], {"entreprise_id": e["id"]})
            f["entreprise_id"] = e["id"]
            # Facturation différée : les règlements du client sont retirés ; 1 facture sur 4 est réglée en partie, 1 sur 4 entièrement
            db.supprimer("paiements", {"facture_id": f["id"], "is_test": True})
            if k % 4 == 0:
                db.maj("factures", f["id"], {"statut": "emise"})
                continue
            recalculer_statut(f)
            if k % 4 in (1, 2):
                tot = sum(l["quantite"] * l["pu"] for l in f.get("lignes") or []) - f.get("remise", 0)
                part = tot if k % 4 == 1 else tot // 3
                if part > 0:
                    db.inserer("paiements", {"facture_id": f["id"], "reservation_id": sj["id"], "entreprise_id": e["id"], "montant": part, "mode": "virement",
                                            "reference": f"VIR-{r.randint(10000, 99999)}", "statut": "reussi", "source": "caisse", "encaisse_par_id": None,
                                            "cree_le": db.maintenant() - timedelta(days=r.randint(1, 20)), "is_test": True})
                    recalculer_statut(f)
            else:
                db.maj("factures", f["id"], {"statut": "emise"})
    return len(ents)


def supprimer() -> dict:
    """Supprime UNIQUEMENT les données de test (jamais les données réelles). Retourne les compteurs supprimés et conservés."""
    avant = etat()
    ids = lambda col: [d["id"] for d in db.liste(col, {"is_test": True})]  # noqa: E731
    resa_test, fac_test, conv_test = ids("reservations"), ids("factures"), ids("conversations")

    # Messages (y compris ceux postés dans une conversation de test par un compte réel) ; les réponses réelles qui les citaient sont détachées
    cond_msg = {"$or": [{"is_test": True}, {"conversation_id": {"$in": conv_test}}]}
    msg_ids = [d["id"] for d in db.liste("messages", cond_msg)]
    db.maj_plusieurs("messages", {"reponse_a_id": {"$in": msg_ids}}, {"reponse_a_id": None})
    db.supprimer("messages", cond_msg)
    db.supprimer("conversations", {"is_test": True})
    # Paiements, prestations, factures, réservations
    db.supprimer("paiements", {"$or": [{"is_test": True}, {"reservation_id": {"$in": resa_test}}, {"facture_id": {"$in": fac_test}}]})
    db.maj_plusieurs("services", {"facture_id": {"$in": fac_test}}, {"facture_id": None})
    db.supprimer("services", {"$or": [{"is_test": True}, {"reservation_id": {"$in": resa_test}}]})
    db.supprimer("factures", {"$or": [{"is_test": True}, {"reservation_id": {"$in": resa_test}}]})
    db.col("pieces_identite").delete_many({"$or": [{"is_test": True}, {"reservation_id": {"$in": resa_test}}]})  # scans de pièces d'identité des séjours de test
    db.supprimer("reservations", {"is_test": True})
    # Personnel : pointages et plannings d'abord, puis références dans les données réelles remises à vide
    users_test = ids("utilisateurs")
    db.supprimer("pointages", {"$or": [{"is_test": True}, {"utilisateur_id": {"$in": users_test}}]})
    db.supprimer("plannings", {"$or": [{"is_test": True}, {"utilisateur_id": {"$in": users_test}}]})
    db.supprimer("lectures_conversations", {"utilisateur_id": {"$in": users_test}})
    for collection, champ in (("reservations", "checkin_par_id"), ("reservations", "checkout_par_id"), ("reservations", "cree_par_id"),
                              ("factures", "emis_par_id"), ("paiements", "encaisse_par_id"), ("services", "assigne_id"),
                              ("messages", "auteur_id"), ("audit", "utilisateur_id")):
        db.maj_plusieurs(collection, {champ: {"$in": users_test}}, {champ: None})
    db.supprimer("utilisateurs", {"is_test": True})
    # Clients et chambres de test : conservés seulement s'ils servent à des données réelles
    utilises_cl = set(db.col("reservations").distinct("client_id")) | set(db.col("factures").distinct("client_id")) | \
        {i for i in db.col("conversations").distinct("client_id") if i is not None}
    db.supprimer("clients", {"is_test": True, "_id": {"$nin": list(utilises_cl)}})
    utilises_ch = set(db.col("reservations").distinct("chambre_id")) | set(db.col("services").distinct("chambre_id"))
    db.supprimer("chambres", {"is_test": True, "_id": {"$nin": list(utilises_ch)}})
    # Entreprises de test : conservées seulement si des données réelles les utilisent encore
    ent_utilisees = set(db.col("reservations").distinct("entreprise_id")) | set(db.col("factures").distinct("entreprise_id"))
    db.supprimer("entreprises", {"is_test": True, "_id": {"$nin": [i for i in ent_utilisees if i is not None]}})
    db.supprimer("fichiers", {"is_test": True})  # photos de démonstration
    db.inserer("audit", {"utilisateur_id": None, "action": "donnees_test_supprimees", "detail": "", "cree_le": db.maintenant()})
    apres = etat()
    return {"supprimees": {k: avant[k] - apres[k] for k in avant}, "conservees": {k: v for k, v in apres.items() if v}}
