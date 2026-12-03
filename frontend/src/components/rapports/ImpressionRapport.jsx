// Copie d'un rapport réservée à l'impression (A4) : placée hors de #root, visible seulement à l'impression.
// En-tête : nom de l'hôtel, titre du rapport, période ; tableaux sobres avec totaux.
import React from "react";
import { createPortal } from "react-dom";
import { formater } from "./outils";

export default function ImpressionRapport({ rapport, hotel }) {
  return createPortal(
    <div id="zone-impression" className="print-only">
      <style>{"@media print { #root { display: none !important; } #zone-impression { display: block !important; } @page { size: A4; margin: 12mm; } }"}</style>
      <div className="text-[12px] text-slate-900">
        <div className="border-b-2 border-slate-800 pb-2">
          <p className="text-lg font-bold">{hotel || "Hôtel"}</p>
          <p className="text-base font-semibold">{rapport.titre}</p>
          <p className="text-xs text-slate-600">Période : {rapport.periode} · Édité le {new Date().toLocaleString("fr-FR")}</p>
        </div>
        <div className="my-3 flex flex-wrap gap-4">
          {rapport.resume.map((r) => <p key={r.libelle}><span className="text-slate-600">{r.libelle} : </span><b>{formater(r.valeur, r.type)}</b></p>)}
        </div>
        {rapport.sections.map((s) => (
          <div key={s.titre} className="mb-4 break-inside-avoid">
            <p className="mb-1 font-semibold">{s.titre}</p>
            <table className="w-full border-collapse text-[11px]">
              <thead><tr>{s.colonnes.map((c) => <th key={c.libelle} className={`border border-slate-400 bg-slate-100 p-1 ${c.type === "texte" ? "text-left" : "text-right"}`}>{c.libelle}</th>)}</tr></thead>
              <tbody>{s.lignes.map((l, i) => <tr key={i}>{l.map((v, j) => <td key={j} className={`border border-slate-300 p-1 ${s.colonnes[j].type === "texte" ? "" : "text-right"}`}>{formater(v, s.colonnes[j].type)}</td>)}</tr>)}</tbody>
              {s.totaux && <tfoot><tr>{s.totaux.map((v, j) => <td key={j} className={`border border-slate-400 bg-slate-50 p-1 font-bold ${s.colonnes[j].type === "texte" ? "" : "text-right"}`}>{j === 0 && v === "Total" ? v : formater(v, s.colonnes[j].type)}</td>)}</tr></tfoot>}
            </table>
          </div>
        ))}
      </div>
    </div>, document.body);
}
