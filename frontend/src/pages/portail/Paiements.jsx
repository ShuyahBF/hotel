// Caisse et paiements : liste des encaissements (période, mode, source), clôture de caisse du jour, encaissement, remboursement.
import React, { useCallback, useEffect, useState } from "react";
import { Banknote, CreditCard, Plus, Undo2, Wallet } from "lucide-react";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Chargement from "../../components/Chargement";
import { Champ, Entree, Liste } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import EncaisserModal from "../../components/paiements/EncaisserModal";
import Confirmer from "../../components/paiements/Confirmer";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { aujourdhui, ajouterJours, dateHeureLocale, fcfa } from "../../lib/format";
import { MODES_PAIEMENT } from "../../lib/constantes";
import { useAuth } from "../../lib/auth";

// États d'un paiement (texte + pictogramme + couleur)
const STATUT_PAIEMENT = {
  reussi: { libelle: "Réussi", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  rembourse: { libelle: "Remboursé", classe: "bg-orange-100 text-orange-900 ring-orange-300", icone: "Undo2" },
  echoue: { libelle: "Échoué", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};

export default function Paiements() {
  const { user, peut } = useAuth();
  const ecriture = peut("paiements", true);
  const peutRembourser = ["super_admin", "admin", "gerant", "caissier"].includes(user.role);
  const [f, setF] = useState({ du: ajouterJours(aujourdhui(), -30), au: aujourdhui(), mode: "", source: "" });
  const [lignes, setLignes] = useState(null);
  const [caisse, setCaisse] = useState(null);
  const [jourCaisse, setJourCaisse] = useState(aujourdhui());
  const [erreur, setErreur] = useState("");
  const [encaisser, setEncaisser] = useState(false);
  const [rembourser, setRembourser] = useState(null);

  const charger = useCallback(() => Promise.all([get("/paiements", f), get("/paiements/caisse", { jour: jourCaisse })]).then(([l, c]) => { setLignes(l); setCaisse(c); setErreur(""); return l.length; }).catch((e) => { setErreur(e.message); throw e; }), [f, jourCaisse]);
  useEffect(() => { charger().catch(() => {}); }, [charger]);
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const confirmerRemboursement = () => avecAvis("Remboursement en cours…", () => post(`/paiements/${rembourser.id}/rembourser`), "Paiement marqué comme remboursé.").then(() => { setRembourser(null); charger().catch(() => {}); }).catch(() => setRembourser(null));

  const colonnes = [
    { cle: "cree_le", titre: "Date et heure", type: "date", rendu: (p) => dateHeureLocale(p.cree_le) },
    { cle: "document", titre: "Facture / séjour", valeur: (p) => p.facture || p.reservation, rendu: (p) => <span className="font-mono text-sky-700">{p.facture || p.reservation || "—"}</span> },
    { cle: "mode", titre: "Mode", valeur: (p) => MODES_PAIEMENT[p.mode] || p.mode },
    { cle: "source", titre: "Source", valeur: (p) => (p.source === "en_ligne" ? "En ligne" : "Caisse") },
    { cle: "encaisse_par", titre: "Encaissé par", rendu: (p) => p.encaisse_par || "En ligne (site)" },
    { cle: "reference", titre: "Référence" },
    // Le total compte seulement les paiements réussis (valeur), l'affichage garde le montant d'origine
    { cle: "montant", titre: "Montant", type: "montant", total: true, valeur: (p) => (p.statut === "reussi" ? p.montant : 0), rendu: (p) => <span className={p.statut === "reussi" ? "" : "text-slate-400 line-through"}>{fcfa(p.montant)}</span> },
    { cle: "statut", titre: "Statut", valeur: (p) => STATUT_PAIEMENT[p.statut]?.libelle, rendu: (p) => <Etat table={STATUT_PAIEMENT} valeur={p.statut} /> },
    { cle: "act", titre: "Actions", actions: true, rendu: (p) => ecriture && peutRembourser && p.statut === "reussi" ? <BoutonIcone icone={Undo2} couleur="orange" titre="Rembourser" onClick={() => setRembourser(p)} /> : null },
  ];

  return (
    <div>
      <PageEntete icone={Wallet} couleur="vert" titre="Caisse Et Paiements" description="Encaissements, clôture de caisse et remboursements">
        {ecriture && <BoutonPrincipal icone={Plus} couleur="vert" onClick={() => setEncaisser(true)}>Encaisser</BoutonPrincipal>}
      </PageEntete>

      {/* Clôture de caisse d'un jour */}
      <section className="mb-5 rounded-xl border border-l-4 border-emerald-500 bg-white p-3 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-nuit"><Banknote className="h-4 w-4 text-emerald-600" />Clôture de caisse</h2>
          <div className="w-40"><Entree type="date" value={jourCaisse} onChange={(e) => e.target.value && setJourCaisse(e.target.value)} aria-label="Jour de la clôture" /></div>
          <span className="ml-auto font-display text-xl font-bold tabular-nums text-emerald-700">{caisse ? fcfa(caisse.total) : "…"}</span>
        </div>
        {caisse && (caisse.par_mode.length === 0 ? <p className="text-sm text-slate-500">Aucun encaissement ce jour.</p> : (
          <div className="grid gap-3 md:grid-cols-2">
            <div><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Par mode de paiement</p>
              <div className="grid grid-cols-2 gap-2">{caisse.par_mode.map((m) => <Indicateur key={m.mode} icone={CreditCard} couleur="vert" valeur={fcfa(m.total)} libelle={`${m.libelle} (${m.nombre})`} />)}</div></div>
            <div><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Par agent</p>
              <ul className="space-y-1 text-sm">{caisse.par_agent.map((a, i) => <li key={i} className="flex justify-between rounded-lg bg-slate-50 px-3 py-1.5"><span>{a.agent} <span className="text-slate-400">({a.nombre})</span></span><b className="tabular-nums">{fcfa(a.total)}</b></li>)}</ul></div>
          </div>))}
      </section>

      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Champ label="Du"><Entree type="date" value={f.du} onChange={(e) => maj("du", e.target.value)} /></Champ>
        <Champ label="Au"><Entree type="date" value={f.au} onChange={(e) => maj("au", e.target.value)} /></Champ>
        <Champ label="Mode"><Liste value={f.mode} onChange={(e) => maj("mode", e.target.value)} vide="Tous les modes" options={Object.entries(MODES_PAIEMENT).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
        <Champ label="Source"><Liste value={f.source} onChange={(e) => maj("source", e.target.value)} vide="Toutes" options={[{ valeur: "caisse", libelle: "Caisse (hôtel)" }, { valeur: "en_ligne", libelle: "En ligne (site)" }]} /></Champ>
        <div className="flex items-end"><BoutonActualiser libelle="Paiements" onActualiser={charger} resultat={(n) => `Paiements actualisés : ${n} ligne(s).`} /></div>
      </div>
      {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
      {lignes === null ? <Chargement /> : <DataTable colonnes={colonnes} lignes={lignes} vide="Aucun paiement sur cette période." />}
      {encaisser && <EncaisserModal onFermer={() => setEncaisser(false)} onFait={() => { setEncaisser(false); charger().catch(() => {}); }} />}
      {rembourser && <Confirmer titre="Rembourser ce paiement ?" texte={`Le paiement de ${fcfa(rembourser.montant)} (${MODES_PAIEMENT[rembourser.mode] || rembourser.mode}) sera marqué comme remboursé ; le solde de la facture sera recalculé.`} libelleOk="Rembourser" onOk={confirmerRemboursement} onFermer={() => setRembourser(null)} />}
    </div>
  );
}
