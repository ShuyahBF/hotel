// Chargement des pages à la demande, sans page blanche après un déploiement.
// Cause : un onglet resté ouvert garde l'ancienne liste de fichiers ; après une nouvelle version, ces fichiers n'existent plus
// et l'import échoue. On recharge alors le site UNE fois (garde en sessionStorage contre une boucle), ce qui récupère la dernière version.
import { lazy } from "react";

const CLE = "hotel_rechargement_page";

export function lazyRetry(importer) {
  return lazy(() => importer().then(
    (m) => { try { sessionStorage.removeItem(CLE); } catch { /* sans gravité */ } return m; },
    (e) => {
      let deja = false;
      try { deja = sessionStorage.getItem(CLE) === "1"; sessionStorage.setItem(CLE, "1"); } catch { /* sans gravité */ }
      if (!deja) { window.location.reload(); return new Promise(() => {}); }   // rechargement unique, la page se redessine ensuite
      throw e;                                                                  // déjà rechargé : l'erreur est montrée par ErreurPage
    },
  ));
}
