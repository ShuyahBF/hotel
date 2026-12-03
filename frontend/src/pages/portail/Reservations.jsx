// Réservations : onglet « Liste » (tableau triable avec totaux et filtres) et onglet « Plan Des Chambres » (calendrier).
import React, { useCallback, useEffect, useState } from "react";
import { CalendarRange, ClipboardCheck, Eye, Plus, Search } from "lucide-react";
import PageEntete from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import { Entree, Liste } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import Chargement from "../../components/Chargement";
import NouvelleReservation from "../../components/reservations/NouvelleReservation";
import DetailReservation from "../../components/reservations/DetailReservation";
import PlanChambres from "../../components/reservations/PlanChambres";
import { get } from "../../lib/api";
import { dateFr, fcfa } from "../../lib/format";
import { SOURCES, STATUT_RESA, TYPES_SEJOUR } from "../../lib/constantes";
import { useAuth } from "../../lib/auth";
import { titreMenu } from "../../lib/titreMenu";

export default function Reservations() {
  const { peut } = useAuth();
  const ecriture = peut("reservations", true);
  const [onglet, setOnglet] = useState("plan");
  const [f, setF] = useState({ statut: "", type_sejour: "", source: "", du: "", au: "", q: "" });
  const [lignes, setLignes] = useState(null);
  const [erreur, setErreur] = useState("");
  const [detail, setDetail] = useState(null);     // id de la réservation ouverte
  const [nouvelle, setNouvelle] = useState(null); // {} ou {chambre_id, arrivee}
  const [version, setVersion] = useState(0);      // incrémenté pour relire le plan

  // Charge la liste selon les filtres (la recherche est différée dans l'effet ci-dessous)
  const charger = useCallback(() => get("/reservations", f).then((l) => { setLignes(l); setErreur(""); return l.length; }).catch((e) => { setErreur(e.message); throw e; }), [f]);
  useEffect(() => { const t = setTimeout(() => charger().catch(() => {}), 350); return () => clearTimeout(t); }, [charger]);
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const apresChangement = () => { charger().catch(() => {}); setVersion((v) => v + 1); };

  const colonnes = [
    { cle: "code", titre: "Code", classe: "font-mono text-sky-700" },
    { cle: "client", titre: "Client" },
    { cle: "chambre", titre: "Chambre" },
    { cle: "type_sejour", titre: "Séjour", valeur: (r) => TYPES_SEJOUR[r.type_sejour] },
    { cle: "date_arrivee", titre: "Arrivée", type: "date", rendu: (r) => dateFr(r.date_arrivee) },
    { cle: "date_depart", titre: "Départ", type: "date", rendu: (r) => dateFr(r.date_depart) },
    { cle: "nuits", titre: "Nuits", type: "nombre" },
    { cle: "statut", titre: "Statut", valeur: (r) => STATUT_RESA[r.statut]?.libelle, rendu: (r) => <Etat table={STATUT_RESA} valeur={r.statut} /> },
    { cle: "montant_total", titre: "Montant", type: "montant", total: true, rendu: (r) => fcfa(r.montant_total) },
    { cle: "paye", titre: "Payé", type: "montant", total: true, classe: "text-emerald-700", rendu: (r) => fcfa(r.paye) },
    { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (r) => <span className={r.solde > 0 ? "font-semibold text-rose-700" : "text-slate-500"}>{fcfa(r.solde)}</span> },
    { cle: "act", titre: "Actions", actions: true, rendu: (r) => <BoutonIcone icone={Eye} couleur="bleu" titre={`Ouvrir ${r.code}`} onClick={() => setDetail(r.id)} /> },
  ];
  const Onglet = ({ id, icone: I, children }) => (
    <button onClick={() => setOnglet(id)} role="tab" aria-selected={onglet === id} className={`flex flex-1 items-center justify-center gap-2 py-2.5 text-sm font-medium sm:flex-none sm:px-6 ${onglet === id ? "border-b-2 border-brand bg-white text-brand" : "text-slate-600 hover:bg-slate-100"}`}><I className="h-4 w-4" />{children}</button>
  );

  return (
    <div>
      <PageEntete icone={ClipboardCheck} titre="Réservations" description="Séjours à la nuit, à la semaine ou au mois">
        {ecriture && <BoutonPrincipal icone={Plus} onClick={() => setNouvelle({})}>Nouvelle réservation</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 flex rounded-t-xl border-b bg-slate-50" role="tablist">
        <Onglet id="plan" icone={CalendarRange}>{titreMenu("Plan des chambres")}</Onglet>
        <Onglet id="liste" icone={ClipboardCheck}>{titreMenu("Liste")}</Onglet>
      </div>
      {onglet === "liste" ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-7">
            <div className="col-span-2"><Entree icone={Search} value={f.q} onChange={(e) => maj("q", e.target.value)} placeholder="Code, client…" aria-label="Recherche" /></div>
            <Liste value={f.statut} onChange={(e) => maj("statut", e.target.value)} vide="Tous les statuts" options={Object.entries(STATUT_RESA).map(([valeur, v]) => ({ valeur, libelle: v.libelle }))} aria-label="Statut" />
            <Liste value={f.type_sejour} onChange={(e) => maj("type_sejour", e.target.value)} vide="Tous les séjours" options={Object.entries(TYPES_SEJOUR).map(([valeur, libelle]) => ({ valeur, libelle }))} aria-label="Type de séjour" />
            <Liste value={f.source} onChange={(e) => maj("source", e.target.value)} vide="Toutes les sources" options={Object.entries(SOURCES).map(([valeur, libelle]) => ({ valeur, libelle }))} aria-label="Source" />
            <Entree type="date" value={f.du} onChange={(e) => maj("du", e.target.value)} aria-label="Séjours terminant à partir du" title="Du" />
            <div className="flex gap-2"><div className="flex-1"><Entree type="date" value={f.au} onChange={(e) => maj("au", e.target.value)} aria-label="Séjours arrivant jusqu'au" title="Au" /></div>
              <BoutonActualiser libelle="Réservations" onActualiser={charger} resultat={(n) => `Réservations actualisées : ${n} ligne(s).`} /></div>
          </div>
          {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
          {lignes === null ? <Chargement /> : <DataTable colonnes={colonnes} lignes={lignes} onLigne={(r) => setDetail(r.id)} selection={detail} vide="Aucune réservation ne correspond à ces filtres." />}
        </>
      ) : <PlanChambres version={version} selectionne={detail} onDetail={setDetail} onNouvelle={ecriture ? setNouvelle : undefined} />}
      {nouvelle && <NouvelleReservation initial={nouvelle} onFermer={() => setNouvelle(null)} onFait={() => { setNouvelle(null); apresChangement(); }} />}
      {detail && <DetailReservation id={detail} onFermer={() => setDetail(null)} onChange={apresChangement} />}
    </div>
  );
}
