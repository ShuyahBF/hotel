// Tableau unique du site. Applique les règles du propriétaire :
//  - règle 3  : nombres / montants alignés à DROITE (en-tête compris), ligne survolée bleu clair, ligne sélectionnée orange + police bleu nuit ;
//  - règle 19 : TOUTES les colonnes sont triables d'un clic sur l'en-tête (▲ croissant, ▼ décroissant, 3e clic = ordre d'origine),
//               sauf les colonnes d'actions (`actions: true`) ; valeurs vides toujours en dernier ;
//  - règle 24 : plus de 30 lignes → le tableau défile dans son cadre, en-tête figé (classe .tbl-defile) ;
//  - règle 25 : totaux sous les colonnes numériques qui portent `total: true`.
// Colonne : { cle, titre, type: "texte"|"nombre"|"montant"|"date", valeur?(ligne), rendu?(ligne), total?, actions?, classe?, largeur? }
import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useTri } from "../lib/tri";
import { nombre, fcfa } from "../lib/format";
import Vide from "./Vide";

const estNum = (c) => c.type === "nombre" || c.type === "montant";

export default function DataTable({ colonnes, lignes, cleLigne = "id", onLigne, selection, vide = "Aucune ligne à afficher.", sansDefilement = false, libelleTotal = "Total", compact = false }) {
  const { triees, etat, basculer } = useTri(lignes || [], colonnes);
  const defile = !sansDefilement && triees.length > 30;
  const aTotaux = colonnes.some((c) => c.total);
  const total = (c) => triees.reduce((s, l) => s + (Number((c.valeur || ((x) => x[c.cle]))(l)) || 0), 0);
  const py = compact ? "py-1.5" : "py-2.5";

  if (!lignes || lignes.length === 0) return <Vide titre={vide} />;
  return (
    <div className={`rounded-xl border bg-white ${defile ? "tbl-defile defile-fin" : "overflow-x-auto"}`} {...(sansDefilement ? { "data-sans-defilement": true } : {})}>
      <table className="tbl w-full min-w-max text-sm">
        <thead>
          <tr>
            {colonnes.map((c) => {
              const actif = etat.cle === c.cle;
              const Pic = !actif ? ArrowUpDown : etat.sens === "asc" ? ArrowUp : ArrowDown;
              const droite = estNum(c);
              return (
                <th key={c.cle} scope="col" aria-sort={actif ? (etat.sens === "asc" ? "ascending" : "descending") : "none"}
                  className={`border-b bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide ${droite ? "text-right" : "text-left"} ${actif ? "text-amber-600" : "text-slate-500"} ${c.classe || ""}`}
                  style={c.largeur ? { width: c.largeur } : undefined}>
                  {c.actions ? <span className="sr-only">{c.titre || "Actions"}</span> : (
                    <button type="button" onClick={() => basculer(c.cle)} className={`inline-flex items-center gap-1 uppercase ${droite ? "flex-row-reverse" : ""} hover:text-amber-600`} title={`Trier par ${c.titre}`}>
                      {c.titre}<Pic className={`h-3 w-3 ${actif ? "" : "opacity-40"}`} />
                    </button>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {triees.map((l) => {
            const id = l[cleLigne];
            const sel = selection !== undefined && selection === id;
            return (
              <tr key={id} onClick={onLigne ? () => onLigne(l) : undefined} aria-selected={sel || undefined}
                className={`${onLigne ? "cursor-pointer" : ""} ${sel ? "ligne-selectionnee" : ""}`}>
                {colonnes.map((c) => (
                  <td key={c.cle} className={`border-b border-slate-100 bg-white px-3 ${py} ${estNum(c) ? "text-right tabular-nums" : ""} ${c.classe || ""}`}
                    onClick={c.actions ? (e) => e.stopPropagation() : undefined}>
                    {c.rendu ? c.rendu(l) : (c.valeur ? c.valeur(l) : l[c.cle]) ?? "—"}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {aTotaux && (
          <tfoot>
            <tr>
              {colonnes.map((c, i) => (
                <td key={c.cle} className={`border-t-2 border-slate-300 bg-slate-100 px-3 py-2 text-sm font-bold text-nuit ${estNum(c) ? "text-right tabular-nums" : ""}`}>
                  {c.total ? (c.type === "montant" ? fcfa(total(c)) : nombre(total(c))) : i === 0 ? `${libelleTotal} (${triees.length})` : ""}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
