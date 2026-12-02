// Toasts normalisés (règle 17) : toute actualisation / opération longue affiche « … en cours » puis le résultat.
import { toast } from "sonner";

// Exécute `fn` en affichant un toast « en cours » puis un toast de résultat ; relance l'erreur après l'avoir affichée.
export async function avecAvis(enCours, fn, resultat = "Terminé.") {
  const id = toast.loading(enCours);
  try {
    const r = await fn();
    toast.success(typeof resultat === "function" ? resultat(r) : resultat, { id });
    return r;
  } catch (e) {
    toast.error(e?.message || "Une erreur est survenue.", { id, duration: 7000 });
    throw e;
  }
}

// Erreur simple (sans « en cours »)
export const erreur = (e) => toast.error(e?.message || String(e), { duration: 7000 });
export const succes = (m) => toast.success(m);
