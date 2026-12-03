// Navette aéroport (mode Business) : planning des courses arrivée / départ, création et modification dans UNE fenêtre,
// avancement d'une course (Confirmer → Démarrer → Terminer, ou Annuler). Toute action affiche un toast « en cours » puis le résultat (règle 17).
import React, { useCallback, useEffect, useState } from "react";
import { Ban, CalendarClock, CheckCircle2, Luggage, PlaneLanding, PlaneTakeoff, Play, Plus, Save, ThumbsUp, Users } from "lucide-react";
import { get, post, put } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, fcfa, heureFr } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import Modal from "../../components/Modal";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import { Champ, Entree, Grille, Liste, ZoneTexte } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";

// Statuts d'une course : texte + pictogramme + couleur (jamais la couleur seule)
const STATUTS = {
  demandee: { libelle: "Demandée", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Clock" },
  confirmee: { libelle: "Confirmée", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "CalendarCheck" },
  en_route: { libelle: "En route", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "Loader" },
  terminee: { libelle: "Terminée", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annulee: { libelle: "Annulée", classe: "bg-slate-100 text-slate-600 ring-slate-300", icone: "XCircle" },
};
const SENS = { arrivee: "Aéroport → Hôtel", depart: "Hôtel → Aéroport" };

// Formulaire vide : prochaine heure ronde du jour
const vide = (jour) => ({ sens: "arrivee", date_heure: `${jour}T12:00`, vol: "", passagers: 1, bagages: 0, chauffeur: "", tarif: 0, reservation_id: "", client_id: "", notes: "" });

export default function Navette() {
  const { peut } = useAuth();
  const ecriture = peut("navette", true);
  const [lignes, setLignes] = useState(null);
  const [jour, setJour] = useState(aujourdhui());   // « » = tous les jours
  const [statut, setStatut] = useState("");
  const [form, setForm] = useState(null);           // course en cours de saisie (nouvelle ou modifiée)
  const [idEdit, setIdEdit] = useState(null);
  const [sale, setSale] = useState(false);
  const [enCours, setEnCours] = useState(false);

  // Relit les courses selon les filtres ; retourne leur nombre pour le toast d'actualisation
  const charger = useCallback(async () => {
    const r = await get("/navettes", { jour, statut });
    setLignes(r);
    return r.length;
  }, [jour, statut]);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const ouvrir = (n) => {
    setIdEdit(n?.id || null);
    setForm(n ? { ...vide(jour), ...n, date_heure: (n.date_heure || "").slice(0, 16), reservation_id: n.reservation_id || "", client_id: n.client_id || "" } : vide(jour || aujourdhui()));
    setSale(false);
  };
  const champ = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSale(true); };

  // Enregistre (création ou modification) puis relit le planning
  const enregistrer = async () => {
    setEnCours(true);
    const corps = {
      sens: form.sens, date_heure: form.date_heure, vol: form.vol, passagers: Number(form.passagers) || 1, bagages: Number(form.bagages) || 0,
      chauffeur: form.chauffeur, tarif: Number(form.tarif) || 0, notes: form.notes,
      reservation_id: form.reservation_id ? Number(form.reservation_id) : null, client_id: form.client_id ? Number(form.client_id) : null,
    };
    try {
      await avecAvis("Enregistrement de la course en cours…", () => (idEdit ? put(`/navettes/${idEdit}`, corps) : post("/navettes", corps)), "Course enregistrée.");
      setForm(null);
      await charger();
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };

  // Fait avancer une course (confirmer, démarrer, terminer, annuler)
  const action = (n, act, libelle) => avecAvis(`${libelle} en cours…`, () => post(`/navettes/${n.id}/${act}`), `Course ${libelle.toLowerCase()} : OK.`).then(charger).catch(() => {});

  const colonnes = [
    { cle: "sens", titre: "Sens", valeur: (n) => SENS[n.sens] || n.sens,
      rendu: (n) => <span className="inline-flex items-center gap-1.5">{n.sens === "arrivee" ? <PlaneLanding className="h-4 w-4 text-sky-600" /> : <PlaneTakeoff className="h-4 w-4 text-violet-600" />}{SENS[n.sens]}</span> },
    { cle: "date_heure", titre: "Heure", type: "date", rendu: (n) => `${n.jour.split("-").reverse().join("/")} ${heureFr(n.date_heure)}` },
    { cle: "vol", titre: "Vol" },
    { cle: "passagers", titre: "Passagers", type: "nombre" },
    { cle: "client", titre: "Client" },
    { cle: "chauffeur", titre: "Chauffeur" },
    { cle: "tarif", titre: "Tarif", type: "montant", total: true, rendu: (n) => (n.tarif ? fcfa(n.tarif) : "Offerte") },
    { cle: "statut", titre: "État", valeur: (n) => STATUTS[n.statut]?.libelle || n.statut, rendu: (n) => <Etat table={STATUTS} valeur={n.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (n) => ecriture && !["terminee", "annulee"].includes(n.statut) && (
      <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
        {n.statut === "demandee" && <BoutonIcone icone={ThumbsUp} couleur="bleu" titre="Confirmer" onClick={() => action(n, "confirmer", "Confirmation")} />}
        {["demandee", "confirmee"].includes(n.statut) && <BoutonIcone icone={Play} couleur="violet" titre="Démarrer" onClick={() => action(n, "demarrer", "Démarrage")} />}
        {["confirmee", "en_route"].includes(n.statut) && <BoutonIcone icone={CheckCircle2} couleur="vert" titre="Terminer" onClick={() => action(n, "terminer", "Clôture")} />}
        <BoutonIcone icone={Ban} couleur="rouge" titre="Annuler la course" onClick={() => action(n, "annuler", "Annulation")} />
      </span>
    ) },
  ];

  return (
    <div>
      <PageEntete icone={PlaneLanding} couleur="cyan" titre="Navette Aéroport" description="Courses d'arrivée et de départ, chauffeurs et tarifs.">
        <BoutonActualiser onActualiser={charger} libelle="Courses" resultat={(r) => `Courses relues : ${r} course(s).`} />
        {ecriture && <BoutonPrincipal icone={Plus} onClick={() => ouvrir(null)}>Nouvelle course</BoutonPrincipal>}
      </PageEntete>

      {/* Filtres : un jour précis (ou tous) et un statut */}
      <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <Champ label="Jour"><Entree icone={CalendarClock} type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
        <Champ label="État"><Liste vide="Tous les états" value={statut} onChange={(e) => setStatut(e.target.value)} options={Object.entries(STATUTS).map(([valeur, s]) => ({ valeur, libelle: s.libelle }))} /></Champ>
        {jour && <button type="button" onClick={() => setJour("")} className="self-end rounded-lg px-3 py-2 text-sm text-brand hover:underline">Voir tous les jours</button>}
      </div>

      <DataTable colonnes={colonnes} lignes={lignes || []} vide={lignes ? "Aucune course pour ces filtres." : "Chargement…"} onLigne={ecriture ? (n) => !["terminee", "annulee"].includes(n.statut) && ouvrir(n) : undefined} />

      {form && (
        <Modal titre={idEdit ? "Modifier la course" : "Nouvelle course"} sousTitre="Navette aéroport" icone={PlaneLanding} couleur="cyan" taille="xl" onFermer={() => setForm(null)} modifie={sale}
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || !form.date_heure}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Grille>
              <Champ label="Sens" requis><Liste value={form.sens} onChange={champ("sens")} options={Object.entries(SENS).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
              <Champ label="Date et heure" requis><Entree icone={CalendarClock} type="datetime-local" value={form.date_heure} onChange={champ("date_heure")} /></Champ>
              <Champ label="N° de vol" aide="Exemple : AF 123"><Entree icone={PlaneLanding} maxLength={20} value={form.vol} onChange={champ("vol")} /></Champ>
              <Champ label="Chauffeur"><Entree maxLength={80} value={form.chauffeur} onChange={champ("chauffeur")} /></Champ>
              <Champ label="Passagers" requis><Entree icone={Users} type="number" min={1} max={60} value={form.passagers} onChange={champ("passagers")} /></Champ>
              <Champ label="Bagages"><Entree icone={Luggage} type="number" min={0} max={100} value={form.bagages} onChange={champ("bagages")} /></Champ>
              <Champ label="Tarif (FCFA)" aide="0 = course offerte"><Entree type="number" min={0} step={500} value={form.tarif} onChange={champ("tarif")} /></Champ>
              <Champ label="N° de réservation (interne)" aide="Facturée avec le séjour une fois la course terminée"><Entree type="number" min={1} value={form.reservation_id} onChange={champ("reservation_id")} /></Champ>
            </Grille>
            <Champ label="Notes"><ZoneTexte maxLength={500} value={form.notes} onChange={champ("notes")} /></Champ>
          </div>
        </Modal>
      )}
    </div>
  );
}
