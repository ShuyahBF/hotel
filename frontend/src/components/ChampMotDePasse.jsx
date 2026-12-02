// Saisie secrète avec pictogramme œil (règle 22) : masquée par défaut, œil = afficher, œil barré = masquer.
// Zone tactile de 44 px ; description d'accessibilité. Jamais de <input type="password"> nu dans le site.
import React, { useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";

export default function ChampMotDePasse({ value, onChange, placeholder = "Mot de passe", autoComplete = "current-password", id, ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input id={id} type={visible ? "text" : "password"} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete}
        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-12 text-sm focus:border-brand focus:ring-2 focus:ring-brand/25 outline-none" {...props} />
      <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? "Masquer la saisie" : "Afficher la saisie"} title={visible ? "Masquer la saisie" : "Afficher la saisie"}
        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-slate-500 hover:text-brand">
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
