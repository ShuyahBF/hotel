// Champs de formulaire (règle 16) : libellé AU-DESSUS, pictogramme dans le champ, astérisque si obligatoire,
// aide sous le champ, focus coloré. Listes finies = liste déroulante (règle 10).
import React from "react";
import { ChevronDown } from "lucide-react";

const base = "w-full rounded-lg border border-slate-300 bg-white py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/25 outline-none disabled:bg-slate-100 disabled:text-slate-500";

// Enveloppe : libellé, astérisque, aide, message d'erreur
export function Champ({ label, requis, aide, erreur, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1 block text-xs font-semibold text-slate-700">{label}{requis && <span className="text-rose-600"> *</span>}</span>}
      {children}
      {aide && !erreur && <span className="mt-1 block text-[11px] text-slate-500">{aide}</span>}
      {erreur && <span className="mt-1 block text-[11px] font-medium text-rose-600">{erreur}</span>}
    </label>
  );
}

// Zone de saisie avec pictogramme à gauche
export function Entree({ icone: Icone, className = "", ...props }) {
  return (
    <div className="relative">
      {Icone && <Icone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />}
      <input {...props} className={`${base} ${Icone ? "pl-9" : "pl-3"} pr-3 ${className}`} />
    </div>
  );
}

// Liste déroulante : options = [{valeur, libelle}] ou tableau de textes
export function Liste({ icone: Icone, options, vide, className = "", ...props }) {
  return (
    <div className="relative">
      {Icone && <Icone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />}
      <select {...props} className={`${base} appearance-none ${Icone ? "pl-9" : "pl-3"} pr-8 ${className}`}>
        {vide !== undefined && <option value="">{vide}</option>}
        {options.map((o) => {
          const v = typeof o === "object" ? o.valeur : o;
          const l = typeof o === "object" ? o.libelle : o;
          return <option key={v} value={v}>{l}</option>;
        })}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

export function ZoneTexte({ className = "", ...props }) {
  return <textarea rows={3} {...props} className={`${base} px-3 resize-y ${className}`} />;
}

// Case à cocher présentée comme un interrupteur
export function Interrupteur({ checked, onChange, label, aide }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="mt-0.5 h-5 w-9 shrink-0 rounded-full bg-slate-300 transition peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand relative after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" />
      <span className="text-sm text-slate-800">{label}{aide && <span className="block text-[11px] text-slate-500">{aide}</span>}</span>
    </label>
  );
}

// Grille de champs : 1 colonne sur mobile, 2 sur écran moyen
export const Grille = ({ children, colonnes = 2 }) => (
  <div className={`grid gap-3 grid-cols-1 ${colonnes === 2 ? "sm:grid-cols-2" : colonnes === 3 ? "sm:grid-cols-3" : ""}`}>{children}</div>
);

// Section à liseré de couleur (règle 16)
export function Section({ titre, icone: Icone, couleur = "brand", children }) {
  const liseres = { brand: "border-brand", vert: "border-emerald-500", orange: "border-amber-500", violet: "border-violet-500", rose: "border-pink-500", cyan: "border-cyan-500" };
  return (
    <section className={`mb-4 rounded-xl border-l-4 ${liseres[couleur] || liseres.brand} bg-slate-50/70 p-3`}>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-nuit">{Icone && <Icone className="h-4 w-4 text-slate-500" />}{titre}</h3>
      {children}
    </section>
  );
}
