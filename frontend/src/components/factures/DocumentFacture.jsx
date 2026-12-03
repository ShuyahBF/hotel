// Document de facture / proforma en 4 formats : A4, A5, ticket de caisse 80 mm et ticket 58 mm.
// Affiché dans l'aperçu ET recopié (portail dans <body>) pour l'impression : à l'impression, tout le site est masqué sauf ce document.
// Les TAXES sont comprises dans le montant net : elles sont détaillées (une ligne par taxe) puis le NET À PAYER reste inchangé.
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dateFr, fcfa, nombre } from "../../lib/format";
import { MODES_PAIEMENT } from "../../lib/constantes";
import { detailTaxe } from "../../lib/taxes";

// Formats disponibles : feuille ou ticket ; `page` = règle @page à l'impression ; `largeur` en mm pour les tickets
export const FORMATS = {
  A4: { libelle: "A4", ticket: false, page: "A4", marge: "12mm" },
  A5: { libelle: "A5", ticket: false, page: "A5", marge: "8mm" },
  ticket80: { libelle: "Ticket de caisse 80 mm", ticket: true, largeur: 80, marge: "3mm", police: 11 },
  ticket58: { libelle: "Ticket de caisse 58 mm", ticket: true, largeur: 58, marge: "2mm", police: 10 },
};
export const OPTIONS_FORMAT = Object.entries(FORMATS).map(([valeur, v]) => ({ valeur, libelle: v.libelle }));

// Lignes de règlement réussies
const reglements = (f) => (f.paiements || []).filter((p) => p.statut === "reussi");

// ---------------------------------------------------------------- feuille (A4 / A5)
function Feuille({ f, format }) {
  const a5 = format === "A5";
  const proforma = f.type === "proforma";
  const h = f.hotel || {};
  const txt = a5 ? "text-[11px]" : "text-[13px]";
  const cell = a5 ? "p-1" : "p-2";
  const legal = [h.hotel_ifu && `IFU : ${h.hotel_ifu}`, h.hotel_rccm && `RCCM : ${h.hotel_rccm}`].filter(Boolean).join(" · ");
  return (
    <div className={`mx-auto w-full bg-white ${a5 ? "max-w-[559px] p-4" : "max-w-[794px] p-6 sm:p-8"} ${txt} text-slate-900`}>
      <div className="flex items-start justify-between gap-4 border-b-2 border-nuit pb-3">
        <div>
          <p className={`font-display font-bold text-nuit ${a5 ? "text-base" : "text-xl"}`}>{h.hotel_nom}</p><p>{h.hotel_adresse}</p><p>{h.hotel_telephone} · {h.hotel_email}</p>
          {legal && <p className="text-slate-600">{legal}</p>}
        </div>
        <div className="text-right"><p className={`font-display font-bold uppercase text-brand ${a5 ? "text-xl" : "text-2xl"}`}>{proforma ? "Proforma" : "Facture"}</p><p className="font-mono font-semibold">{f.numero}</p><p>Date : {dateFr(f.date_emission)}</p></div>
      </div>
      <div className={`rounded-lg bg-slate-50 ${a5 ? "my-2 p-2" : "my-4 p-3"}`}>
        <p className="text-[10px] font-semibold uppercase text-slate-500">Facturé à</p>
        {/* Facture d'entreprise : l'entreprise est facturée, le client du séjour est indiqué dessous */}
        {f.entreprise && <p className="font-semibold">{f.entreprise}</p>}
        <p className={f.entreprise ? "text-slate-600" : "font-semibold"}>{f.entreprise ? "Client hébergé : " : ""}{f.client} <span className="font-normal text-slate-500">({f.client_code})</span></p>
        {f.client_detail?.entreprise && <p>{f.client_detail.entreprise}</p>}
        {f.client_detail?.adresse && <p>{f.client_detail.adresse}</p>}
        {(f.client_detail?.telephone || f.client_detail?.email) && <p>{[f.client_detail.telephone, f.client_detail.email].filter(Boolean).join(" · ")}</p>}
      </div>
      <table className={`w-full border-collapse ${a5 ? "text-[10px]" : "text-[12px]"}`}>
        <thead><tr className="bg-nuit text-white"><th className={`${cell} text-left`}>Désignation</th><th className={`${cell} text-right`}>Qté</th><th className={`${cell} text-right`}>Prix unit.</th><th className={`${cell} text-right`}>Total</th></tr></thead>
        <tbody>{(f.lignes || []).map((l, i) => (
          <tr key={i} className="border-b"><td className={cell}>{l.libelle}</td><td className={`${cell} text-right tabular-nums`}>{l.quantite}</td><td className={`${cell} text-right tabular-nums`}>{nombre(l.pu)}</td><td className={`${cell} text-right tabular-nums`}>{nombre(l.quantite * l.pu)}</td></tr>
        ))}</tbody>
      </table>
      {/* Totaux : sous-total, remise, net hors taxes, une ligne par taxe, total des taxes, NET À PAYER (taxes comprises) */}
      <div className={`ml-auto mt-3 w-full space-y-1 ${a5 ? "max-w-[290px]" : "max-w-sm"}`}>
        <Ligne l="Sous-total" v={fcfa(f.sous_total)} />
        {f.remise > 0 && <Ligne l="Remise" v={`− ${fcfa(f.remise)}`} />}
        <Ligne l="Montant net hors taxes" v={fcfa(f.total_ht)} gras />
        {(f.taxes || []).map((t, i) => <Ligne key={i} l={<>{t.nom}<span className="block text-[10px] font-normal text-slate-500">{detailTaxe(t, nombre)}</span></>} v={fcfa(t.montant)} />)}
        {(f.taxes || []).length > 0 && <Ligne l="Total des taxes" v={fcfa(f.total_taxes)} gras />}
        <Ligne l="NET À PAYER (taxes comprises)" v={fcfa(f.total_ttc)} fort />
        {!proforma && <Ligne l="Déjà payé" v={fcfa(f.paye)} />}
        {!proforma && <Ligne l="Reste à payer" v={fcfa(f.solde)} fort />}
      </div>
      <p className="mt-1 text-right text-[10px] italic text-slate-500">Taxes comprises dans le montant net.</p>
      {!proforma && reglements(f).length > 0 && (
        <div className="mt-3 text-[11px] text-slate-600"><p className="font-semibold">Règlements :</p>{reglements(f).map((p) => <p key={p.id}>{dateFr(p.cree_le)} — {MODES_PAIEMENT[p.mode] || p.mode} — {fcfa(p.montant)}</p>)}</div>
      )}
      {proforma && <p className="mt-4 rounded border border-violet-300 bg-violet-50 p-2 text-center font-semibold text-violet-900">Proforma — ne vaut pas facture</p>}
      {f.notes && <p className="mt-3 whitespace-pre-line">{f.notes}</p>}
      <p className="mt-5 border-t pt-2 text-center text-[11px] text-slate-500">{h.facture_pied} Montants en {h.devise || "FCFA"}. Document établi par {f.emis_par || "l'hôtel"}.</p>
    </div>
  );
}
const Ligne = ({ l, v, fort, gras }) => <div className={`flex justify-between gap-2 ${fort ? "border-t-2 border-nuit pt-1 text-sm font-bold text-nuit" : gras ? "font-semibold" : ""}`}><span>{l}</span><span className="whitespace-nowrap tabular-nums">{v}</span></div>;

// ---------------------------------------------------------------- ticket de caisse (80 mm / 58 mm)
// Une colonne, police compacte, séparateurs en pointillés, pas de logo ni de bordures ; chaque article sur deux lignes.
function Ticket({ f, format }) {
  const fm = FORMATS[format];
  const proforma = f.type === "proforma";
  const h = f.hotel || {};
  const sep = <div className="my-1 border-t border-dashed border-black" />;
  const L = ({ g, d, fort }) => <div className={`flex justify-between gap-1 ${fort ? "font-bold" : ""}`}><span>{g}</span><span className="whitespace-nowrap tabular-nums">{d}</span></div>;
  return (
    <div className="bg-white font-mono text-black" style={{ width: `${fm.largeur - 2 * parseInt(fm.marge, 10)}mm`, fontSize: fm.police, lineHeight: 1.35 }}>
      <p className="text-center font-bold uppercase">{h.hotel_nom}</p>
      <p className="text-center">{h.hotel_adresse}</p>
      <p className="text-center">{h.hotel_telephone}</p>
      {h.hotel_ifu && <p className="text-center">IFU {h.hotel_ifu}</p>}
      {h.hotel_rccm && <p className="text-center">RCCM {h.hotel_rccm}</p>}
      {sep}
      <p className="text-center font-bold uppercase">{proforma ? "Proforma" : "Facture"} {f.numero}</p>
      <p className="text-center">{dateFr(f.date_emission)}</p>
      {f.entreprise && <p>Facturé à : {f.entreprise}</p>}
      <p>{f.entreprise ? "Client hébergé" : "Client"} : {f.client}</p>
      {sep}
      {(f.lignes || []).map((l, i) => (
        <div key={i} className="mb-1"><p className="break-words">{l.libelle}</p><L g={`${l.quantite} × ${nombre(l.pu)}`} d={nombre(l.quantite * l.pu)} /></div>
      ))}
      {sep}
      <L g="Sous-total" d={nombre(f.sous_total)} />
      {f.remise > 0 && <L g="Remise" d={`-${nombre(f.remise)}`} />}
      <L g="Net hors taxes" d={nombre(f.total_ht)} />
      {(f.taxes || []).map((t, i) => <div key={i}><L g={t.nom} d={nombre(t.montant)} /><p className="text-[0.85em]">  {detailTaxe(t, nombre)}</p></div>)}
      {(f.taxes || []).length > 0 && <L g="Total taxes" d={nombre(f.total_taxes)} />}
      {sep}
      <L g="NET À PAYER" d={`${nombre(f.total_ttc)} ${h.devise || "FCFA"}`} fort />
      <p className="text-center text-[0.85em]">(taxes comprises)</p>
      {!proforma && <><L g="Payé" d={nombre(f.paye)} /><L g="Reste à payer" d={nombre(f.solde)} fort /></>}
      {!proforma && reglements(f).map((p) => <p key={p.id} className="text-[0.85em]">{dateFr(p.cree_le)} {MODES_PAIEMENT[p.mode] || p.mode} {nombre(p.montant)}</p>)}
      {proforma && <p className="mt-1 text-center font-bold">Ne vaut pas facture</p>}
      {sep}
      <p className="text-center text-[0.85em]">{h.facture_pied}</p>
      <p className="text-center text-[0.85em]">Établi par {f.emis_par || "l'hôtel"}</p>
    </div>
  );
}

// Document affiché à l'écran (aperçu) : les tickets sont centrés dans une colonne étroite sur fond gris
export function Document({ f, format = "A4" }) {
  if (FORMATS[format]?.ticket) {
    const fm = FORMATS[format];
    return <div className="mx-auto bg-white shadow" style={{ width: `${fm.largeur}mm`, padding: fm.marge }}><Ticket f={f} format={format} /></div>;
  }
  return <Feuille f={f} format={format} />;
}

// Copie réservée à l'impression : placée hors de #root (portail dans <body>), visible seulement à l'impression.
// La règle @page n'existe QUE tant que l'aperçu est ouvert et suit le format choisi (A4, A5 ou largeur du ticket).
// Ticket : la hauteur de page est mesurée sur une copie invisible pour que le papier ne soit pas coupé ni trop long.
export function ZoneImpression({ f, format = "A4" }) {
  const fm = FORMATS[format] || FORMATS.A4;
  const mesure = useRef(null);
  const [hauteur, setHauteur] = useState(0); // en mm
  useLayoutEffect(() => {
    if (fm.ticket && mesure.current) setHauteur(Math.ceil((mesure.current.offsetHeight * 25.4) / 96) + 8);
  }, [f, format, fm.ticket]);
  const taille = fm.ticket ? `${fm.largeur}mm ${Math.max(hauteur, 60)}mm` : fm.page;
  return createPortal(
    <>
      <div id="zone-impression" className="print-only">
        <style>{`@media print { #root { display: none !important; } #zone-impression { display: block !important; } @page { size: ${taille}; margin: ${fm.marge}; } }`}</style>
        {fm.ticket ? <Ticket f={f} format={format} /> : <Document f={f} format={format} />}
      </div>
      {fm.ticket && <div ref={mesure} aria-hidden="true" style={{ position: "absolute", left: -99999, top: 0, visibility: "hidden" }}><Ticket f={f} format={format} /></div>}
    </>, document.body);
}
