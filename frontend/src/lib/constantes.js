// Libellés et couleurs communs. La couleur n'est jamais seule : chaque état a aussi un texte et un pictogramme (règle 16).
export const STATUT_RESA = {
  en_attente: { libelle: "En attente", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Clock" },
  confirmee: { libelle: "Confirmée", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "CalendarCheck" },
  arrivee: { libelle: "En séjour", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "BedDouble" },
  depart: { libelle: "Terminée", classe: "bg-slate-100 text-slate-700 ring-slate-300", icone: "LogOut" },
  annulee: { libelle: "Annulée", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
  no_show: { libelle: "Absent", classe: "bg-orange-100 text-orange-900 ring-orange-300", icone: "UserX" },
};
export const STATUT_CHAMBRE = {
  libre: { libelle: "Libre", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  occupee: { libelle: "Occupée", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "BedDouble" },
  nettoyage: { libelle: "À nettoyer", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Sparkles" },
  maintenance: { libelle: "Maintenance", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "Wrench" },
  hors_service: { libelle: "Hors service", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "Ban" },
};
export const STATUT_FACTURE = {
  proforma: { libelle: "Proforma", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "FileText" },
  emise: { libelle: "À payer", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Receipt" },
  partielle: { libelle: "Partiellement payée", classe: "bg-orange-100 text-orange-900 ring-orange-300", icone: "CircleDollarSign" },
  payee: { libelle: "Payée", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annulee: { libelle: "Annulée", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};
export const STATUT_SERVICE = {
  a_faire: { libelle: "À faire", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "ListTodo" },
  en_cours: { libelle: "En cours", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "Loader" },
  termine: { libelle: "Terminé", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annule: { libelle: "Annulé", classe: "bg-slate-100 text-slate-600 ring-slate-300", icone: "XCircle" },
};
export const TYPES_SERVICE = {
  menage: "Ménage", repassage: "Repassage", minibar: "Inventaire mini-bar", blanchisserie: "Blanchisserie",
  room_service: "Room service", petit_dejeuner: "Petit-déjeuner en chambre", maintenance: "Maintenance", autre: "Autre prestation",
};
export const TYPES_SEJOUR = { nuit: "À la nuit", semaine: "À la semaine", mois: "Au mois" };
export const UNITES_SEJOUR = { nuit: "nuit(s)", semaine: "semaine(s)", mois: "mois" };
export const SOURCES = { site: "Site web", reception: "Réception", telephone: "Téléphone", agence: "Agence" };
export const MODES_PAIEMENT = {
  especes: "Espèces", orange_money: "Orange Money", moov_money: "Moov Money", wave: "Wave", mobile_money: "Mobile Money", carte: "Carte bancaire", virement: "Virement", cheque: "Chèque",
};
export const ROLES = {
  super_admin: "Super-Administrateur", admin: "Administrateur", gerant: "Gérant", receptionniste: "Réceptionniste", vendeur: "Vendeur",
  caissier: "Caissier", comptable: "Comptable", gouvernante: "Gouvernante", agent_etage: "Agent d'étage", maintenance: "Technicien de maintenance", agent_pressing: "Agent de pressing", cuisinier: "Cuisinier", serveur: "Serveur",
};
export const EQUIPES = {
  matin: { libelle: "Matin", classe: "bg-amber-100 text-amber-900" },
  apres_midi: { libelle: "Après-midi", classe: "bg-sky-100 text-sky-900" },
  nuit: { libelle: "Nuit", classe: "bg-indigo-100 text-indigo-900" },
  repos: { libelle: "Repos", classe: "bg-slate-100 text-slate-600" },
};
export const PIECES = ["Carte nationale d'identité (CNIB)", "Passeport", "Permis de conduire", "Carte consulaire", "Carte de séjour", "Autre"];
export const MOTIFS_SEJOUR = ["Affaires", "Tourisme", "Famille", "Mission", "Séminaire", "Santé", "Études"];
export const NATIONALITES = ["Burkinabè", "Ivoirienne", "Malienne", "Togolaise", "Béninoise", "Nigérienne", "Sénégalaise", "Ghanéenne", "Française", "Libanaise", "Canadienne", "Allemande", "Chinoise", "Autre"];
// Exemples d'identification LOCAUX (règle 13) : NOM puis prénom, e-mail Gmail
export const EXEMPLE_NOM = "BADINI Awa";
export const EXEMPLE_EMAIL = "awa.badini@gmail.com";
