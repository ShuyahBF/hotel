// Arrivées et départs du jour : alertes de retard EN HAUT, arrivées attendues, départs attendus, clients en séjour.
import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarCheck, ChevronLeft, ChevronRight, Eye, LogIn, LogOut, Users } from "lucide-react";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Chargement from "../../components/Chargement";
import { Entree } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone } from "../../components/Boutons";
import DetailReservation from "../../components/reservations/DetailReservation";
import { useFlux } from "../../components/reservations/FluxArriveeDepart";
import { get } from "../../lib/api";
import { ajouterJours, aujourdhui, dateFr, fcfa } from "../../lib/format";
import { STATUT_RESA } from "../../lib/constantes";
import { useAuth } from "../../lib/auth";
import { useCompteurs } from "../../components/Layout";

export default function ArriveesDeparts() {
  const { peut } = useAuth();
  const { rafraichir } = useCompteurs();
  const ecriture = peut("reservations", true);
  const [jour, setJour] = useState(aujourdhui());
  const [d, setD] = useState(null);
  const [erreur, setErreur] = useState("");
  const [detail, setDetail] = useState(null);

  const charger = useCallback(() => get("/arrivees-departs", { jour }).then((x) => { setD(x); setErreur(""); rafraichir?.(); return x.arrivees.length + x.departs.length; }).catch((e) => { setErreur(e.message); throw e; }), [jour, rafraichir]);
  useEffect(() => { charger().catch(() => {}); }, [charger]);
  const flux = useFlux(() => charger().catch(() => {}));

  // Colonnes communes ; `actions` ajoute le pictogramme d'arrivée ou de départ selon la section
  const base = [
    { cle: "chambre", titre: "Chambre" }, { cle: "client", titre: "Client" },
    { cle: "date_arrivee", titre: "Arrivée", type: "date", rendu: (r) => dateFr(r.date_arrivee) },
    { cle: "date_depart", titre: "Départ", type: "date", rendu: (r) => dateFr(r.date_depart) },
    { cle: "statut", titre: "Statut", valeur: (r) => STATUT_RESA[r.statut]?.libelle, rendu: (r) => <Etat table={STATUT_RESA} valeur={r.statut} /> },
    { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (r) => <span className={r.solde > 0 ? "font-semibold text-rose-700" : "text-emerald-700"}>{fcfa(r.solde)}</span> },
  ];
  const actions = (type) => ({ cle: "act", titre: "Actions", actions: true, rendu: (r) => (
    <div className="flex gap-1.5">
      <BoutonIcone icone={Eye} couleur="bleu" titre={`Ouvrir ${r.code}`} onClick={() => setDetail(r.id)} />
      {ecriture && type === "arrivee" && r.statut !== "arrivee" && <BoutonIcone icone={LogIn} couleur="vert" titre="Enregistrer l'arrivée" onClick={() => flux.arrivee(r)} />}
      {ecriture && type === "depart" && r.statut === "arrivee" && <BoutonIcone icone={LogOut} couleur="orange" titre="Enregistrer le départ" onClick={() => flux.depart(r)} />}
    </div>) });

  const bloc = ({ titre, icone: I, couleur, lignes, type, vide }) => (
    <React.Fragment key={titre}>
    <section className="mb-5">
      <h2 className={`mb-2 flex items-center gap-2 border-l-4 ${couleur} pl-2 font-display text-base font-semibold text-nuit`}><I className="h-4 w-4" />{titre} ({lignes.length})</h2>
      <DataTable colonnes={[...base, actions(type)]} lignes={lignes} vide={vide} cleLigne="id" />
    </section></React.Fragment>
  );

  return (
    <div>
      <PageEntete icone={CalendarCheck} couleur="vert" titre="Arrivées Et Départs" description="Enregistrer les arrivées (fiche de renseignements) et les départs (solde, ménage)">
        <div className="flex items-center gap-2">
          <button onClick={() => setJour(ajouterJours(jour, -1))} className="flex h-9 w-9 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50" aria-label="Jour précédent" title="Jour précédent"><ChevronLeft className="h-4 w-4" /></button>
          <div className="w-40"><Entree type="date" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} aria-label="Jour" /></div>
          <button onClick={() => setJour(ajouterJours(jour, 1))} className="flex h-9 w-9 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50" aria-label="Jour suivant" title="Jour suivant"><ChevronRight className="h-4 w-4" /></button>
          <button onClick={() => setJour(aujourdhui())} className="h-9 rounded-lg px-3 text-sm ring-1 ring-slate-300 hover:bg-slate-50">Aujourd'hui</button>
          <BoutonActualiser libelle="Arrivées et départs" onActualiser={charger} resultat={(n) => `Arrivées et départs actualisés : ${n} mouvement(s).`} />
        </div>
      </PageEntete>
      {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
      {!d ? <Chargement /> : (
        <>
          {/* Alertes de retard EN HAUT */}
          {(d.arrivees_en_retard.length > 0 || d.departs_en_retard.length > 0) && (
            <div className="mb-4 rounded-xl border border-rose-300 bg-rose-50 p-3" role="alert">
              <p className="flex items-center gap-2 text-sm font-bold text-rose-800"><AlertTriangle className="h-4 w-4" />À traiter en priorité</p>
              {d.arrivees_en_retard.length > 0 && <div className="mt-2"><p className="mb-1 text-xs font-semibold text-rose-800">Arrivées en retard ({d.arrivees_en_retard.length})</p><DataTable sansDefilement compact colonnes={[...base, actions("arrivee")]} lignes={d.arrivees_en_retard} /></div>}
              {d.departs_en_retard.length > 0 && <div className="mt-2"><p className="mb-1 text-xs font-semibold text-rose-800">Départs en retard ({d.departs_en_retard.length})</p><DataTable sansDefilement compact colonnes={[...base, actions("depart")]} lignes={d.departs_en_retard} /></div>}
            </div>
          )}
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicateur icone={LogIn} couleur="vert" valeur={d.arrivees.filter((r) => r.statut === "arrivee").length + " / " + d.arrivees.length} libelle="Arrivées effectuées" />
            <Indicateur icone={LogOut} couleur="orange" valeur={d.departs.filter((r) => r.statut === "depart").length + " / " + d.departs.length} libelle="Départs effectués" />
            <Indicateur icone={Users} couleur="bleu" valeur={d.en_sejour.length} libelle="Clients en séjour" />
            <Indicateur icone={AlertTriangle} couleur="rouge" valeur={d.arrivees_en_retard.length + d.departs_en_retard.length} libelle="Retards" />
          </div>
          {bloc({titre: "Arrivées attendues", icone: LogIn, couleur: "border-emerald-500", lignes: d.arrivees, type: "arrivee", vide: "Aucune arrivée attendue ce jour.",})}
          {bloc({titre: "Départs attendus", icone: LogOut, couleur: "border-amber-500", lignes: d.departs, type: "depart", vide: "Aucun départ attendu ce jour.",})}
          {bloc({titre: "Clients en séjour", icone: Users, couleur: "border-sky-500", lignes: d.en_sejour, type: "depart", vide: "Aucun client en séjour.",})}
        </>
      )}
      {flux.element}
      {detail && <DetailReservation id={detail} onFermer={() => setDetail(null)} onChange={() => charger().catch(() => {})} />}
    </div>
  );
}
