// Règle 18 : dans tous les menus et sous-menus, chaque mot commence par une majuscule.
// Seule la 1re lettre de chaque mot est forcée (les sigles restent en majuscules) ; un mot après une apostrophe garde sa casse.
export function titreMenu(libelle, { casseLibre = false } = {}) {
  if (casseLibre || !libelle) return libelle;
  return libelle.replace(/(^|[\s\-/(])(\p{L})/gu, (_, sep, lettre) => sep + lettre.toUpperCase());
}
