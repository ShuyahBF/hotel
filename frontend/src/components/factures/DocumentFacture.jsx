// Document de facture / proforma au format A4. Affiché dans l'aperçu ET recopié (portail) pour l'impression :
// à l'impression, tout le site est masqué sauf ce document.
import React from "react";
import { createPortal } from "react-dom";
import { dateFr, fcfa, nombre } from "../../lib/format";
import { MODES_PAIEMENT } from "../../lib/constantes";

export function Document({ f }) {
  const proforma = f.type === "proforma";
  const h = f.hotel || {};
  return (
    <div className="mx-auto w-full max-w-[794px] bg-white p-6 text-[13px] text-slate-900 sm:p-8">
      <div className="flex items-start justify-between gap-4 border-b-2 border-nuit pb-3">
        <div><p className="font-display text-xl font-bold text-nuit">{h.hotel_nom}</p><p>{h.hotel_adresse}</p><p>{h.hotel_telephone} · {h.hotel_email}</p></div>
        <div className="text-right"><p className="font-display text-2xl font-bold uppercase text-brand">{proforma ? "Proforma" : "Facture"}</p><p className="font-mono font-semibold">{f.numero}</p><p>Date : {dateFr(f.date_emission)}</p></div>
      </div>
      <div className="my-4 rounded-lg bg-slate-50 p-3">
        <p className="text-[11px] font-semibold uppercase text-slate-500">Facturé à</p>
        <p className="font-semibold">{f.client} <span className="font-normal text-slate-500">({f.client_code})</span></p>
        {f.client_detail?.entreprise && <p>{f.client_detail.entreprise}</p>}
        {f.client_detail?.adresse && <p>{f.client_detail.adresse}</p>}
        {(f.client_detail?.telephone || f.client_detail?.email) && <p>{[f.client_detail.telephone, f.client_detail.email].filter(Boolean).join(" · ")}</p>}
      </div>
      <table className="w-full border-collapse text-[12px]">
        <thead><tr className="bg-nuit text-white"><th className="p-2 text-left">Désignation</th><th className="p-2 text-right">Qté</th><th className="p-2 text-right">Prix unit. TTC</th><th className="p-2 text-right">Total TTC</th></tr></thead>
        <tbody>{(f.lignes || []).map((l, i) => (
          <tr key={i} className="border-b"><td className="p-2">{l.libelle}</td><td className="p-2 text-right tabular-nums">{l.quantite}</td><td className="p-2 text-right tabular-nums">{nombre(l.pu)}</td><td className="p-2 text-right tabular-nums">{nombre(l.quantite * l.pu)}</td></tr>
        ))}</tbody>
      </table>
      <div className="ml-auto mt-3 w-full max-w-xs space-y-1 text-[13px]">
        <Ligne l="Sous-total TTC" v={fcfa(f.sous_total)} />
        {f.remise > 0 && <Ligne l="Remise" v={`− ${fcfa(f.remise)}`} />}
        <Ligne l="Total HT" v={fcfa(f.total_ht)} />
        <Ligne l={`TVA (${f.tva_taux} %)`} v={fcfa(f.tva)} />
        <Ligne l="Total TTC" v={fcfa(f.total_ttc)} fort />
        {!proforma && <Ligne l="Déjà payé" v={fcfa(f.paye)} />}
        {!proforma && <Ligne l="Reste à payer" v={fcfa(f.solde)} fort />}
      </div>
      {!proforma && f.paiements?.length > 0 && (
        <div className="mt-3 text-[11px] text-slate-600"><p className="font-semibold">Règlements :</p>{f.paiements.filter((p) => p.statut === "reussi").map((p) => <p key={p.id}>{dateFr(p.cree_le)} — {MODES_PAIEMENT[p.mode] || p.mode} — {fcfa(p.montant)}</p>)}</div>
      )}
      {proforma && <p className="mt-4 rounded border border-violet-300 bg-violet-50 p-2 text-center font-semibold text-violet-900">Proforma — ne vaut pas facture</p>}
      {f.notes && <p className="mt-3 whitespace-pre-line">{f.notes}</p>}
      <p className="mt-6 border-t pt-2 text-center text-[11px] text-slate-500">Tous les tarifs sont exprimés en {h.devise || "FCFA"}, toutes taxes comprises (TTC). Document établi par {f.emis_par || "l'hôtel"}.</p>
    </div>
  );
}
const Ligne = ({ l, v, fort }) => <div className={`flex justify-between ${fort ? "border-t-2 border-nuit pt-1 text-sm font-bold text-nuit" : ""}`}><span>{l}</span><span className="tabular-nums">{v}</span></div>;

// Copie réservée à l'impression : placée hors de #root (portail dans <body>), visible seulement à l'impression
export function ZoneImpression({ f }) {
  return createPortal(
    <div id="zone-impression" className="print-only">
      <style>{`@media print { #root { display: none !important; } #zone-impression { display: block !important; } @page { size: A4; margin: 12mm; } }`}</style>
      <Document f={f} />
    </div>, document.body);
}
