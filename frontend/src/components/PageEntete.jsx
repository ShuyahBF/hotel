// En-tête de page : pastille de pictogramme colorée, titre, description, zone d'actions à droite
import React from "react";

const PASTILLES = { bleu: "bg-brand", vert: "bg-emerald-500", orange: "bg-amber-500", violet: "bg-violet-500", rose: "bg-pink-500", cyan: "bg-cyan-500", rouge: "bg-rose-500" };

export default function PageEntete({ icone: Icone, couleur = "bleu", titre, description, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {Icone && <span className={`flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-sm ${PASTILLES[couleur]}`}><Icone className="h-6 w-6" /></span>}
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-xl font-bold text-nuit sm:text-2xl">{titre}</h1>
        {description && <p className="text-sm text-slate-500">{description}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

// Carte indicateur (tableau de bord, en-têtes de pages) : valeur + libellé + pictogramme + couleur
export function Indicateur({ icone: Icone, libelle, valeur, detail, couleur = "bleu", onClick }) {
  const c = {
    bleu: ["border-sky-500", "bg-sky-100 text-sky-700"], vert: ["border-emerald-500", "bg-emerald-100 text-emerald-700"],
    orange: ["border-amber-500", "bg-amber-100 text-amber-700"], violet: ["border-violet-500", "bg-violet-100 text-violet-700"],
    rose: ["border-pink-500", "bg-pink-100 text-pink-700"], rouge: ["border-rose-500", "bg-rose-100 text-rose-700"], cyan: ["border-cyan-500", "bg-cyan-100 text-cyan-700"],
  }[couleur];
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={`flex items-center gap-3 rounded-xl border border-l-4 ${c[0]} bg-white p-3 text-left shadow-sm ${onClick ? "hover:shadow-md" : ""}`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${c[1]}`}><Icone className="h-5 w-5" /></span>
      <span className="min-w-0">
        <span className="block font-display text-xl font-bold leading-tight text-nuit tabular-nums">{valeur}</span>
        <span className="block truncate text-xs text-slate-500">{libelle}</span>
        {detail && <span className="block truncate text-[11px] text-slate-400">{detail}</span>}
      </span>
    </Tag>
  );
}
