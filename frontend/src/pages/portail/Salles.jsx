// Salles de conférence (mode Business, module « conferences ») : recherche d'une salle libre selon les participants, la disposition et les commodités,
// réservations (option / confirmée, options payantes, restauration, proforma et facture), planning de la semaine, et fiches des salles
// (superficie, capacités déduites de la superficie, commodités, options, tarifs). Une seule fenêtre pour créer ET modifier (règle du propriétaire).
// Toute actualisation affiche un toast « en cours » puis le résultat (règle 17).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Armchair, Ban, CalendarCheck, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileText, LayoutGrid, Pencil, Plus, Receipt, Ruler, Save, Search,
  Trash2, Users, Wallet, Utensils, DoorOpen, Layers,
} from "lucide-react";
import { toast } from "sonner";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, ajouterJours, dateFr, fcfa, nombre } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import Modal from "../../components/Modal";
import Chargement from "../../components/Chargement";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Vide from "../../components/Vide";
import ChampClient from "../../components/reservations/ChampClient";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../../components/Champs";

// Statuts d'une réservation de salle : libellé + pictogramme + couleur (jamais la couleur seule)
const STATUT_RES = {
  option: { libelle: "Option (provisoire)", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Clock" },
  confirmee: { libelle: "Confirmée", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "CalendarCheck" },
  terminee: { libelle: "Terminée", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annulee: { libelle: "Annulée", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};
const FILTRE_STATUTS = [{ valeur: "option", libelle: "Option (provisoire)" }, { valeur: "confirmee", libelle: "Confirmée" }, { valeur: "terminee", libelle: "Terminée" }, { valeur: "annulee", libelle: "Annulée" }];

// Surface utile par personne (m²) : mêmes ratios que le serveur, pour afficher la capacité calculée pendant la saisie
const M2_PAR_PERSONNE = { theatre: 0.9, classe: 1.8, u: 3.0, banquet: 1.6, cocktail: 0.7 };
const DISPOSITIONS_DEFAUT = { theatre: "Théâtre", classe: "Classe", u: "En U", banquet: "Banquet", cocktail: "Cocktail" };

// Capacité d'une salle dans une disposition : correction saisie sinon déduite de la superficie (comme le serveur)
const capaciteDe = (salle, disposition) => {
  const corrigee = salle?.capacites?.[disposition];
  if (corrigee) return corrigee;
  return Math.floor(Number(salle?.superficie || 0) / M2_PAR_PERSONNE[disposition] + 1e-9);
};

// Minutes d'une heure « HH:MM »
const minutes = (hhmm) => { const [h, m] = (hhmm || "00:00").split(":"); return Number(h) * 60 + Number(m); };

// Meilleur prix pour la durée (comme le serveur) : à l'heure, demi-journée (≤ 4 h) ou journée (≤ 10 h, puis journées entières)
function tarifSalle(salle, mn) {
  if (!salle || mn <= 0) return 0;
  const h = mn / 60;
  const choix = [];
  if (salle.tarif_heure) choix.push(Math.ceil(h) * salle.tarif_heure);
  if (salle.tarif_demi_journee && h <= 4) choix.push(salle.tarif_demi_journee);
  if (salle.tarif_journee) choix.push(Math.ceil(h / 10) * salle.tarif_journee);
  return choix.length ? Math.min(...choix) : 0;
}

// Lundi de la semaine d'une date ISO
const lundiDe = (iso) => { const d = new Date(`${iso}T12:00:00`); return ajouterJours(iso, -((d.getDay() + 6) % 7)); };
// Code technique d'une option déduit de son libellé (sans accents)
const codeDe = (libelle) => libelle.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "option";

// ------------------------------------------------------------------ fenêtre réservation (création et modification)
function FormReservation({ reservation, prerempli, salles, dispositions, onFermer, onEnregistre }) {
  const edition = !!reservation?.id;
  const depart = reservation || prerempli || {};
  const [f, setF] = useState({
    salle_id: depart.salle_id ?? salles[0]?.id ?? "", titre: depart.titre ?? "", date: depart.date ?? ajouterJours(aujourdhui(), 1),
    debut: depart.debut ?? "09:00", fin: depart.fin ?? "12:00", disposition: depart.disposition ?? "theatre", participants: depart.participants ?? 10,
    options: reservation ? (reservation.options || []).map((o) => o.code) : [], restauration: reservation?.restauration || [],
    statut: reservation?.statut && ["option", "confirmee"].includes(reservation.statut) ? reservation.statut : "option", acompte: reservation?.acompte ?? 0, notes: reservation?.notes ?? "",
  });
  const [client, setClient] = useState(reservation ? { id: reservation.client_id, label: reservation.client || `Client ${reservation.client_id}` } : null);
  const [entrepriseId, setEntrepriseId] = useState(reservation?.entreprise_id ?? "");
  const [entreprises, setEntreprises] = useState([]);
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const salle = salles.find((s) => String(s.id) === String(f.salle_id));

  // Entreprises (comptes sociétés) : liste facultative, vide si le module n'est pas accordé
  useEffect(() => { get("/entreprises").then((l) => setEntreprises(Array.isArray(l) ? l : l?.entreprises || [])).catch(() => setEntreprises([])); }, []);

  // Estimation du total, calculée comme le serveur : location + options payantes + restauration
  const estimation = useMemo(() => {
    const location = tarifSalle(salle, minutes(f.fin) - minutes(f.debut));
    const options = (salle?.options || []).filter((o) => f.options.includes(o.code)).reduce((s, o) => s + o.prix, 0);
    const repas = f.restauration.reduce((s, r) => s + (Number(r.pu) || 0) * (r.par_personne ? Number(f.participants) || 0 : 1), 0);
    return { location, options, repas, total: location + options + repas };
  }, [salle, f.debut, f.fin, f.options, f.restauration, f.participants]);

  const capacite = salle ? capaciteDe(salle, f.disposition) : 0;
  const depasse = salle && Number(f.participants) > capacite;
  const heuresOk = minutes(f.fin) > minutes(f.debut);
  const valide = salle && client && f.titre.trim().length >= 2 && heuresOk && Number(f.participants) >= 1 && !depasse;

  const basculerOption = (code) => maj("options", f.options.includes(code) ? f.options.filter((c) => c !== code) : [...f.options, code]);
  const majRepas = (i, k, v) => maj("restauration", f.restauration.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  // Enregistre avec toast « en cours » puis résultat (le serveur contrôle capacité et chevauchement)
  const enregistrer = () => {
    const corps = {
      salle_id: Number(f.salle_id), client_id: client.id, entreprise_id: entrepriseId ? Number(entrepriseId) : null, titre: f.titre.trim(), date: f.date, debut: f.debut, fin: f.fin,
      disposition: f.disposition, participants: Number(f.participants), options: f.options,
      restauration: f.restauration.filter((r) => r.libelle?.trim()).map((r) => ({ libelle: r.libelle.trim(), par_personne: !!r.par_personne, pu: Number(r.pu) || 0 })),
      statut: f.statut, acompte: Number(f.acompte) || 0, notes: f.notes,
    };
    return avecAvis(edition ? "Enregistrement de la réservation en cours…" : "Réservation de la salle en cours…",
      () => (edition ? put(`/salles/reservations/${reservation.id}`, corps) : post("/salles/reservations", corps)), "Réservation de salle enregistrée.").then(onEnregistre).catch(() => {});
  };

  return (
    <Modal titre={edition ? "Modifier la réservation" : "Nouvelle réservation de salle"} sousTitre={salle?.nom || "Salles de conférence"} icone={CalendarDays} couleur="bleu" taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={!valide || (edition && !modifie)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Événement" icone={Armchair} couleur="brand">
        <Grille>
          <Champ label="Salle" requis><Liste icone={DoorOpen} options={salles.map((s) => ({ valeur: s.id, libelle: `${s.nom} (${nombre(s.superficie)} m²)` }))} value={f.salle_id} onChange={(e) => { maj("salle_id", e.target.value); maj("options", []); }} /></Champ>
          <Champ label="Titre de l'événement" requis><Entree icone={Armchair} value={f.titre} onChange={(e) => maj("titre", e.target.value)} placeholder="Séminaire annuel" /></Champ>
          <Champ label="Date" requis><Entree type="date" min={aujourdhui()} value={f.date} onChange={(e) => maj("date", e.target.value)} /></Champ>
          <Champ label="Disposition"><Liste icone={LayoutGrid} options={Object.entries(dispositions).map(([valeur, libelle]) => ({ valeur, libelle }))} value={f.disposition} onChange={(e) => maj("disposition", e.target.value)} /></Champ>
          <Champ label="Début" requis><Entree type="time" value={f.debut} onChange={(e) => maj("debut", e.target.value)} /></Champ>
          <Champ label="Fin" requis erreur={!heuresOk ? "La fin doit suivre le début." : ""}><Entree type="time" value={f.fin} onChange={(e) => maj("fin", e.target.value)} /></Champ>
          <Champ label="Participants" requis aide={salle ? `Capacité : ${capacite} personnes en ${(dispositions[f.disposition] || "").toLowerCase()}.` : ""} erreur={depasse ? `Trop de participants : ${salle.nom} accueille ${capacite} personnes dans cette disposition.` : ""}>
            <Entree icone={Users} type="number" min={1} value={f.participants} onChange={(e) => maj("participants", e.target.value === "" ? "" : Number(e.target.value))} /></Champ>
          <Champ label="Statut initial" aide="Une option réserve le créneau sans engagement ; elle se confirme ensuite.">
            <Liste options={[{ valeur: "option", libelle: "Option (provisoire)" }, { valeur: "confirmee", libelle: "Confirmée" }]} value={f.statut} onChange={(e) => maj("statut", e.target.value)} /></Champ>
        </Grille>
      </Section>
      <Section titre="Client" icone={Users} couleur="violet">
        <Champ label="Client" requis aide="L'événement est facturé à ce client, ou à l'entreprise indiquée ci-dessous."><ChampClient valeur={client} onChange={(c) => { setClient(c); setModifie(true); }} /></Champ>
        <Champ label="Entreprise (compte société)" className="mt-2" aide="Facultatif : la facture est alors établie au compte de l'entreprise.">
          <Liste vide="— Aucune entreprise —" options={entreprises.map((e) => ({ valeur: e.id, libelle: e.nom || e.code }))} value={entrepriseId} onChange={(e) => { setEntrepriseId(e.target.value); setModifie(true); }} /></Champ>
      </Section>
      {(salle?.options || []).length > 0 && (
        <Section titre="Options payantes de la salle" icone={Layers} couleur="cyan">
          <div className="grid gap-1 sm:grid-cols-2">
            {salle.options.map((o) => (
              <label key={o.code} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white">
                <input type="checkbox" checked={f.options.includes(o.code)} onChange={() => basculerOption(o.code)} className="h-4 w-4 rounded border-slate-300 text-brand" />
                <span className="flex-1">{o.libelle}</span><span className="text-xs font-semibold text-slate-600">{o.prix ? fcfa(o.prix) : "Inclus"}</span>
              </label>
            ))}
          </div>
        </Section>
      )}
      <Section titre="Restauration" icone={Utensils} couleur="orange">
        {f.restauration.length === 0 && <p className="mb-2 text-xs text-slate-500">Aucune ligne : ajoutez une pause-café, un déjeuner…</p>}
        {f.restauration.map((r, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_auto] items-end gap-2 rounded-lg border border-slate-200 bg-white p-2 sm:grid-cols-[1fr_8rem_9rem_auto]">
            <Champ label="Libellé"><Entree value={r.libelle} onChange={(e) => majRepas(i, "libelle", e.target.value)} placeholder="Pause-café" /></Champ>
            <Champ label="Prix (FCFA)"><Entree type="number" min={0} value={r.pu} onChange={(e) => majRepas(i, "pu", e.target.value === "" ? "" : Number(e.target.value))} className="text-right" /></Champ>
            <Champ label="Calcul"><Liste options={[{ valeur: "pp", libelle: "Par personne" }, { valeur: "forfait", libelle: "Forfait" }]} value={r.par_personne ? "pp" : "forfait"} onChange={(e) => majRepas(i, "par_personne", e.target.value === "pp")} /></Champ>
            <BoutonIcone icone={Trash2} titre="Retirer cette ligne" couleur="rouge" onClick={() => maj("restauration", f.restauration.filter((_, j) => j !== i))} />
          </div>
        ))}
        <button type="button" onClick={() => maj("restauration", [...f.restauration, { libelle: "", par_personne: true, pu: 0 }])} className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><Plus className="h-4 w-4" />Ajouter une ligne</button>
      </Section>
      <Section titre="Montant" icone={Wallet} couleur="vert">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-slate-600">Location de la salle</dt><dd className="text-right tabular-nums">{fcfa(estimation.location)}</dd>
          <dt className="text-slate-600">Options payantes</dt><dd className="text-right tabular-nums">{fcfa(estimation.options)}</dd>
          <dt className="text-slate-600">Restauration</dt><dd className="text-right tabular-nums">{fcfa(estimation.repas)}</dd>
          <dt className="border-t pt-1 font-semibold text-nuit">Total estimé</dt><dd className="border-t pt-1 text-right font-semibold tabular-nums text-nuit">{fcfa(estimation.total)}</dd>
        </dl>
        <Grille>
          <Champ label="Acompte (indicatif)" aide="L'encaissement se fait à la caisse, sur la facture."><Entree icone={Wallet} type="number" min={0} value={f.acompte} onChange={(e) => maj("acompte", e.target.value === "" ? 0 : Number(e.target.value))} className="text-right" /></Champ>
        </Grille>
        <Champ label="Notes" className="mt-2"><ZoneTexte value={f.notes} onChange={(e) => maj("notes", e.target.value)} maxLength={500} /></Champ>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ fenêtre salle (création et modification)
function FormSalle({ salle, commodites, dispositions, onFermer, onEnregistre }) {
  const edition = !!salle?.id;
  const [f, setF] = useState({
    nom: salle?.nom ?? "", superficie: salle?.superficie ?? 50, etage: salle?.etage ?? "", commodites: salle?.commodites ?? [], options: salle?.options ?? [],
    capacites: salle?.capacites ?? {}, tarif_heure: salle?.tarif_heure ?? 0, tarif_demi_journee: salle?.tarif_demi_journee ?? 0, tarif_journee: salle?.tarif_journee ?? 0,
    description: salle?.description ?? "", actif: salle?.actif ?? true,
  });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const nb = (k) => (e) => maj(k, e.target.value === "" ? 0 : Number(e.target.value));
  const valide = f.nom.trim().length >= 2 && Number(f.superficie) > 0 && f.options.every((o) => o.libelle.trim().length >= 2);

  const basculerCommodite = (c) => maj("commodites", f.commodites.includes(c) ? f.commodites.filter((x) => x !== c) : [...f.commodites, c]);
  // Une capacité vide = celle calculée de la superficie ; seules les corrections saisies sont envoyées
  const majCapacite = (d, v) => {
    const c = { ...f.capacites };
    if (v === "" || Number(v) <= 0) delete c[d]; else c[d] = Number(v);
    maj("capacites", c);
  };
  const majOption = (i, k, v) => maj("options", f.options.map((o, j) => (j === i ? { ...o, [k]: v } : o)));

  const enregistrer = () => {
    // Codes d'options uniques déduits des libellés (les options existantes gardent leur code)
    const pris = new Set();
    const options = f.options.map((o) => {
      let code = o.code || codeDe(o.libelle);
      while (pris.has(code)) code = `${code}_`;
      pris.add(code);
      return { code: code.length < 2 ? `${code}_` : code, libelle: o.libelle.trim(), prix: Number(o.prix) || 0 };
    });
    const corps = { ...f, nom: f.nom.trim(), superficie: Number(f.superficie), options };
    return avecAvis(edition ? "Enregistrement de la salle en cours…" : "Création de la salle en cours…",
      () => (edition ? put(`/salles/${salle.id}`, corps) : post("/salles", corps)), "Salle enregistrée.").then(onEnregistre).catch(() => {});
  };

  return (
    <Modal titre={edition ? "Modifier la salle" : "Nouvelle salle"} sousTitre={edition ? salle.nom : "Salles de conférence"} icone={DoorOpen} couleur="violet" taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={!valide || (edition && !modifie)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Identification" icone={DoorOpen} couleur="violet">
        <Grille>
          <Champ label="Nom de la salle" requis><Entree icone={DoorOpen} value={f.nom} onChange={(e) => maj("nom", e.target.value)} placeholder="Salle Bobo" /></Champ>
          <Champ label="Étage / emplacement"><Entree icone={Layers} value={f.etage} onChange={(e) => maj("etage", e.target.value)} placeholder="Rez-de-chaussée" /></Champ>
          <Champ label="Superficie (m²)" requis aide="Les capacités se calculent à partir de la superficie."><Entree icone={Ruler} type="number" min={1} step="0.5" value={f.superficie} onChange={nb("superficie")} className="text-right" /></Champ>
        </Grille>
        <Champ label="Description" className="mt-2"><ZoneTexte value={f.description} onChange={(e) => maj("description", e.target.value)} maxLength={400} /></Champ>
        <div className="mt-2"><Interrupteur checked={f.actif} onChange={(v) => maj("actif", v)} label="Salle disponible à la location" /></div>
      </Section>
      <Section titre="Capacités par disposition" icone={Users} couleur="brand">
        <p className="mb-2 text-xs text-slate-500">Capacité calculée de la superficie ; saisissez un nombre pour la corriger (laisser vide pour garder le calcul).</p>
        <Grille colonnes={3}>
          {Object.entries(dispositions).map(([d, libelle]) => {
            const calculee = Math.floor(Number(f.superficie || 0) / M2_PAR_PERSONNE[d] + 1e-9);
            return (
              <Champ key={d} label={libelle} aide={`Calculée : ${calculee} personnes`}>
                <Entree type="number" min={0} value={f.capacites[d] ?? ""} placeholder={String(calculee)} onChange={(e) => majCapacite(d, e.target.value)} className="text-right" /></Champ>
            );
          })}
        </Grille>
      </Section>
      <Section titre="Commodités incluses" icone={CheckCircle2} couleur="vert">
        <div className="grid gap-1 sm:grid-cols-2">
          {Object.entries(commodites).map(([code, libelle]) => (
            <label key={code} className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white">
              <input type="checkbox" checked={f.commodites.includes(code)} onChange={() => basculerCommodite(code)} className="h-4 w-4 rounded border-slate-300 text-brand" />{libelle}
            </label>
          ))}
        </div>
      </Section>
      <Section titre="Options payantes" icone={Layers} couleur="cyan">
        {f.options.length === 0 && <p className="mb-2 text-xs text-slate-500">Aucune option : ajoutez par exemple une cabine de traduction ou un second vidéoprojecteur.</p>}
        {f.options.map((o, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_auto] items-end gap-2 rounded-lg border border-slate-200 bg-white p-2 sm:grid-cols-[1fr_9rem_auto]">
            <Champ label="Libellé"><Entree value={o.libelle} onChange={(e) => majOption(i, "libelle", e.target.value)} placeholder="Cabine de traduction" /></Champ>
            <Champ label="Prix (FCFA)" aide="0 = inclus"><Entree type="number" min={0} value={o.prix} onChange={(e) => majOption(i, "prix", e.target.value === "" ? "" : Number(e.target.value))} className="text-right" /></Champ>
            <BoutonIcone icone={Trash2} titre="Retirer cette option" couleur="rouge" onClick={() => maj("options", f.options.filter((_, j) => j !== i))} />
          </div>
        ))}
        <button type="button" onClick={() => maj("options", [...f.options, { code: "", libelle: "", prix: 0 }])} className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><Plus className="h-4 w-4" />Ajouter une option</button>
      </Section>
      <Section titre="Tarifs (FCFA)" icone={Wallet} couleur="orange">
        <Grille colonnes={3}>
          <Champ label="À l'heure"><Entree type="number" min={0} value={f.tarif_heure} onChange={nb("tarif_heure")} className="text-right" /></Champ>
          <Champ label="Demi-journée (≤ 4 h)"><Entree type="number" min={0} value={f.tarif_demi_journee} onChange={nb("tarif_demi_journee")} className="text-right" /></Champ>
          <Champ label="Journée (≤ 10 h)"><Entree type="number" min={0} value={f.tarif_journee} onChange={nb("tarif_journee")} className="text-right" /></Champ>
        </Grille>
        <p className="mt-1 text-[11px] text-slate-500">Le meilleur prix pour la durée demandée est retenu automatiquement.</p>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ détail d'une réservation (clic dans le planning)
function DetailReservation({ r, dispositions, peutEcrire, onFermer, onModifier }) {
  return (
    <Modal titre={r.titre} sousTitre={`${r.salle} · ${dateFr(r.date)} · ${r.debut}–${r.fin}`} icone={CalendarDays} couleur="bleu" onFermer={onFermer}
      pied={peutEcrire && ["option", "confirmee"].includes(r.statut) && !r.facture_id ? <BoutonPrincipal icone={Pencil} onClick={onModifier}>Modifier</BoutonPrincipal> : null}>
      <p className="mb-3"><Etat table={STATUT_RES} valeur={r.statut} /></p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-500">Client</dt><dd>{r.client || "—"}</dd>
        <dt className="text-slate-500">Disposition</dt><dd>{dispositions[r.disposition] || r.disposition}</dd>
        <dt className="text-slate-500">Participants</dt><dd>{nombre(r.participants)}</dd>
        <dt className="text-slate-500">Location</dt><dd>{fcfa(r.location)}</dd>
        <dt className="text-slate-500">Options</dt><dd>{(r.options || []).length ? r.options.map((o) => `${o.libelle}${o.prix ? ` (${fcfa(o.prix)})` : ""}`).join(", ") : "—"}</dd>
        <dt className="text-slate-500">Restauration</dt><dd>{(r.repas || []).length ? r.repas.map((x) => `${x.libelle} (${fcfa(x.montant)})`).join(", ") : "—"}</dd>
        <dt className="font-semibold text-nuit">Total</dt><dd className="font-semibold">{fcfa(r.total)}</dd>
        {r.acompte > 0 && (<><dt className="text-slate-500">Acompte indicatif</dt><dd>{fcfa(r.acompte)}</dd></>)}
        {r.notes && (<><dt className="text-slate-500">Notes</dt><dd>{r.notes}</dd></>)}
      </dl>
    </Modal>
  );
}

// ------------------------------------------------------------------ page
export default function Salles() {
  const { peut } = useAuth();
  const peutEcrire = peut("conferences", true);
  const [onglet, setOnglet] = useState("recherche");
  const [catalogue, setCatalogue] = useState(null);       // { commodites, dispositions, salles }
  const [reservations, setReservations] = useState(null);
  const [filtre, setFiltre] = useState({ du: aujourdhui(), au: "", salle_id: "", statut: "" });
  const [recherche, setRecherche] = useState({ date: ajouterJours(aujourdhui(), 1), debut: "09:00", fin: "12:00", participants: 20, disposition: "theatre", commodites: [] });
  const [resultat, setResultat] = useState(null);         // { disponibles, ecartees }
  const [semaine, setSemaine] = useState(lundiDe(aujourdhui()));
  const [planning, setPlanning] = useState(null);
  const [formRes, setFormRes] = useState(null);           // null | {reservation} | {prerempli}
  const [formSalle, setFormSalle] = useState(null);       // null | {} (création) | salle
  const [detail, setDetail] = useState(null);

  const salles = catalogue?.salles || [];
  const dispositions = catalogue?.dispositions || DISPOSITIONS_DEFAUT;
  const commodites = catalogue?.commodites || {};

  // Charge le catalogue des salles et les réservations filtrées ; retourne le nombre d'éléments de l'onglet courant
  const charger = useCallback(async () => {
    const [c, r, p] = await Promise.all([
      get("/salles"),
      get("/salles/reservations", { du: filtre.du, au: filtre.au, salle_id: filtre.salle_id, statut: filtre.statut }),
      get("/salles/reservations", { du: semaine, au: ajouterJours(semaine, 6) }),
    ]);
    setCatalogue(c); setReservations(r); setPlanning(p);
    return onglet === "salles" ? c.salles.length : onglet === "planning" ? p.length : r.length;
  }, [filtre, semaine, onglet]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [filtre, semaine]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recherche des salles libres selon participants, disposition et commodités (toast « en cours » puis résultat)
  const chercher = () => avecAvis("Recherche des salles libres en cours…", async () => {
    const r = await get("/salles/disponibles", { date: recherche.date, debut: recherche.debut, fin: recherche.fin, participants: recherche.participants, disposition: recherche.disposition, commodites: recherche.commodites.join(",") });
    setResultat(r);
    return r;
  }, (r) => `${r.disponibles.length} salle(s) disponible(s), ${r.ecartees.length} écartée(s).`).catch(() => {});

  // Action sur une réservation (confirmer, terminer, annuler, proforma, facturer) : toast « en cours » puis résultat
  const action = (r, chemin, corps, enCours, ok) => avecAvis(enCours, () => post(`/salles/reservations/${r.id}/${chemin}`, corps), ok).then(() => charger()).catch(() => {});

  const colRes = useMemo(() => [
    { cle: "date", titre: "Date", type: "date", rendu: (r) => dateFr(r.date) },
    { cle: "debut", titre: "Horaire", type: "texte", valeur: (r) => `${r.debut}-${r.fin}`, rendu: (r) => `${r.debut} – ${r.fin}` },
    { cle: "salle", titre: "Salle", type: "texte" },
    { cle: "titre", titre: "Événement", type: "texte" },
    { cle: "client", titre: "Client", type: "texte" },
    { cle: "participants", titre: "Participants", type: "nombre" },
    { cle: "total", titre: "Total", type: "montant", total: true, rendu: (r) => fcfa(r.total) },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (r) => STATUT_RES[r.statut]?.libelle || r.statut, rendu: (r) => <Etat table={STATUT_RES} valeur={r.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (r) => peutEcrire && (
      <span className="inline-flex gap-1">
        {["option", "confirmee"].includes(r.statut) && !r.facture_id && <BoutonIcone icone={Pencil} titre="Modifier la réservation" couleur="bleu" onClick={() => setFormRes({ reservation: r })} />}
        {r.statut === "option" && <BoutonIcone icone={CalendarCheck} titre="Confirmer la réservation" couleur="bleu" onClick={() => action(r, "confirmer", undefined, "Confirmation en cours…", "Réservation confirmée.")} />}
        {r.statut === "confirmee" && <BoutonIcone icone={CheckCircle2} titre="Terminer l'événement" couleur="vert" onClick={() => action(r, "terminer", undefined, "Clôture de l'événement en cours…", "Événement terminé.")} />}
        {["option", "confirmee"].includes(r.statut) && <BoutonIcone icone={Ban} titre="Annuler la réservation" couleur="rouge" onClick={() => window.confirm("Annuler cette réservation ? Le créneau sera libéré.") && action(r, "annuler", undefined, "Annulation en cours…", "Réservation annulée.")} />}
        {r.statut !== "annulee" && !r.facture_id && <BoutonIcone icone={FileText} titre="Établir le proforma" couleur="violet" onClick={() => action(r, "facturer", { type: "proforma" }, "Établissement du proforma en cours…", "Proforma établi : voir Factures et proforma.")} />}
        {["confirmee", "terminee"].includes(r.statut) && !r.facture_id && <BoutonIcone icone={Receipt} titre="Facturer l'événement" couleur="orange" onClick={() => window.confirm("Établir la facture de cet événement ?") && action(r, "facturer", { type: "facture" }, "Établissement de la facture en cours…", "Facture établie : voir Factures et proforma.")} />}
      </span>
    ) },
  ], [peutEcrire]); // eslint-disable-line react-hooks/exhaustive-deps

  const Onglet = ({ cle, libelle, icone: Icone }) => (
    <button type="button" onClick={() => setOnglet(cle)} aria-pressed={onglet === cle}
      className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-semibold ${onglet === cle ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
      <Icone className="h-4 w-4" />{libelle}
    </button>
  );

  const basculerCommodite = (c) => setRecherche((x) => ({ ...x, commodites: x.commodites.includes(c) ? x.commodites.filter((y) => y !== c) : [...x.commodites, c] }));

  // ---- onglet Recherche
  const vueRecherche = (
    <div className="space-y-4">
      <Section titre="Créneau et besoins" icone={Search} couleur="brand">
        <Grille colonnes={3}>
          <Champ label="Date" requis><Entree type="date" min={aujourdhui()} value={recherche.date} onChange={(e) => setRecherche({ ...recherche, date: e.target.value })} /></Champ>
          <Champ label="Début" requis><Entree type="time" value={recherche.debut} onChange={(e) => setRecherche({ ...recherche, debut: e.target.value })} /></Champ>
          <Champ label="Fin" requis erreur={minutes(recherche.fin) <= minutes(recherche.debut) ? "La fin doit suivre le début." : ""}><Entree type="time" value={recherche.fin} onChange={(e) => setRecherche({ ...recherche, fin: e.target.value })} /></Champ>
          <Champ label="Participants" requis><Entree icone={Users} type="number" min={1} value={recherche.participants} onChange={(e) => setRecherche({ ...recherche, participants: e.target.value === "" ? "" : Number(e.target.value) })} /></Champ>
          <Champ label="Disposition"><Liste icone={LayoutGrid} options={Object.entries(dispositions).map(([valeur, libelle]) => ({ valeur, libelle }))} value={recherche.disposition} onChange={(e) => setRecherche({ ...recherche, disposition: e.target.value })} /></Champ>
        </Grille>
        <p className="mb-1 mt-3 text-xs font-semibold text-slate-700">Commodités nécessaires</p>
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(commodites).map(([code, libelle]) => (
            <label key={code} className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white">
              <input type="checkbox" checked={recherche.commodites.includes(code)} onChange={() => basculerCommodite(code)} className="h-4 w-4 rounded border-slate-300 text-brand" />{libelle}
            </label>
          ))}
        </div>
        <div className="mt-3"><BoutonPrincipal icone={Search} onClick={chercher} disabled={!recherche.date || !recherche.participants || minutes(recherche.fin) <= minutes(recherche.debut)}>Chercher une salle</BoutonPrincipal></div>
      </Section>
      {resultat && (
        <>
          <h3 className="font-display text-sm font-semibold text-nuit">Salles disponibles ({resultat.disponibles.length})</h3>
          {resultat.disponibles.length === 0 ? <Vide titre="Aucune salle ne convient sur ce créneau." /> : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {resultat.disponibles.map((s, i) => (
                <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-1 flex items-center gap-2"><DoorOpen className="h-5 w-5 text-brand" /><b className="font-display text-nuit">{s.nom}</b>
                    {i === 0 && <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Mieux ajustée</span>}</div>
                  <p className="text-xs text-slate-600">{nombre(s.superficie)} m² · capacité {s.capacite} · {s.places_en_plus} place(s) en plus</p>
                  <p className="mt-1 text-sm font-semibold text-nuit">{s.tarif ? fcfa(s.tarif) : "Tarif non renseigné"}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{s.commodites.map((c) => commodites[c] || c).join(" · ") || "Aucune commodité renseignée"}</p>
                  {peutEcrire && <div className="mt-2"><BoutonPrincipal icone={CalendarDays} onClick={() => setFormRes({ prerempli: { salle_id: s.id, date: recherche.date, debut: recherche.debut, fin: recherche.fin, participants: recherche.participants, disposition: recherche.disposition } })}>Réserver</BoutonPrincipal></div>}
                </div>
              ))}
            </div>
          )}
          {resultat.ecartees.length > 0 && (
            <div>
              <h3 className="mb-1 font-display text-sm font-semibold text-slate-600">Salles écartées ({resultat.ecartees.length})</h3>
              <ul className="divide-y rounded-xl border bg-white text-sm">
                {resultat.ecartees.map((e) => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"><span className="font-medium text-slate-800">{e.nom}</span><span className="text-xs text-slate-500">{e.raison}</span></li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );

  // ---- onglet Réservations
  const vueReservations = (
    <div className="space-y-3">
      <div className="grid gap-2 rounded-xl border bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Champ label="Du"><Entree type="date" value={filtre.du} onChange={(e) => setFiltre({ ...filtre, du: e.target.value })} /></Champ>
        <Champ label="Au"><Entree type="date" value={filtre.au} onChange={(e) => setFiltre({ ...filtre, au: e.target.value })} /></Champ>
        <Champ label="Salle"><Liste vide="Toutes les salles" options={salles.map((s) => ({ valeur: s.id, libelle: s.nom }))} value={filtre.salle_id} onChange={(e) => setFiltre({ ...filtre, salle_id: e.target.value })} /></Champ>
        <Champ label="Statut"><Liste vide="Tous les statuts" options={FILTRE_STATUTS} value={filtre.statut} onChange={(e) => setFiltre({ ...filtre, statut: e.target.value })} /></Champ>
      </div>
      {!reservations ? <Chargement /> : <DataTable colonnes={colRes} lignes={reservations} vide="Aucune réservation de salle sur cette période." />}
    </div>
  );

  // ---- onglet Planning (semaine)
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(semaine, i));
  const vuePlanning = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <BoutonIcone icone={ChevronLeft} titre="Semaine précédente" couleur="bleu" onClick={() => setSemaine(ajouterJours(semaine, -7))} />
        <span className="min-w-[11rem] text-center text-sm font-semibold text-nuit">Semaine du {dateFr(semaine)} au {dateFr(ajouterJours(semaine, 6))}</span>
        <BoutonIcone icone={ChevronRight} titre="Semaine suivante" couleur="bleu" onClick={() => setSemaine(ajouterJours(semaine, 7))} />
        <button type="button" onClick={() => setSemaine(lundiDe(aujourdhui()))} className="rounded-lg px-3 py-2 text-sm font-semibold text-brand hover:bg-sky-50">Cette semaine</button>
      </div>
      {!planning ? <Chargement /> : salles.length === 0 ? <Vide titre="Aucune salle : créez d'abord une salle." /> : (
        <div className="overflow-x-auto rounded-xl border bg-white" data-sans-defilement>
          <table className="w-full min-w-[56rem] table-fixed border-collapse text-xs">
            <thead>
              <tr>
                <th scope="col" className="w-36 border-b bg-slate-50 px-2 py-2 text-left font-semibold uppercase tracking-wide text-slate-500">Salle</th>
                {jours.map((j) => (
                  <th key={j} scope="col" className={`border-b border-l bg-slate-50 px-2 py-2 text-left font-semibold uppercase tracking-wide ${j === aujourdhui() ? "text-amber-600" : "text-slate-500"}`}>{new Date(`${j}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" })}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {salles.map((s) => (
                <tr key={s.id} className="align-top">
                  <th scope="row" className="border-b bg-white px-2 py-2 text-left font-semibold text-nuit">{s.nom}<span className="block text-[10px] font-normal text-slate-500">{nombre(s.superficie)} m²</span></th>
                  {jours.map((j) => {
                    const evts = planning.filter((r) => r.salle_id === s.id && r.date === j && r.statut !== "annulee").sort((a, b) => a.debut.localeCompare(b.debut));
                    return (
                      <td key={j} className="h-16 border-b border-l px-1 py-1">
                        {evts.map((r) => (
                          <button key={r.id} type="button" onClick={() => setDetail(r)} title={`${r.titre} — ${STATUT_RES[r.statut]?.libelle}`}
                            className={`mb-1 block w-full rounded px-1.5 py-1 text-left leading-tight ring-1 hover:brightness-95 ${r.statut === "option" ? "border border-dashed border-amber-500 bg-amber-50 text-amber-900 ring-amber-200" : "bg-sky-100 text-sky-900 ring-sky-300"}`}>
                            <span className="font-semibold">{r.debut}–{r.fin}</span> {r.statut === "option" && <span className="font-bold uppercase">· Option ·</span>}
                            <span className="block truncate">{r.titre}</span>
                          </button>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  // ---- onglet Salles
  const vueSalles = !catalogue ? <Chargement /> : salles.length === 0 ? <Vide titre="Aucune salle de conférence." /> : (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {salles.map((s) => (
        <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-1 flex items-center gap-2"><DoorOpen className="h-5 w-5 text-violet-600" /><b className="font-display text-nuit">{s.nom}</b>
            {!s.actif && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">Inactive</span>}
            {peutEcrire && <span className="ml-auto"><BoutonIcone icone={Pencil} titre="Modifier la salle" couleur="violet" onClick={() => setFormSalle(s)} /></span>}</div>
          <p className="text-xs text-slate-600">{nombre(s.superficie)} m²{s.etage ? ` · ${s.etage}` : ""}</p>
          <p className="mt-2 text-xs font-semibold text-slate-700">Capacités</p>
          <ul className="mb-2 grid grid-cols-2 gap-x-3 text-xs text-slate-700">
            {Object.entries(dispositions).map(([d, libelle]) => <li key={d} className="flex justify-between"><span>{libelle}</span><b className="tabular-nums">{s.capacites_calculees?.[d] ?? capaciteDe(s, d)}</b></li>)}
          </ul>
          <p className="text-[11px] text-slate-500">{s.commodites.map((c) => commodites[c] || c).join(" · ") || "Aucune commodité renseignée"}</p>
          {s.options.length > 0 && <p className="mt-1 text-[11px] text-slate-500">Options : {s.options.map((o) => `${o.libelle}${o.prix ? ` (${fcfa(o.prix)})` : ""}`).join(", ")}</p>}
          <p className="mt-2 text-xs text-slate-700">Heure {fcfa(s.tarif_heure)} · ½ journée {fcfa(s.tarif_demi_journee)} · Journée {fcfa(s.tarif_journee)}</p>
        </div>
      ))}
    </div>
  );

  return (
    <div>
      <PageEntete icone={DoorOpen} couleur="violet" titre="Salles de conférence" description="Recherche selon la superficie et les commodités, réservations, planning et facturation (mode Business)">
        <BoutonActualiser libelle="Salles de conférence" onActualiser={charger}
          resultat={(n) => `Salles actualisées : ${n} ${onglet === "salles" ? "salle(s)" : onglet === "planning" ? "créneau(x) cette semaine" : "réservation(s)"}.`} />
        {peutEcrire && onglet !== "salles" && <BoutonPrincipal icone={Plus} onClick={() => setFormRes({})} disabled={!salles.length}>Nouvelle réservation</BoutonPrincipal>}
        {peutEcrire && onglet === "salles" && <BoutonPrincipal icone={Plus} onClick={() => setFormSalle({})}>Nouvelle salle</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 flex overflow-x-auto border-b border-slate-200">
        <Onglet cle="recherche" libelle="Recherche" icone={Search} />
        <Onglet cle="reservations" libelle="Réservations" icone={CalendarCheck} />
        <Onglet cle="planning" libelle="Planning" icone={CalendarDays} />
        <Onglet cle="salles" libelle="Salles" icone={DoorOpen} />
      </div>
      {!catalogue ? <Chargement /> : onglet === "recherche" ? vueRecherche : onglet === "reservations" ? vueReservations : onglet === "planning" ? vuePlanning : vueSalles}
      {formRes && (
        <FormReservation key={formRes.reservation?.id || "nouvelle"} reservation={formRes.reservation} prerempli={formRes.prerempli} salles={salles.filter((s) => s.actif || s.id === formRes.reservation?.salle_id)} dispositions={dispositions}
          onFermer={() => setFormRes(null)} onEnregistre={() => { setFormRes(null); charger().catch(() => {}); }} />
      )}
      {formSalle && (
        <FormSalle key={formSalle.id || "nouvelle"} salle={formSalle.id ? formSalle : null} commodites={commodites} dispositions={dispositions}
          onFermer={() => setFormSalle(null)} onEnregistre={() => { setFormSalle(null); charger().catch(() => {}); }} />
      )}
      {detail && <DetailReservation r={detail} dispositions={dispositions} peutEcrire={peutEcrire} onFermer={() => setDetail(null)} onModifier={() => { setFormRes({ reservation: detail }); setDetail(null); }} />}
    </div>
  );
}
