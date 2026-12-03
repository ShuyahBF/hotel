// Rubrique « Facturation et impression » : taxes comprises dans le montant net (configurables), format d'impression par défaut,
// mentions légales (IFU, RCCM) et pied de facture. Aucune taxe n'est proposée comme « officielle » : c'est à l'hôtel de les saisir.
import React, { useState } from "react";
import { FileText, Hash, Plus, Printer, Receipt, Save, Trash2, Percent } from "lucide-react";
import { put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { fcfa, nombre } from "../../lib/format";
import { calculerTaxes, detailTaxe, TYPES_TAXE } from "../../lib/taxes";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Interrupteur, Liste, Section, ZoneTexte } from "../Champs";
import { OPTIONS_FORMAT } from "../factures/DocumentFacture";

const OPTIONS_TYPE = Object.entries(TYPES_TAXE).map(([valeur, libelle]) => ({ valeur, libelle }));
const TEXTES = ["impression_format", "hotel_ifu", "hotel_rccm", "facture_pied"];

export default function Facturation({ params, ecriture, onEnregistre, onModifie }) {
  const initial = { taxes: params.taxes || [], ...Object.fromEntries(TEXTES.map((k) => [k, params[k] ?? ""])) };
  const [f, setF] = useState(initial);
  const modifie = JSON.stringify(f) !== JSON.stringify(initial);
  const maj = (patch) => { const n = { ...f, ...patch }; setF(n); onModifie?.(JSON.stringify(n) !== JSON.stringify(initial)); };
  const majTaxe = (i, patch) => maj({ taxes: f.taxes.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const ajouter = () => maj({ taxes: [...f.taxes, { code: `t${Date.now() % 100000}`, nom: "", type: "pourcentage", valeur: 0, actif: true }] });
  const retirer = (i) => maj({ taxes: f.taxes.filter((_, j) => j !== i) });

  // Aperçu en direct : séjour de 3 nuits pour 2 personnes à 30 000 FCFA la nuit = 90 000 FCFA nets
  const exemple = calculerTaxes(90000, f.taxes, 3, 2);

  const enregistrer = async () => {
    const corps = { ...f, taxes: f.taxes.map((t) => ({ ...t, nom: (t.nom || "").trim(), valeur: Number(t.valeur) || 0 })) };
    try { const r = await avecAvis("Enregistrement de la facturation en cours…", () => put("/parametres", corps), "Facturation enregistrée."); onEnregistre(r); onModifie?.(false); } catch { /* signalé */ }
  };

  return (
    <div>
      <Section titre="Taxes comprises dans le montant net" icone={Receipt} couleur="orange">
        <p className="mb-3 text-xs text-slate-600">Ces taxes sont DÉDUITES du montant net de la facture : le client paie le même total, mais chaque taxe est détaillée sur la facture (aperçu et impression). Les taxes fixes sont retirées en premier, puis les pourcentages sont calculés sur le reste.</p>
        {f.taxes.length === 0 && <p className="mb-2 text-sm text-slate-500">Aucune taxe : la facture n'affiche que le total.</p>}
        <div className="space-y-2">
          {f.taxes.map((t, i) => (
            <div key={t.code || i} className="grid items-end gap-2 rounded-lg border bg-white p-2 sm:grid-cols-[1.4fr_1.6fr_0.7fr_auto_auto]">
              <Champ label="Nom de la taxe"><Entree icone={FileText} value={t.nom} disabled={!ecriture} placeholder="Taxe de développement touristique" onChange={(e) => majTaxe(i, { nom: e.target.value })} /></Champ>
              <Champ label="Mode de calcul"><Liste icone={Percent} value={t.type} disabled={!ecriture} options={OPTIONS_TYPE} onChange={(e) => majTaxe(i, { type: e.target.value })} /></Champ>
              <Champ label={t.type === "pourcentage" ? "Taux (%)" : "Montant (FCFA)"}><Entree icone={Hash} type="number" min="0" value={t.valeur} disabled={!ecriture} onChange={(e) => majTaxe(i, { valeur: e.target.value })} /></Champ>
              <div className="pb-2"><Interrupteur checked={t.actif} onChange={(v) => ecriture && majTaxe(i, { actif: v })} label="Active" /></div>
              {ecriture && <BoutonIcone icone={Trash2} titre="Supprimer cette taxe" couleur="rouge" onClick={() => retirer(i)} />}
            </div>
          ))}
        </div>
        {ecriture && f.taxes.length < 8 && <div className="mt-2"><button type="button" onClick={ajouter} className="inline-flex items-center gap-1 rounded-lg border border-dashed border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand/5"><Plus className="h-4 w-4" />Ajouter une taxe</button></div>}
        <div className="mt-3 rounded-lg bg-white p-3 text-sm">
          <p className="mb-1 font-semibold text-nuit">Exemple : 3 nuits, 2 personnes, net à payer {fcfa(90000)}</p>
          <p>Montant net hors taxes : <b>{fcfa(exemple.hors_taxes)}</b></p>
          {exemple.taxes.map((t, i) => <p key={i}>{t.nom || "(sans nom)"} : <b>{fcfa(t.montant)}</b> <span className="text-xs text-slate-500">{detailTaxe(t, nombre)}</span></p>)}
          <p>Total des taxes : <b>{fcfa(exemple.total_taxes)}</b> — Net à payer (taxes comprises) : <b>{fcfa(90000)}</b></p>
        </div>
      </Section>
      <Section titre="Impression et mentions" icone={Printer}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Champ label="Format d'impression par défaut"><Liste icone={Printer} value={f.impression_format} disabled={!ecriture} options={OPTIONS_FORMAT} onChange={(e) => maj({ impression_format: e.target.value })} /></Champ>
          <Champ label="IFU"><Entree icone={Hash} value={f.hotel_ifu} disabled={!ecriture} onChange={(e) => maj({ hotel_ifu: e.target.value })} /></Champ>
          <Champ label="RCCM"><Entree icone={Hash} value={f.hotel_rccm} disabled={!ecriture} onChange={(e) => maj({ hotel_rccm: e.target.value })} /></Champ>
        </div>
        <div className="mt-3"><Champ label="Pied de facture" aide="Texte affiché en bas de chaque facture."><ZoneTexte value={f.facture_pied} disabled={!ecriture} onChange={(e) => maj({ facture_pied: e.target.value })} /></Champ></div>
      </Section>
      {ecriture && <div className="flex items-center gap-3"><BoutonPrincipal icone={Save} disabled={!modifie} onClick={enregistrer}>Enregistrer</BoutonPrincipal>{modifie && <span className="text-xs font-medium text-amber-700">● Modifié, non enregistré</span>}</div>}
    </div>
  );
}
