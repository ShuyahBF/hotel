// Carte d'une chambre du catalogue : photo, caractéristiques, commodités, tarifs, disponibilité, actions.
import React from "react";
import { CheckCircle2, Maximize2, Sofa, Users, XCircle, Eye, CalendarPlus } from "lucide-react";
import { Vignette, vuesDe } from "../GalerieChambre";
import Commodites from "../Commodites";
import { fcfa } from "../../lib/format";

export default function CarteChambre({ chambre: c, catalogue, avecDates, unite, onDetails, onReserver }) {
  const complet = avecDates && !c.disponible;
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-lg">
      <button type="button" onClick={onDetails} className="relative block h-48 w-full overflow-hidden bg-slate-200" aria-label={`Voir les détails : ${c.nom}`}>
        <Vignette chambre={c} vue={vuesDe(c)[0]} mini />
        {avecDates && (
          <span className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${c.disponible ? "bg-emerald-500 text-white" : "bg-rose-600 text-white"}`}>
            {c.disponible ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}{c.disponible ? "Disponible" : "Complet"}
          </span>
        )}
        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-nuit"><Sofa className="h-3 w-3" />{c.meuble ? "Meublé" : "Non meublé"}</span>
      </button>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">{c.type === "appartement" ? "Appartement" : "Chambre"} · {c.categorie} · n° {c.numero}</p>
          <h3 className="font-display text-lg font-bold text-nuit">{c.nom}</h3>
        </div>
        <p className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{c.capacite} pers.</span>
          <span className="inline-flex items-center gap-1"><Maximize2 className="h-3.5 w-3.5" />{c.superficie} m²</span>
        </p>
        <Commodites catalogue={catalogue} codes={c.commodites} compact />
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-50 p-2 text-center text-[11px] text-slate-500">
          <span>Nuit<b className="block text-xs text-nuit">{fcfa(c.tarif_nuit)}</b></span>
          <span>Semaine<b className="block text-xs text-nuit">{fcfa(c.tarif_semaine)}</b></span>
          <span>Mois<b className="block text-xs text-nuit">{fcfa(c.tarif_mois)}</b></span>
        </div>
        {avecDates && <p className="text-sm text-slate-700">Votre séjour ({c.periodes} {unite}) : <b className="font-display text-base text-brand-dark">{fcfa(c.prix_sejour)}</b></p>}
        <div className="mt-auto flex gap-2 pt-1">
          <button onClick={onDetails} className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg bg-white text-sm font-semibold text-nuit ring-1 ring-slate-300 hover:bg-slate-50"><Eye className="h-4 w-4" />Détails</button>
          <button onClick={onReserver} disabled={complet} className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg bg-brand text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40"><CalendarPlus className="h-4 w-4" />Réserver</button>
        </div>
      </div>
    </article>
  );
}
