// Services de chambre : fiches de prestations (ménage, repassage, inventaire mini-bar, blanchisserie, maintenance…).
// Chaque prestation porte le personnel affecté (déjà anonymisé par le serveur selon le rôle).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Columns3, Eye, ListTodo, Play, Plus, Sparkles, Table2, UserRound } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { fcfa, dateFr } from "../../lib/format";
import { STATUT_SERVICE, TYPES_SERVICE } from "../../lib/constantes";
import { titreMenu } from "../../lib/titreMenu";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Chargement from "../../components/Chargement";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Liste, Entree, Interrupteur } from "../../components/Champs";
import FicheService from "../../components/services/FicheService";
import NouvelleFiche from "../../components/services/NouvelleFiche";
import { useCompteurs } from "../../components/Layout";

export default function Services() {
  const { user, peut } = useAuth();
  const { rafraichir } = useCompteurs();
  const ecriture = peut("services", true);
  const personnelEtage = ["agent_etage", "maintenance"].includes(user.role);
  const [lignes, setLignes] = useState(null);
  const [filtre, setFiltre] = useState({ statut: "", type: "", jour: "", mes: false });
  const [vue, setVue] = useState("tableau");
  const [ouverte, setOuverte] = useState(null);
  const [nouvelle, setNouvelle] = useState(false);
  const [agents, setAgents] = useState([]);

  // Chargement de la liste selon les filtres (les agents d'étage ne reçoivent que leurs prestations)
  const charger = useCallback(async () => {
    const l = await get("/services", { statut: filtre.statut, type: filtre.type, jour: filtre.jour, mes: filtre.mes ? "true" : "" });
    setLignes(l); rafraichir(); return l.length;
  }, [filtre, rafraichir]);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  useEffect(() => { if (peut("personnel")) get("/personnel").then(setAgents).catch(() => {}); }, [peut]);

  // Démarrage / clôture rapides depuis une carte
  const rapide = (s, chemin, ok) => avecAvis("Mise à jour en cours…", () => post(`/services/${s.id}/${chemin}`), ok).then(charger).catch(() => {});
  const aSuivre = (lignes || []).filter((s) => ["a_faire", "en_cours"].includes(s.statut));

  const colonnes = [
    { cle: "date_prevue", titre: "Jour", type: "date", rendu: (s) => dateFr(s.date_prevue) },
    { cle: "chambre", titre: "Chambre", type: "texte" },
    { cle: "type", titre: "Prestation", type: "texte", valeur: (s) => TYPES_SERVICE[s.type], rendu: (s) => TYPES_SERVICE[s.type] },
    { cle: "agent", titre: "Personnel affecté", type: "texte", rendu: (s) => <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5 text-slate-400" />{s.agent || "Non affecté"}</span> },
    { cle: "statut", titre: "État", type: "texte", valeur: (s) => STATUT_SERVICE[s.statut]?.libelle, rendu: (s) => <Etat table={STATUT_SERVICE} valeur={s.statut} /> },
    { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (s) => (s.montant ? fcfa(s.montant) : "—") },
    { cle: "a", titre: "Actions", actions: true, rendu: (s) => <div className="flex gap-1"><BoutonIcone icone={Eye} titre="Ouvrir la fiche" couleur="bleu" onClick={() => setOuverte(s)} />
      {ecriture && s.statut === "a_faire" && <BoutonIcone icone={Play} titre="Démarrer" couleur="vert" onClick={() => rapide(s, "demarrer", "Prestation démarrée.")} />}</div> },
  ];

  // Carte de prestation (vue Kanban et « Mes prestations »)
  const Carte = ({ s, grand }) => (
    <div className="rounded-xl border bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div><p className="font-display font-semibold text-nuit">{TYPES_SERVICE[s.type]}</p><p className="text-xs text-slate-500">Chambre {s.chambre} · {dateFr(s.date_prevue)}</p></div>
        {s.montant > 0 && <span className="text-xs font-bold text-nuit">{fcfa(s.montant)}</span>}
      </div>
      <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-600"><UserRound className="h-3.5 w-3.5" />{s.agent || "Non affecté"}</p>
      <div className={`mt-2 flex flex-wrap gap-2 ${grand ? "" : "justify-end"}`}>
        <button onClick={() => setOuverte(s)} className={`inline-flex items-center justify-center gap-1 rounded-lg bg-sky-50 px-3 text-sm font-semibold text-sky-800 ring-1 ring-sky-300 ${grand ? "min-h-[48px] flex-1" : "min-h-[36px]"}`}><Eye className="h-4 w-4" />Fiche</button>
        {ecriture && s.statut === "a_faire" && <button onClick={() => rapide(s, "demarrer", "Prestation démarrée.")} className={`inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white ${grand ? "min-h-[48px] flex-1" : "min-h-[36px]"}`}><Play className="h-4 w-4" />Démarrer</button>}
        {ecriture && ["a_faire", "en_cours"].includes(s.statut) && <button onClick={() => rapide(s, "terminer", "Prestation terminée.")} className={`inline-flex items-center justify-center gap-1 rounded-lg bg-nuit px-3 text-sm font-semibold text-white ${grand ? "min-h-[48px] flex-1" : "min-h-[36px]"}`}><CheckCircle2 className="h-4 w-4" />Terminer</button>}
      </div>
    </div>
  );

  const kanban = useMemo(() => ["a_faire", "en_cours", "termine"].map((st) => ({ st, items: (lignes || []).filter((s) => s.statut === st) })), [lignes]);
  if (!lignes) return <Chargement />;
  return (
    <div>
      <PageEntete icone={Sparkles} couleur="cyan" titre={titreMenu("Services de chambre")} description="Ménage, repassage, mini-bar, blanchisserie, maintenance : chaque prestation porte son agent.">
        <BoutonActualiser onActualiser={charger} libelle="Prestations" />
        {ecriture && <BoutonPrincipal icone={Plus} onClick={() => setNouvelle(true)}>Nouvelle fiche</BoutonPrincipal>}
      </PageEntete>

      {/* Agents d'étage et techniciens : leurs prestations en gros boutons tactiles */}
      {personnelEtage && (
        <section className="mb-5 rounded-2xl border-l-4 border-emerald-500 bg-emerald-50/60 p-3">
          <h2 className="mb-2 flex items-center gap-2 font-display text-lg font-bold text-nuit"><ListTodo className="h-5 w-5" />Mes prestations du jour ({aSuivre.length})</h2>
          {aSuivre.length === 0 ? <p className="text-sm text-slate-600">Rien à faire pour le moment. Bon travail !</p>
            : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{aSuivre.map((s) => <Carte key={s.id} s={s} grand />)}</div>}
        </section>
      )}

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Indicateur icone={ListTodo} libelle="À faire" valeur={lignes.filter((s) => s.statut === "a_faire").length} couleur="orange" />
        <Indicateur icone={Play} libelle="En cours" valeur={lignes.filter((s) => s.statut === "en_cours").length} couleur="bleu" />
        <Indicateur icone={CheckCircle2} libelle="Terminées" valeur={lignes.filter((s) => s.statut === "termine").length} couleur="vert" />
        <Indicateur icone={Sparkles} libelle="Montant à facturer" valeur={fcfa(lignes.filter((s) => s.statut === "termine").reduce((a, s) => a + s.montant, 0))} couleur="violet" />
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="w-40"><Liste aria-label="Filtrer par état" value={filtre.statut} onChange={(e) => setFiltre({ ...filtre, statut: e.target.value })} vide="Tous les états" options={Object.entries(STATUT_SERVICE).map(([v, e]) => ({ valeur: v, libelle: e.libelle }))} /></div>
        <div className="w-52"><Liste aria-label="Filtrer par type" value={filtre.type} onChange={(e) => setFiltre({ ...filtre, type: e.target.value })} vide="Toutes les prestations" options={Object.entries(TYPES_SERVICE).map(([v, l]) => ({ valeur: v, libelle: l }))} /></div>
        <div className="w-44"><Entree type="date" aria-label="Filtrer par jour" value={filtre.jour} onChange={(e) => setFiltre({ ...filtre, jour: e.target.value })} /></div>
        {!personnelEtage && <div className="py-2"><Interrupteur checked={filtre.mes} onChange={(v) => setFiltre({ ...filtre, mes: v })} label="Mes prestations" /></div>}
        <div className="ml-auto flex gap-1 boutons-distincts">
          <BoutonIcone icone={Table2} titre="Vue tableau" couleur={vue === "tableau" ? "bleu" : "gris"} onClick={() => setVue("tableau")} />
          <BoutonIcone icone={Columns3} titre="Vue tableau Kanban" couleur={vue === "kanban" ? "bleu" : "gris"} onClick={() => setVue("kanban")} />
        </div>
      </div>

      {vue === "tableau"
        ? <DataTable colonnes={colonnes} lignes={lignes} onLigne={setOuverte} vide="Aucune prestation pour ces filtres." />
        : <div className="grid gap-3 md:grid-cols-3">{kanban.map(({ st, items }) => (
            <div key={st} className="rounded-xl bg-slate-100 p-2">
              <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold"><Etat table={STATUT_SERVICE} valeur={st} /><span className="text-slate-500">{items.length}</span></h3>
              <div className="max-h-[70vh] space-y-2 overflow-y-auto defile-fin">{items.map((s) => <Carte key={s.id} s={s} />)}{items.length === 0 && <p className="p-3 text-center text-xs text-slate-400">Aucune prestation</p>}</div>
            </div>))}</div>}

      {ouverte && <FicheService key={ouverte.id} service={ouverte} ecriture={ecriture} onFermer={() => setOuverte(null)} onMaj={charger} />}
      {nouvelle && <NouvelleFiche agents={agents} onFermer={() => setNouvelle(false)} onCree={(s) => { setNouvelle(false); charger(); setOuverte(s); }} />}
    </div>
  );
}
