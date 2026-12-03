// Calcul des taxes COMPRISES dans le montant net : même règle que le serveur (backend/app/tarifs.py, total_facture).
//   1. les taxes à montant fixe (par nuit et par personne, par nuit, par séjour) sont retirées en premier (elles ne portent pas de TVA) ;
//   2. les taxes en pourcentage (TVA…) sont extraites du reste, sur la même base hors taxes : base = reste / (1 + somme des taux) ;
//   3. l'écart d'arrondi est ajouté à la dernière taxe en pourcentage : base + taxes = montant net, au franc près.
// Le montant net à payer ne change JAMAIS : les taxes en sont seulement déduites pour être détaillées.

export const TYPES_TAXE = {
  pourcentage: "Pourcentage du montant hors taxes",
  par_nuit_personne: "Montant par nuit et par personne",
  par_nuit: "Montant par nuit",
  par_sejour: "Montant fixe par séjour",
};

// Arrondi « au pair le plus proche » comme round() de Python (le serveur) : 0,5 → entier pair
export function arrondi(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

// net : montant net à payer ; taxes : [{nom, type, valeur, actif}] ; retourne {hors_taxes, total_taxes, taxes:[{nom, type, valeur, base, montant}]}
export function calculerTaxes(net, taxes, nuits = 0, personnes = 0) {
  const actives = (taxes || []).filter((t) => t.actif !== false && Number(t.valeur) > 0);
  const detail = [];
  let reste = Math.max(0, Math.round(net));
  for (const t of actives.filter((x) => x.type !== "pourcentage")) {
    const facteur = { par_nuit_personne: nuits * personnes, par_nuit: nuits, par_sejour: 1 }[t.type] ?? 0;
    const montant = Math.min(reste, arrondi(Number(t.valeur) * facteur));
    reste -= montant;
    detail.push({ nom: t.nom, type: t.type, valeur: Number(t.valeur), base: null, montant });
  }
  const pct = actives.filter((x) => x.type === "pourcentage");
  const somme = pct.reduce((s, x) => s + Number(x.valeur), 0) / 100;
  const horsTaxes = pct.length ? arrondi(reste / (1 + somme)) : reste;
  const lignes = pct.map((x) => ({ nom: x.nom, type: "pourcentage", valeur: Number(x.valeur), base: horsTaxes, montant: arrondi((horsTaxes * Number(x.valeur)) / 100) }));
  if (lignes.length) lignes[lignes.length - 1].montant += reste - horsTaxes - lignes.reduce((s, x) => s + x.montant, 0); // écart d'arrondi
  const toutes = [...detail, ...lignes];
  const totalTaxes = toutes.reduce((s, x) => s + x.montant, 0);
  return { hors_taxes: net - totalTaxes, total_taxes: totalTaxes, taxes: toutes };
}

// Texte du mode de calcul affiché sur la facture, ex. « 18 % de 73 729 » ou « 500 × 6 (nuits × pers.) »
export function detailTaxe(t, fmt) {
  if (t.type === "pourcentage") return `${t.valeur} % de ${fmt(t.base)}`;
  const facteur = t.valeur ? Math.round(t.montant / t.valeur) : 0;
  if (t.type === "par_nuit_personne") return `${fmt(t.valeur)} × ${facteur} (nuits × pers.)`;
  if (t.type === "par_nuit") return `${fmt(t.valeur)} × ${facteur} nuit(s)`;
  return "montant fixe par séjour";
}
