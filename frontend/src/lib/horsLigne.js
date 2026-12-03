// Travail hors connexion (lot 9) : cache des lectures, file d'attente des écritures et rejeu au retour du réseau.
// Tout est stocké dans IndexedDB (repli en mémoire si indisponible) ; les données restent celles que le serveur a déjà
// anonymisées pour le rôle connecté. Tout est vidé à la déconnexion.

// ------------------------------------------------------------------ logique pure (testée sans navigateur)
// Préfixes de lecture mis en cache
const LECTURES = ["/chambres", "/reservations", "/clients", "/factures", "/paiements", "/services", "/arrivees", "/departs", "/parametres", "/moi",
  "/change/taux", "/vehicules", "/locations", "/navettes", "/stats", "/tableau"];
// Écritures autorisées en file d'attente hors connexion : [méthode, expression du chemin]
const ECRITURES = [
  ["POST", /^\/reservations$/], ["POST", /^\/clients$/], ["POST", /^\/paiements$/], ["POST", /^\/reservations\/\d+\/(arrivee|depart|paiement)$/],
  ["POST", /^\/services$/], ["POST", /^\/services\/\d+\/(demarrer|terminer)$/], ["POST", /^\/locations$/], ["POST", /^\/locations\/\d+\/(depart|retour)$/],
  ["POST", /^\/navettes$/], ["POST", /^\/navettes\/\d+\/(confirmer|demarrer|terminer)$/], ["POST", /^\/change\/operations$/],
  ["POST", /^\/pressing\/tickets$/], ["POST", /^\/pressing\/tickets\/\d+\/(traiter|pret|regler|remettre)$/],
  ["POST", /^\/restauration\/commandes$/], ["POST", /^\/restauration\/commandes\/\d+\/(preparer|prete|servir)$/],
];

// Chemin de lecture mis en cache ?
export function lectureCachable(chemin) {
  const c = chemin.split("?")[0];
  return LECTURES.some((p) => c === p || c.startsWith(p + "/"));
}

// Écriture pouvant attendre le retour d'Internet ?
export function ecritureMettableEnFile(methode, chemin) {
  const c = chemin.split("?")[0];
  return ECRITURES.some(([m, re]) => m === methode && re.test(c));
}

// Clé du cache d'une lecture : chemin + paramètres triés
export function cleCache(chemin, params) {
  const p = Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "").sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  return p ? `${chemin}?${p}` : chemin;
}

// Réponse du serveur à un rejeu : « succes » (retiré), « conflit » (gardé avec le message, jamais rejoué) ou « reessayer » (réseau/serveur indisponible)
export function classerReponse(statut) {
  if (statut >= 200 && statut < 300) return "succes";
  if (statut === 0 || statut === 401 || statut === 408 || statut === 429 || statut >= 500) return "reessayer";
  return "conflit"; // 400, 403, 404, 409, 422… : le serveur a refusé, une personne doit décider
}

// Prochain élément à rejouer : le plus ancien encore « en attente » (ordre d'enregistrement)
export function prochainElement(file) {
  return [...file].filter((e) => e.etat === "attente").sort((a, b) => a.ordre - b.ordre)[0] || null;
}

// Identifiant aléatoire (clé d'idempotence, 8 à 64 caractères alphanumériques)
export function nouvelleCle() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

// ------------------------------------------------------------------ stockage (IndexedDB, repli mémoire)
const BASE = "hotel_hors_ligne";
const memoire = { cache: new Map(), file: new Map() };
let promesseBase = null;

function ouvrir() {
  if (promesseBase) return promesseBase;
  promesseBase = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(BASE, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("cache"); r.result.createObjectStore("file", { keyPath: "cle" }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return promesseBase;
}

// Exécute une opération sur un magasin ; null si IndexedDB est indisponible
async function op(magasin, mode, fonction) {
  const db = await ouvrir();
  if (!db) return { indispo: true };
  return new Promise((resolve) => {
    try {
      const t = db.transaction(magasin, mode);
      const req = fonction(t.objectStore(magasin));
      t.oncomplete = () => resolve({ valeur: req ? req.result : undefined });
      t.onerror = () => resolve({ indispo: true });
      t.onabort = () => resolve({ indispo: true });
    } catch { resolve({ indispo: true }); }
  });
}

// Cache des lectures
export async function memoriser(cle, donnees) {
  const entree = { donnees, le: new Date().toISOString() };
  const r = await op("cache", "readwrite", (s) => s.put(entree, cle));
  if (r.indispo) memoire.cache.set(cle, entree);
}
export async function relire(cle) {
  const r = await op("cache", "readonly", (s) => s.get(cle));
  return r.indispo ? memoire.cache.get(cle) || null : r.valeur || null;
}

// File d'attente des écritures
async function toutesLesEcritures() {
  const r = await op("file", "readonly", (s) => s.getAll());
  return (r.indispo ? [...memoire.file.values()] : r.valeur || []).sort((a, b) => a.ordre - b.ordre);
}
async function enregistrer(el) {
  const r = await op("file", "readwrite", (s) => s.put(el));
  if (r.indispo) memoire.file.set(el.cle, el);
}
async function retirer(cle) {
  const r = await op("file", "readwrite", (s) => s.delete(cle));
  if (r.indispo) memoire.file.delete(cle);
}

// ------------------------------------------------------------------ abonnés (le bandeau se met à jour)
const abonnes = new Set();
let etatPartage = { file: [], enCours: false, donneesDu: null };
export const abonner = (f) => { abonnes.add(f); f(etatPartage); return () => abonnes.delete(f); };
async function diffuser(extra = {}) {
  etatPartage = { ...etatPartage, ...extra, file: await toutesLesEcritures() };
  abonnes.forEach((f) => f(etatPartage));
}
export const etat = () => etatPartage;
// Date des dernières données servies depuis le cache (affichée par le bandeau)
export const signalerDonneesAnciennes = (iso) => diffuser({ donneesDu: iso });
export const donneesAJour = () => (etatPartage.donneesDu ? diffuser({ donneesDu: null }) : Promise.resolve());

// ------------------------------------------------------------------ mise en file et rejeu
let compteur = 0;
// Ajoute une écriture à la file et retourne la réponse optimiste
export async function mettreEnFile(methode, chemin, corps, jeton) {
  const el = { cle: nouvelleCle(), ordre: Date.now() * 1000 + (compteur++ % 1000), methode, chemin, corps, etat: "attente", message: "", le: new Date().toISOString(), jeton };
  await enregistrer(el);
  await diffuser();
  return { hors_ligne: true, en_attente: true, cle: el.cle, message: "Enregistré hors connexion, à confirmer au retour d'Internet." };
}

// Envoie UN élément avec sa clé d'idempotence ; retourne « succes » | « conflit » | « reessayer »
async function envoyer(el, jetonCourant) {
  let rep;
  try {
    rep = await fetch(`/api${el.chemin}`, {
      method: el.methode,
      headers: { "Content-Type": "application/json", "X-Cle-Idempotence": el.cle, ...(jetonCourant ? { Authorization: `Bearer ${jetonCourant}` } : {}) },
      body: el.corps !== undefined ? JSON.stringify(el.corps) : undefined,
    });
  } catch { return { issue: "reessayer" }; }
  const issue = classerReponse(rep.status);
  if (issue === "succes") return { issue };
  let message = `Erreur ${rep.status}`;
  try { const j = await rep.json(); message = typeof j.detail === "string" ? j.detail : Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join(" ; ") : message; } catch { /* corps non JSON */ }
  return { issue, message };
}

let rejeuEnCours = false;
// Rejoue la file dans l'ordre, un élément à la fois. Retourne { envoyees, conflits, restantes }
export async function synchroniser(lireJeton) {
  if (rejeuEnCours) return { envoyees: 0, conflits: 0, restantes: 0, ignore: true };
  rejeuEnCours = true;
  let envoyees = 0, conflits = 0;
  try {
    await diffuser({ enCours: true });
    for (;;) {
      const el = prochainElement(await toutesLesEcritures());
      if (!el) break;
      const { issue, message } = await envoyer(el, lireJeton());
      if (issue === "reessayer") break; // réseau ou serveur indisponible : on réessaiera plus tard, sans perdre l'ordre
      if (issue === "succes") { await retirer(el.cle); envoyees++; } else { await enregistrer({ ...el, etat: "conflit", message }); conflits++; }
      await diffuser();
    }
  } finally {
    rejeuEnCours = false;
    await diffuser({ enCours: false });
  }
  const restantes = (await toutesLesEcritures()).filter((e) => e.etat === "attente").length;
  return { envoyees, conflits, restantes };
}

// Abandonne une action en attente ou en conflit
export async function abandonner(cle) { await retirer(cle); await diffuser(); }
// Remet en attente une action en conflit (après correction côté serveur)
export async function reessayer(cle) {
  const el = (await toutesLesEcritures()).find((e) => e.cle === cle);
  if (el) { await enregistrer({ ...el, etat: "attente", message: "" }); await diffuser(); }
}
// Relit la file (démarrage de l'application)
export const rafraichir = () => diffuser();

// Vide tout (déconnexion) : cache des lectures et file d'attente
export async function toutVider() {
  memoire.cache.clear(); memoire.file.clear();
  await op("cache", "readwrite", (s) => s.clear());
  await op("file", "readwrite", (s) => s.clear());
  await diffuser({ donneesDu: null });
}
