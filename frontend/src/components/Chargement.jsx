// Jauge circulaire transparente (arc qui tourne) pour les attentes longues, comme sur SAWALI.
import React from "react";

export default function Chargement({ texte = "Patientez…", plein = false }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 text-slate-500 ${plein ? "min-h-[60vh]" : "py-10"}`} role="status" aria-live="polite">
      <div className="jauge" />
      <p className="text-sm">{texte}</p>
    </div>
  );
}
