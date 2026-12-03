// Factures et proforma : liste par onglets, création, aperçu (A4, A5, ticket 80 / 58 mm) + impression, transformation en facture, encaissement, annulation.
import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Ban, CreditCard, Eye, FilePlus2, FileText, Pencil, Plus, Printer, Receipt, Search } from "lucide-react";
import PageEntete from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Modal from "../../components/Modal";
import Chargement from "../../components/Chargement";
import { Champ, Entree, Liste, ZoneTexte } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import CreerFacture from "../../components/factures/CreerFacture";
import { Document, OPTIONS_FORMAT, FORMATS, ZoneImpression } from "../../components/factures/DocumentFacture";
import EncaisserModal from "../../components/paiements/EncaisserModal";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { dateFr, fcfa } from "../../lib/format";
import { STATUT_FACTURE } from "../../lib/constantes";
import { useAuth } from "../../lib/auth";

const ONGLETS = [["toutes", "Toutes", {}], ["proforma", "Proforma", { type: "proforma" }], ["factures", "Factures", { type: "facture" }], ["encaisser", "À encaisser", { statut: "emise,partielle" }]];

// Aperçu d'une facture : document au format choisi (A4, A5, ticket), impression, actions en pictogrammes
function Apercu({ id, onFermer, onChange }) {
  const { peut } = useAuth();
  const ecriture = peut("factures", true);
  const [f, setF] = useState(null);
  const [erreur, setErreur] = useState("");
  const [encaisser, setEncaisser] = useState(false);
  const [modifier, setModifier] = useState(false);
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState("");
  // Format d'impression : le dernier choix de CE navigateur, sinon le format par défaut réglé dans les Paramètres
  const [formatChoisi, setFormatChoisi] = useState(() => { try { const v = localStorage.getItem("hotel_format_impression"); return FORMATS[v] ? v : null; } catch { return null; } });
  const changerFormat = (v) => { setFormatChoisi(v); try { localStorage.setItem("hotel_format_impression", v); } catch { /* stockage indisponible */ } };
  const charger = useCallback(() => get(`/factures/${id}`).then(setF).catch((e) => setErreur(e.message)), [id]);
  useEffect(() => { charger(); }, [charger]);
  const apres = () => { charger(); onChange?.(); };

  if (erreur) return <Modal titre="Facture" icone={Receipt} onFermer={onFermer}><p className="text-rose-700">{erreur}</p></Modal>;
  if (!f) return <Modal titre="Facture" icone={Receipt} taille="apercu" onFermer={onFermer}><Chargement /></Modal>;
  const ouverte = f.statut !== "annulee";
  const format = formatChoisi || (FORMATS[f.format_impression] ? f.format_impression : "A4");
  const emettre = () => avecAvis("Émission de la facture en cours…", () => post(`/factures/${id}/emettre`), (x) => `Facture ${x.numero} émise.`).then(apres).catch(() => {});
  const confirmerAnnulation = () => avecAvis("Annulation en cours…", () => post(`/factures/${id}/annuler`, { motif }), "Document annulé.").then(() => { setAnnuler(false); apres(); }).catch(() => {});
  return (
    <Modal titre={`${f.type === "proforma" ? "Proforma" : "Facture"} ${f.numero}`} sousTitre={f.client} icone={Receipt} couleur="violet" taille="apercu" onFermer={onFermer}
      pied={<div className="flex gap-2 boutons-distincts">
        <BoutonIcone icone={Printer} couleur="gris" titre="Imprimer" onClick={() => window.print()} />
        {ecriture && ouverte && f.type === "proforma" && <BoutonIcone icone={FilePlus2} couleur="vert" titre="Transformer en facture" onClick={emettre} />}
        {ecriture && ouverte && f.type === "facture" && f.solde > 0 && <BoutonIcone icone={CreditCard} couleur="vert" titre="Encaisser" onClick={() => setEncaisser(true)} />}
        {ecriture && ouverte && !(f.type === "facture" && f.paye > 0) && <BoutonIcone icone={Pencil} couleur="bleu" titre="Modifier les lignes" onClick={() => setModifier(true)} />}
        {ecriture && ouverte && <BoutonIcone icone={Ban} couleur="rouge" titre="Annuler" onClick={() => setAnnuler(true)} />}
      </div>}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <Etat table={STATUT_FACTURE} valeur={f.statut} />
        <div className="w-60"><Champ label="Format d'impression"><Liste icone={Printer} value={format} onChange={(e) => changerFormat(e.target.value)} options={OPTIONS_FORMAT} /></Champ></div>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-slate-200 p-2"><Document f={f} format={format} /></div>
      <ZoneImpression f={f} format={format} />
      {encaisser && <EncaisserModal facture={{ id: f.id, numero: f.numero, solde: f.solde }} onFermer={() => setEncaisser(false)} onFait={() => { setEncaisser(false); apres(); }} />}
      {modifier && <CreerFacture facture={f} onFermer={() => setModifier(false)} onFait={() => { setModifier(false); apres(); }} />}
      {annuler && (
        <Modal titre="Annuler ce document" sousTitre={f.numero} icone={Ban} couleur="rouge" onFermer={() => setAnnuler(false)}
          pied={<><BoutonPrincipal couleur="clair" onClick={() => setAnnuler(false)}>Retour</BoutonPrincipal><BoutonPrincipal couleur="rouge" onClick={confirmerAnnulation}>Annuler le document</BoutonPrincipal></>}>
          <Champ label="Motif (tracé dans le journal)"><ZoneTexte value={motif} onChange={(e) => setMotif(e.target.value)} /></Champ>
        </Modal>
      )}
    </Modal>
  );
}

export default function Factures() {
  const { peut } = useAuth();
  const [params, setParams] = useSearchParams();
  const [onglet, setOnglet] = useState("toutes");
  const [filtres, setFiltres] = useState({ statut: "", q: "", du: "", au: "" });
  const [lignes, setLignes] = useState(null);
  const [erreur, setErreur] = useState("");
  const [ouvert, setOuvert] = useState(params.get("ouvrir") ? Number(params.get("ouvrir")) : null);
  const [creer, setCreer] = useState(false);
  const [encaisser, setEncaisser] = useState(null);

  const base = ONGLETS.find((o) => o[0] === onglet)[2];
  const charger = useCallback(() => get("/factures", { ...base, ...(base.statut ? {} : { statut: filtres.statut }), q: filtres.q, du: filtres.du, au: filtres.au }).then((l) => { setLignes(l); setErreur(""); return l.length; }).catch((e) => { setErreur(e.message); throw e; }), [base, filtres]);
  useEffect(() => { const t = setTimeout(() => charger().catch(() => {}), 350); return () => clearTimeout(t); }, [charger]);
  const maj = (k, v) => setFiltres((x) => ({ ...x, [k]: v }));
  const fermer = () => { setOuvert(null); if (params.get("ouvrir")) setParams({}, { replace: true }); };

  const colonnes = [
    { cle: "numero", titre: "Numéro", classe: "font-mono text-sky-700" },
    { cle: "date_emission", titre: "Date", type: "date", rendu: (f) => dateFr(f.date_emission) },
    { cle: "client", titre: "Client" },
    { cle: "entreprise", titre: "Entreprise" },
    { cle: "type", titre: "Type", valeur: (f) => (f.type === "proforma" ? "Proforma" : "Facture") },
    { cle: "statut", titre: "Statut", valeur: (f) => STATUT_FACTURE[f.statut]?.libelle, rendu: (f) => <Etat table={STATUT_FACTURE} valeur={f.statut} /> },
    { cle: "total_ttc", titre: "Net à payer", type: "montant", total: true, rendu: (f) => fcfa(f.total_ttc) },
    { cle: "total_taxes", titre: "Dont taxes", type: "montant", total: true, rendu: (f) => fcfa(f.total_taxes) },
    { cle: "paye", titre: "Payé", type: "montant", total: true, classe: "text-emerald-700", rendu: (f) => fcfa(f.paye) },
    { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (f) => <span className={f.solde > 0 ? "font-semibold text-rose-700" : "text-slate-500"}>{fcfa(f.solde)}</span> },
    { cle: "act", titre: "Actions", actions: true, rendu: (f) => (
      <div className="flex gap-1.5">
        <BoutonIcone icone={Eye} couleur="bleu" titre={`Ouvrir ${f.numero}`} onClick={() => setOuvert(f.id)} />
        {peut("factures", true) && f.type === "facture" && f.solde > 0 && f.statut !== "annulee" && <BoutonIcone icone={CreditCard} couleur="vert" titre="Encaisser" onClick={() => setEncaisser(f)} />}
      </div>) },
  ];

  return (
    <div>
      <PageEntete icone={Receipt} couleur="violet" titre="Factures Et Proforma" description="Devis, factures, impression et suivi des règlements">
        {peut("factures", true) && <BoutonPrincipal icone={Plus} onClick={() => setCreer(true)}>Nouveau document</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 flex rounded-t-xl border-b bg-slate-50" role="tablist">
        {ONGLETS.map(([id, libelle]) => (
          <button key={id} role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)} className={`flex-1 py-2.5 text-sm font-medium sm:flex-none sm:px-6 ${onglet === id ? "border-b-2 border-brand bg-white text-brand" : "text-slate-600 hover:bg-slate-100"}`}>{libelle}</button>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
        <div className="col-span-2"><Entree icone={Search} value={filtres.q} onChange={(e) => maj("q", e.target.value)} placeholder="Numéro, client…" aria-label="Recherche" /></div>
        <Liste value={filtres.statut} disabled={!!base.statut} onChange={(e) => maj("statut", e.target.value)} vide="Tous les statuts" options={Object.entries(STATUT_FACTURE).map(([valeur, v]) => ({ valeur, libelle: v.libelle }))} aria-label="Statut" />
        <Entree type="date" value={filtres.du} onChange={(e) => maj("du", e.target.value)} aria-label="Du" title="Du" />
        <div className="flex gap-2"><div className="flex-1"><Entree type="date" value={filtres.au} onChange={(e) => maj("au", e.target.value)} aria-label="Au" title="Au" /></div>
          <BoutonActualiser libelle="Factures" onActualiser={charger} resultat={(n) => `Factures actualisées : ${n} document(s).`} /></div>
      </div>
      {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
      {lignes === null ? <Chargement /> : <DataTable colonnes={colonnes} lignes={lignes} selection={ouvert} onLigne={(f) => setOuvert(f.id)} vide="Aucun document ne correspond à ces filtres." />}
      {ouvert && <Apercu id={ouvert} onFermer={fermer} onChange={() => charger().catch(() => {})} />}
      {creer && <CreerFacture onFermer={() => setCreer(false)} onFait={(f) => { setCreer(false); charger().catch(() => {}); setOuvert(f.id); }} />}
      {encaisser && <EncaisserModal facture={{ id: encaisser.id, numero: encaisser.numero, solde: encaisser.solde }} onFermer={() => setEncaisser(null)} onFait={() => { setEncaisser(null); charger().catch(() => {}); }} />}
    </div>
  );
}
