// Outils des rapports : mise en forme d'une cellule selon le type de colonne, tuiles de résumé, téléchargement CSV authentifié.
import { fcfa, nombre, pourcent } from "../../lib/format";
import { lireJeton } from "../../lib/api";

// Texte affiché pour une valeur selon son type (montant en FCFA, pourcentage « 45,2 % », nombre avec espaces)
export function formater(valeur, type) {
  if (valeur === null || valeur === undefined || valeur === "") return "";
  if (type === "montant") return fcfa(valeur);
  if (type === "pourcent") return pourcent(valeur);
  if (type === "nombre") return nombre(valeur);
  return String(valeur);
}

// Colonnes DataTable d'une section : cle = index de la colonne, tri par valeur ; totaux sous les colonnes additives
// (le serveur ne fournit un total que pour celles-ci : on ne somme jamais les pourcentages ni les âges).
export function colonnesSection(section) {
  return section.colonnes.map((c, i) => {
    const numerique = c.type !== "texte";
    const additive = (c.type === "nombre" || c.type === "montant") && section.totaux && typeof section.totaux[i] === "number";
    return {
      cle: String(i), titre: c.libelle, type: c.type === "montant" ? "montant" : numerique ? "nombre" : "texte",
      valeur: (l) => l[i], rendu: (l) => formater(l[i], c.type), total: additive,
    };
  });
}

// Lignes de section sous forme d'objets (DataTable lit ligne[cle]) avec un identifiant stable
export const lignesSection = (section) => section.lignes.map((l, id) => Object.assign([...l], { id }));

// Téléchargement d'un export CSV (appel authentifié, puis enregistrement du fichier reçu)
export async function telechargerCsv(cle, params) {
  const p = new URLSearchParams({ ...params, format: "csv" });
  const rep = await fetch(`/api/rapports/${cle}?${p}`, { headers: { Authorization: `Bearer ${lireJeton()}` } });
  if (!rep.ok) throw new Error(`Export impossible (erreur ${rep.status}).`);
  const url = URL.createObjectURL(await rep.blob());
  const a = document.createElement("a");
  a.href = url; a.download = `rapport-${cle}.csv`; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
