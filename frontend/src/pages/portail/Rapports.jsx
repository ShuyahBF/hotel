// Rapports de gestion : choix d'un rapport (cartes), filtres de période, génération, résumé, tableaux triables, impression et export CSV.
import React, { useEffect, useState } from "react";
import { BarChart3, BedDouble, Building2, CalendarDays, FileSpreadsheet, Landmark, Printer, Receipt, Scale, ShieldCheck, Sparkles, Play } from "lucide-react";
import { get } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { avecAvis } from "../../lib/avis";
import { aujourdhui } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import ImpressionRapport from "../../components/rapports/ImpressionRapport";
import { colonnesSection, formater, lignesSection, telechargerCsv } from "../../components/rapports/outils";

// Pictogramme par rapport
const ICONES = { journalier: CalendarDays, occupation: BedDouble, revenus: Receipt, encaissements: Landmark, balance_agee: Scale, entreprises: Building2, prestations: Sparkles, registre_police: ShieldCheck };

export default function Rapports() {
  const { user } = useAuth();
  const [catalogue, setCatalogue] = useState(null);
  const [erreur, setErreur] = useState("");
  const [choix, setChoix] = useState(null);
  const [du, setDu] = useState(`${aujourdhui().slice(0, 8)}01`); // début du mois en cours
  const [au, setAu] = useState(aujourdhui());
  const [jour, setJour] = useState(aujourdhui());
  const [rapport, setRapport] = useState(null);
  const [enCours, setEnCours] = useState(false);

  // Catalogue des rapports accessibles au rôle
  const chargerCatalogue = () => get("/rapports").then((c) => { setCatalogue(c); return c.length; }).catch((e) => { setErreur(e.message); return 0; });
  useEffect(() => { chargerCatalogue(); }, []);

  // Paramètres d'appel selon le type de période du rapport choisi
  const params = () => (choix?.periode === "jour" ? { jour } : choix?.periode === "periode" ? { du, au } : {});

  // Génère le rapport choisi (toast « en cours » puis résultat) ; retourne le nombre de lignes
  const generer = async () => {
    setEnCours(true);
    try {
      const r = await avecAvis(`Génération du rapport « ${choix.titre} » en cours…`, () => get(`/rapports/${choix.cle}`, params()),
        (x) => `Rapport « ${x.titre} » généré : ${x.sections.reduce((n, s) => n + s.lignes.length, 0)} ligne(s).`);
      setRapport(r);
      return r.sections.reduce((n, s) => n + s.lignes.length, 0);
    } catch (e) { setErreur(e.message); return 0; } finally { setEnCours(false); }
  };

  const choisir = (c) => { setChoix(c); setRapport(null); setErreur(""); };

  return (
    <div>
      <PageEntete icone={BarChart3} couleur="cyan" titre="Rapports" description="Journalier, occupation, revenus, encaissements, créances, prestations et registre de police">
        <BoutonActualiser libelle="Rapports" onActualiser={async () => { const n = await chargerCatalogue(); if (choix) await generer(); return n; }} resultat={(n) => `Rapports actualisés : ${n} rapport(s) disponible(s).`} />
      </PageEntete>
      {erreur && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p>}
      {!catalogue ? <Chargement /> : (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {catalogue.map((c) => {
            const Ic = ICONES[c.cle] || BarChart3;
            const actif = choix?.cle === c.cle;
            return (
              <button key={c.cle} type="button" onClick={() => choisir(c)} aria-pressed={actif}
                className={`rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-brand ${actif ? "border-brand ring-2 ring-brand/30" : ""}`}>
                <span className="flex items-center gap-2 font-display text-sm font-semibold text-nuit"><Ic className="h-4 w-4 text-brand" />{c.titre}</span>
                <span className="mt-1 block text-xs text-slate-500">{c.description}</span>
              </button>
            );
          })}
        </div>
      )}
      {choix && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border bg-white p-3">
          {choix.periode === "jour" && <Champ label="Jour"><Entree type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>}
          {choix.periode === "periode" && <>
            <Champ label="Du"><Entree type="date" value={du} max={au} onChange={(e) => setDu(e.target.value)} /></Champ>
            <Champ label="Au"><Entree type="date" value={au} min={du} onChange={(e) => setAu(e.target.value)} /></Champ>
          </>}
          <BoutonPrincipal icone={Play} disabled={enCours} onClick={generer}>Générer</BoutonPrincipal>
          {rapport && <>
            <BoutonPrincipal couleur="clair" icone={Printer} onClick={() => window.print()}>Imprimer</BoutonPrincipal>
            <BoutonPrincipal couleur="clair" icone={FileSpreadsheet} onClick={() => avecAvis("Export CSV en cours…", () => telechargerCsv(choix.cle, params()), "Fichier CSV téléchargé.").catch(() => {})}>Exporter CSV</BoutonPrincipal>
          </>}
        </div>
      )}
      {enCours && !rapport && <Chargement />}
      {rapport && (
        <div>
          <h2 className="font-display text-lg font-semibold text-nuit">{rapport.titre} <span className="text-sm font-normal text-slate-500">· {rapport.periode}</span></h2>
          <div className="my-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {rapport.resume.map((r) => (
              <div key={r.libelle} className="rounded-xl border bg-white p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{r.libelle}</p><p className="font-display text-xl font-bold text-nuit">{formater(r.valeur, r.type)}</p></div>
            ))}
          </div>
          {rapport.sections.map((s) => (
            <section key={s.titre} className="mb-5">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">{s.titre}</h3>
              <DataTable colonnes={colonnesSection(s)} lignes={lignesSection(s)} vide="Aucune donnée sur cette période." />
            </section>
          ))}
          <ImpressionRapport rapport={rapport} hotel={user?.hotel} />
        </div>
      )}
    </div>
  );
}
