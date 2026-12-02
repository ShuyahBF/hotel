// Fenêtre modale unique du site (règle 11) : largeur 28 rem (md) ou 36 rem (xl), hauteur 85 % de l'écran au plus,
// défilement DANS la fenêtre. « apercu » (56 rem) est réservé aux aperçus (galerie photos, facture, plan).
// Bandeau d'en-tête bleu nuit avec pastille de pictogramme colorée (règle 16) ; pied avec « Modifié, non enregistré » (règle 15).
import React, { useEffect } from "react";
import { X } from "lucide-react";

const TAILLES = { md: "max-w-md", xl: "max-w-xl", apercu: "max-w-4xl" };
const PASTILLES = {
  bleu: "bg-brand", vert: "bg-emerald-500", orange: "bg-amber-500", violet: "bg-violet-500", rose: "bg-pink-500", cyan: "bg-cyan-500", rouge: "bg-rose-500",
};

export default function Modal({ titre, sousTitre, icone: Icone, couleur = "bleu", taille = "md", onFermer, children, pied, modifie }) {
  // Échap ferme la fenêtre
  useEffect(() => {
    const h = (e) => e.key === "Escape" && onFermer?.();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onFermer]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 no-print"
      onMouseDown={(e) => e.target === e.currentTarget && onFermer?.()} role="dialog" aria-modal="true" aria-label={titre}>
      <div className={`w-full ${TAILLES[taille]} max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl overflow-hidden animate-fade-up`}>
        <div className="flex items-center gap-3 bg-nuit px-4 py-3 text-white shrink-0">
          {Icone && <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${PASTILLES[couleur]}`}><Icone className="h-5 w-5" /></span>}
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold leading-tight truncate">{titre}</h2>
            {sousTitre && <p className="text-xs text-sky-200 truncate">{sousTitre}</p>}
          </div>
          <button onClick={onFermer} className="rounded-lg p-2 hover:bg-white/10 min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="Fermer" title="Fermer">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 defile-fin">{children}</div>
        {(pied || modifie !== undefined) && (
          <div className="flex items-center justify-between gap-3 border-t bg-slate-50 px-4 py-3 shrink-0 flex-wrap">
            <span className={`text-xs ${modifie ? "font-medium text-amber-700" : "text-slate-400"}`}>{modifie === undefined ? "" : modifie ? "● Modifié, non enregistré" : "Aucune modification"}</span>
            <div className="flex items-center gap-2 boutons-distincts">{pied}</div>
          </div>
        )}
      </div>
    </div>
  );
}
