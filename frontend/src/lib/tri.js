// Tri des tableaux (règle 19) : 1er clic croissant, 2e décroissant, 3e ordre d'origine. Les valeurs vides restent en dernier.
import { useMemo, useState } from "react";

const vide = (v) => v === null || v === undefined || v === "";
const sansAccent = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Compare deux valeurs selon le type de colonne : texte (sans accents ni casse), nombre / montant, date (chronologique)
export function comparer(a, b, type) {
  if (type === "nombre" || type === "montant") return Number(a) - Number(b);
  if (type === "date") return new Date(a).getTime() - new Date(b).getTime();
  return sansAccent(a).localeCompare(sansAccent(b), "fr", { numeric: true });
}

export function trierLignes(lignes, colonne, sens) {
  if (!colonne || !sens) return lignes;
  const val = colonne.valeur || ((l) => l[colonne.cle]);
  const avecValeur = lignes.filter((l) => !vide(val(l)));
  const sansValeur = lignes.filter((l) => vide(val(l)));
  avecValeur.sort((x, y) => (sens === "asc" ? 1 : -1) * comparer(val(x), val(y), colonne.type));
  return [...avecValeur, ...sansValeur];
}

export function useTri(lignes, colonnes) {
  const [etat, setEtat] = useState({ cle: null, sens: null });
  const colonne = colonnes.find((c) => c.cle === etat.cle);
  const triees = useMemo(() => trierLignes(lignes, colonne, etat.sens), [lignes, colonne, etat.sens]);
  const basculer = (cle) =>
    setEtat((e) => (e.cle !== cle ? { cle, sens: "asc" } : e.sens === "asc" ? { cle, sens: "desc" } : { cle: null, sens: null }));
  return { triees, etat, basculer };
}
