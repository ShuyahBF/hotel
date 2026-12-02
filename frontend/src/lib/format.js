// Formats d'affichage français : montants en FCFA, dates JJ/MM/AAAA.
const NBSP = " "; // espace fine insécable (séparateur de milliers)

export const nombre = (n) => (n === null || n === undefined || n === "" ? "—" : Math.round(Number(n)).toLocaleString("fr-FR").replace(/\s/g, NBSP));
export const fcfa = (n) => (n === null || n === undefined || n === "" ? "—" : `${nombre(n)}${NBSP}FCFA`);
export const pourcent = (n) => (n === null || n === undefined ? "—" : `${Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}${NBSP}%`);

// Dates : le serveur envoie "2026-12-02" ou "2026-12-02T14:30:00" (heure UTC du serveur)
export function dateFr(v) {
  if (!v) return "—";
  const [a, m, j] = String(v).slice(0, 10).split("-");
  return `${j}/${m}/${a}`;
}
export function heureFr(v) {
  if (!v || String(v).length < 16) return "";
  return String(v).slice(11, 16);
}
export const dateHeureFr = (v) => (v ? `${dateFr(v)} ${heureFr(v)}`.trim() : "—");
export function jourCourt(v) {
  if (!v) return "";
  const d = new Date(`${String(v).slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "short" });
}
// Date du jour au format ISO local (AAAA-MM-JJ)
export function aujourdhui(decalageJours = 0) {
  const d = new Date();
  d.setDate(d.getDate() + decalageJours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function ajouterJours(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const nuitsEntre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
// « il y a 5 min », « hier »… pour la messagerie
export function depuis(v) {
  if (!v) return "";
  const t = new Date(String(v).endsWith("Z") ? v : `${v}Z`);
  const s = Math.floor((Date.now() - t.getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 172800) return "hier";
  return dateFr(v);
}
// Date-heure UTC du serveur → date-heure locale lisible (messagerie, pointage)
export function heureLocale(v) {
  if (!v) return "";
  const t = new Date(String(v).endsWith("Z") ? v : `${v}Z`);
  return t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
export function dateHeureLocale(v) {
  if (!v) return "—";
  const t = new Date(String(v).endsWith("Z") ? v : `${v}Z`);
  return `${t.toLocaleDateString("fr-FR")} ${t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}
