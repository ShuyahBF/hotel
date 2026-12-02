// Boutons : les actions courantes sont des PICTOGRAMMES avec infobulle (règle du 27/11/2026) ; le bouton plein est réservé à l'action principale.
import React from "react";
import { RefreshCw } from "lucide-react";
import { avecAvis } from "../lib/avis";

const COULEURS = {
  bleu: "bg-sky-50 text-sky-700 hover:bg-sky-100 ring-sky-300",
  vert: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 ring-emerald-300",
  orange: "bg-amber-50 text-amber-700 hover:bg-amber-100 ring-amber-300",
  rouge: "bg-rose-50 text-rose-700 hover:bg-rose-100 ring-rose-300",
  violet: "bg-violet-50 text-violet-700 hover:bg-violet-100 ring-violet-300",
  gris: "bg-slate-50 text-slate-700 hover:bg-slate-100 ring-slate-300",
};

// Pictogramme cliquable (zone tactile 36 px sur écran large, 44 px sur mobile)
export function BoutonIcone({ icone: Icone, titre, couleur = "gris", onClick, disabled, className = "", ...props }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={titre} aria-label={titre}
      className={`inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-lg ring-1 transition disabled:opacity-40 disabled:cursor-not-allowed ${COULEURS[couleur]} ${className}`} {...props}>
      <Icone className="h-4 w-4" />
    </button>
  );
}

// Bouton d'action principale (couleur pleine + pictogramme)
export function BoutonPrincipal({ icone: Icone, children, couleur = "brand", className = "", ...props }) {
  const c = { brand: "bg-brand hover:bg-brand-dark text-white", vert: "bg-emerald-600 hover:bg-emerald-700 text-white", nuit: "bg-nuit hover:bg-nuit-light text-white", rouge: "bg-rose-600 hover:bg-rose-700 text-white", clair: "bg-white hover:bg-slate-50 text-slate-700 ring-1 ring-slate-300" }[couleur];
  return (
    <button type="button" {...props} className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 ${c} ${className}`}>
      {Icone && <Icone className="h-4 w-4" />}{children}
    </button>
  );
}

// Bouton « Actualiser » (règle 17) : toast « … en cours » dès l'appui, puis toast de résultat. Jamais silencieux.
export function BoutonActualiser({ onActualiser, libelle = "Données", resultat, className = "" }) {
  const [enCours, setEnCours] = React.useState(false);
  const lancer = async () => {
    setEnCours(true);
    try { await avecAvis(`Actualisation « ${libelle} » en cours…`, onActualiser, resultat || ((r) => (typeof r === "number" ? `${libelle} actualisé(e)s : ${r} élément(s).` : `${libelle} actualisé(e)s.`))); }
    catch { /* déjà signalé */ }
    finally { setEnCours(false); }
  };
  return (
    <button type="button" onClick={lancer} disabled={enCours} title={`Actualiser : ${libelle}`} aria-label={`Actualiser ${libelle}`}
      className={`inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-lg bg-white ring-1 ring-sky-300 text-sky-700 hover:bg-sky-50 disabled:opacity-60 ${className}`}>
      <RefreshCw className={`h-4 w-4 ${enCours ? "animate-spin" : ""}`} />
    </button>
  );
}
