// Petits outils de dates pour les réservations (mêmes règles que le serveur : mois calendaires, semaine = 7 nuits).
import { ajouterJours } from "../../lib/format";

// Ajoute n mois calendaires ; le jour est ramené à la fin du mois si besoin (31 janv. + 1 mois = 28 févr.)
export function ajouterMois(iso, n) {
  const [a, m, j] = iso.split("-").map(Number);
  const m0 = m - 1 + n;
  const an = a + Math.floor(m0 / 12);
  const mois = (m0 % 12) + 1;
  const dernier = new Date(an, mois, 0).getDate();
  return `${an}-${String(mois).padStart(2, "0")}-${String(Math.min(j, dernier)).padStart(2, "0")}`;
}

// Date de départ pour `nombre` nuits / semaines / mois à partir de l'arrivée
export function departPour(type, arrivee, nombre) {
  if (!arrivee || !nombre || nombre < 1) return "";
  if (type === "semaine") return ajouterJours(arrivee, 7 * nombre);
  if (type === "mois") return ajouterMois(arrivee, nombre);
  return ajouterJours(arrivee, nombre);
}

export const LIBELLE_DUREE = { nuit: "Nombre de nuits", semaine: "Nombre de semaines", mois: "Nombre de mois" };
