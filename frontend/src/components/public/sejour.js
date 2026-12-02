// Calculs de séjour côté site public (même logique que le serveur : nuits, semaines de 7 nuits, mois calendaires).
import { aujourdhui, ajouterJours } from "../../lib/format";

// Ajoute n mois calendaires (31 janv. + 1 mois = 28 févr.)
export function ajouterMois(iso, n) {
  const [a, m, j] = iso.split("-").map(Number);
  const total = m - 1 + n;
  const annee = a + Math.floor(total / 12);
  const mois = (total % 12) + 1;
  const dernier = new Date(annee, mois, 0).getDate();
  return `${annee}-${String(mois).padStart(2, "0")}-${String(Math.min(j, dernier)).padStart(2, "0")}`;
}

// Date de départ d'un séjour de `nombre` périodes
export function departPour(type, arrivee, nombre) {
  if (!arrivee || !nombre) return "";
  if (type === "semaine") return ajouterJours(arrivee, 7 * nombre);
  if (type === "mois") return ajouterMois(arrivee, nombre);
  return ajouterJours(arrivee, nombre);
}

export const LIBELLE_DUREE = { nuit: "Nombre de nuits", semaine: "Nombre de semaines", mois: "Nombre de mois" };
export const MAX_DUREE = { nuit: 60, semaine: 24, mois: 12 };
export { aujourdhui };
