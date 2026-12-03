// Client HTTP du site : ajoute le jeton, transforme les erreurs du serveur en messages lisibles en français.
import { donneesAJour, ecritureMettableEnFile, cleCache, lectureCachable, memoriser, mettreEnFile, nouvelleCle, relire, signalerDonneesAnciennes } from "./horsLigne";

const CLE_JETON = "hotel_jeton";

// Le stockage du navigateur peut être indisponible (navigation privée) : tout est protégé par try/catch
export function lireJeton() {
  try { return localStorage.getItem(CLE_JETON); } catch { return null; }
}
export function ecrireJeton(jeton) {
  try { jeton ? localStorage.setItem(CLE_JETON, jeton) : localStorage.removeItem(CLE_JETON); } catch { /* ignoré */ }
}

export class ErreurApi extends Error {
  constructor(message, statut) { super(message); this.statut = statut; }
}

// Construit la chaîne de requête (les valeurs vides sont ignorées)
function requete(params) {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") p.append(k, v); });
  const s = p.toString();
  return s ? `?${s}` : "";
}

// Appel générique. `corps` = objet JSON ; `fichier` = FormData (envoi de fichier) ; `blob` = renvoie un Blob
export async function api(chemin, { methode = "GET", corps, params, fichier, blob, sansJeton } = {}) {
  const entetes = {};
  const jeton = lireJeton();
  if (jeton && !sansJeton) entetes.Authorization = `Bearer ${jeton}`;
  let body;
  if (fichier) body = fichier;
  else if (corps !== undefined) { entetes["Content-Type"] = "application/json"; body = JSON.stringify(corps); }
  // Écriture mise en file hors connexion : une clé d'idempotence évite tout doublon lors du rejeu (le serveur la reconnaît)
  const enFile = !sansJeton && !fichier && !blob && methode !== "GET" && ecritureMettableEnFile(methode, chemin);
  if (enFile) entetes["X-Cle-Idempotence"] = nouvelleCle();
  let rep;
  try {
    rep = await fetch(`/api${chemin}${requete(params)}`, { method: methode, headers: entetes, body });
  } catch {
    // Réseau coupé : lecture servie depuis le cache local, écriture gardée dans la file d'attente
    if (methode === "GET" && !blob && !sansJeton && lectureCachable(chemin)) {
      const gardee = await relire(cleCache(chemin, params));
      if (gardee) { signalerDonneesAnciennes(gardee.le); return gardee.donnees; }
    }
    if (enFile) return mettreEnFile(methode, chemin, corps, jeton);
    throw new ErreurApi("Serveur injoignable : vérifiez votre connexion internet.", 0);
  }
  if (rep.status === 401 && !sansJeton && lireJeton()) {
    ecrireJeton(null);
    window.dispatchEvent(new Event("hotel:session-expiree"));
  }
  if (!rep.ok) {
    let detail = `Erreur ${rep.status}`;
    try {
      const j = await rep.json();
      detail = typeof j.detail === "string" ? j.detail : Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join(" ; ") : detail;
    } catch { /* corps non JSON */ }
    throw new ErreurApi(detail, rep.status);
  }
  if (blob) return rep.blob();
  const donnees = await rep.json();
  // Lecture réussie : copie locale pour le mode hors connexion
  if (methode === "GET" && !sansJeton && lectureCachable(chemin)) { memoriser(cleCache(chemin, params), donnees); donneesAJour(); }
  return donnees;
}

export const get = (chemin, params) => api(chemin, { params });
export const post = (chemin, corps, params) => api(chemin, { methode: "POST", corps: corps ?? {}, params });
export const put = (chemin, corps) => api(chemin, { methode: "PUT", corps });
export const patch = (chemin, corps) => api(chemin, { methode: "PATCH", corps });
export const del = (chemin) => api(chemin, { methode: "DELETE" });

// Envoi d'un fichier (photo de chambre, pièce jointe de messagerie)
export function envoyerFichier(chemin, fichier) {
  const fd = new FormData();
  fd.append("fichier", fichier);
  return api(chemin, { methode: "POST", fichier: fd });
}

// Téléchargement d'un fichier protégé (export CSV…) : récupère le contenu avec le jeton puis lance l'enregistrement
export async function telecharger(chemin, nomFichier, params) {
  const blob = await api(chemin, { params, blob: true });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nomFichier; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
