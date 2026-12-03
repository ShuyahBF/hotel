// PLAN DES CHAMBRES — grand diagramme de Gantt hôtelier : une ligne par chambre, une colonne par jour.
//  • colonne des chambres figée à gauche (numéro, nom, pictogramme d'état) et en-tête figé (mois, jours, synthèse Occupées / Arrivées / Départs) ;
//  • chambres groupées par catégorie (groupes repliables) ; barres de séjour de la mi-journée d'arrivée à la mi-journée de départ ;
//  • cliquer-glisser sur des cases libres = nouvelle réservation pré-remplie (chambre, arrivée, nombre de nuits).
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban, BedDouble, CalendarCheck, CalendarClock, CalendarDays, CalendarRange, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp,
  ChevronsUpDown, Clock, LogOut, Moon, Plus, Search, Sparkles, Wrench,
} from "lucide-react";
import { get } from "../../lib/api";
import { ajouterJours, aujourdhui, dateFr, fcfa, nuitsEntre } from "../../lib/format";
import { STATUT_CHAMBRE, STATUT_RESA, TYPES_SEJOUR } from "../../lib/constantes";
import { BoutonActualiser } from "../Boutons";
import { Entree, Liste } from "../Champs";
import Chargement from "../Chargement";

// ---------- constantes d'affichage
const HAUT_LIGNE = 36;      // hauteur d'une ligne de chambre (px)
const HAUT_GROUPE = 26;     // hauteur d'une ligne de groupe
const HAUT_MOIS = 24, HAUT_JOUR = 40, HAUT_SYN = 22;     // hauteurs de l'en-tête figé
const TOP = { mois: 0, jour: HAUT_MOIS, occ: HAUT_MOIS + HAUT_JOUR, arr: HAUT_MOIS + HAUT_JOUR + HAUT_SYN, dep: HAUT_MOIS + HAUT_JOUR + 2 * HAUT_SYN };
const ZOOMS = [7, 14, 21, 30, 45, 60];

// Pictogrammes d'état de chambre (texte en infobulle : jamais la couleur seule)
const ICONES_CHAMBRE = { libre: CheckCircle2, occupee: BedDouble, nettoyage: Sparkles, maintenance: Wrench, hors_service: Ban };
const COULEURS_CHAMBRE = { libre: "text-emerald-600", occupee: "text-sky-600", nettoyage: "text-amber-600", maintenance: "text-violet-600", hors_service: "text-rose-600" };
// Barres de séjour : couleur + pictogramme + texte (en séjour vert, confirmée bleu, en attente jaune hachuré, terminée gris)
const BARRES = {
  arrivee: { classe: "bg-emerald-500 text-white ring-emerald-700/40", icone: BedDouble },
  confirmee: { classe: "bg-sky-500 text-white ring-sky-700/40", icone: CalendarCheck },
  en_attente: { classe: "text-amber-950 ring-amber-500/60", icone: Clock, style: { backgroundImage: "repeating-linear-gradient(45deg,#fde68a,#fde68a 6px,#fcd34d 6px,#fcd34d 12px)" } },
  depart: { classe: "bg-slate-300 text-slate-700 ring-slate-400/50", icone: LogOut },
};
const ICONES_SEJOUR = { nuit: Moon, semaine: CalendarDays, mois: CalendarRange };

// Texte « Chambre · Standard » du groupe d'une chambre
const groupeDe = (c) => `${c.type === "appartement" ? "Appartement" : "Chambre"} · ${c.categorie || "Autres"}`;
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---------- calculs (mémoïsés) : barres, occupations, groupes, synthèse
function calculer(plan, filtres, debut, jours) {
  const q = filtres.q.trim().toLowerCase();
  const visibles = plan.chambres.filter((c) =>
    (!filtres.type || c.type === filtres.type) && (!filtres.categorie || c.categorie === filtres.categorie) && (!filtres.etat || c.statut === filtres.etat)
    && (!q || `${c.numero} ${c.nom}`.toLowerCase().includes(q)));
  const occTot = Array(jours).fill(0), arr = Array(jours).fill(0), dep = Array(jours).fill(0);
  const groupes = new Map();
  for (const c of visibles) {
    const occ = Array(jours).fill(false);
    const barres = [];
    for (const s of c.sejours) {
      const ia = nuitsEntre(debut, s.arrivee), id = nuitsEntre(debut, s.depart);
      for (let d = Math.max(0, ia); d < Math.min(jours, id); d++) occ[d] = true;
      if (ia >= 0 && ia < jours) arr[ia] += 1;
      if (id >= 0 && id < jours) dep[id] += 1;
      if (id < 0 || ia >= jours) continue; // séjour hors de la fenêtre affichée
      // Positions en « jours » : de la mi-journée d'arrivée à la mi-journée de départ (tronquées aux bords)
      const gauche = ia < 0, droite = id + 0.5 > jours;
      barres.push({ ...s, de: gauche ? 0 : ia + 0.5, a: droite ? jours : id + 0.5, gauche, droite, nuits: nuitsEntre(s.arrivee, s.depart) });
    }
    occ.forEach((o, d) => { if (o) occTot[d] += 1; });
    const cle = groupeDe(c);
    if (!groupes.has(cle)) groupes.set(cle, { cle, chambres: [], occ: Array(jours).fill(0) });
    const g = groupes.get(cle);
    g.chambres.push({ ...c, occ, barres });
    occ.forEach((o, d) => { if (o) g.occ[d] += 1; });
  }
  const total = visibles.filter((c) => c.statut !== "hors_service").length;
  const categories = [...new Set(plan.chambres.filter((c) => !filtres.type || c.type === filtres.type).map((c) => c.categorie).filter(Boolean))].sort();
  return { groupes: [...groupes.values()], occTot, arr, dep, total, categories, nbChambres: visibles.length };
}

// ---------- une ligne de chambre (mémoïsée : seule la ligne glissée se redessine pendant la sélection)
const LigneChambre = memo(function LigneChambre({ ch, L, gauche, jours, idxAuj, jourDe, selectionId, droit, onDetail, onNouvelle }) {
  const [sel, setSel] = useState(null); // plage de nuits en cours de sélection {a, b}
  const Ico = ICONES_CHAMBRE[ch.statut] || CheckCircle2;
  const libre = (i) => i >= idxAuj && i >= 0 && i < jours && !ch.occ[i];
  // Case sous le pointeur (le bloc de cases est un seul élément : moins de 1 700 boutons)
  const idxDe = (e) => Math.min(jours - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / L)));
  const debutSel = (e) => {
    if (!droit || e.button !== 0) return;
    const i = idxDe(e);
    if (!libre(i)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSel({ a: i, b: i });
  };
  const deplacer = (e) => {
    if (!sel) return;
    const i = idxDe(e), pas = i >= sel.a ? 1 : -1;
    let b = sel.a;
    while (b !== i && libre(b + pas)) b += pas; // s'arrête avant une nuit occupée ou passée
    if (b !== sel.b) setSel({ a: sel.a, b });
  };
  const finSel = () => {
    if (!sel) return;
    const a = Math.min(sel.a, sel.b), z = Math.max(sel.a, sel.b);
    setSel(null);
    onNouvelle({ chambre_id: ch.id, arrivee: jourDe(a), nombre: z - a + 1 });
  };
  // Pour le clavier : première nuit libre à partir d'aujourd'hui
  const premiereLibre = () => { let i = Math.max(0, idxAuj); while (i < jours && ch.occ[i]) i += 1; return Math.min(i, jours - 1); };
  const choisie = ch.barres.some((b) => b.id === selectionId);
  return (
    <div className="group relative flex border-b border-slate-200" style={{ height: HAUT_LIGNE }}>
      <div className={`sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r px-2 ${choisie ? "bg-[#f6a35b] text-[#0A1E3D]" : "bg-white group-hover:bg-sky-100"}`} style={{ width: gauche }}
        title={`Chambre ${ch.numero} — ${ch.nom} — ${STATUT_CHAMBRE[ch.statut]?.libelle || ch.statut} — ${ch.capacite} pers.`}>
        <Ico className={`h-4 w-4 shrink-0 ${COULEURS_CHAMBRE[ch.statut]}`} aria-label={STATUT_CHAMBRE[ch.statut]?.libelle} />
        <span className="w-8 shrink-0 text-xs font-bold text-nuit">{ch.numero}</span>
        <span className="min-w-0 flex-1 truncate text-[10px] text-slate-500">{ch.nom.replace(/^(Chambre|Appartement)\s+/i, "")}</span>
        {droit && (
          <button type="button" onClick={() => onNouvelle({ chambre_id: ch.id, arrivee: jourDe(premiereLibre()), nombre: 1 })} aria-label={`Réserver la chambre ${ch.numero}`} title={`Réserver la chambre ${ch.numero}`}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-brand opacity-0 ring-1 ring-brand/40 hover:bg-brand hover:text-white focus:opacity-100 group-hover:opacity-100"><Plus className="h-3.5 w-3.5" /></button>
        )}
      </div>
      <div className="relative shrink-0 group-hover:bg-sky-400/10" style={{ width: jours * L }}>
        {/* Bloc de cases : un seul élément qui reçoit le clic-glisser */}
        <div className={`absolute inset-0 ${droit ? "cursor-cell" : ""}`} onPointerDown={debutSel} onPointerMove={deplacer} onPointerUp={finSel} onPointerCancel={() => setSel(null)} />
        {sel && (
          <div className="pointer-events-none absolute top-0.5 z-[4] rounded-md border-2 border-dashed border-brand bg-brand/20" style={{ left: Math.min(sel.a, sel.b) * L, width: (Math.abs(sel.b - sel.a) + 1) * L, height: HAUT_LIGNE - 4 }}>
            <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-brand">{Math.abs(sel.b - sel.a) + 1} nuit(s)</span>
          </div>
        )}
        {ch.barres.map((b) => {
          const st = BARRES[b.statut] || BARRES.confirmee, I = st.icone, IS = ICONES_SEJOUR[b.type_sejour] || Moon;
          const choix = b.id === selectionId;
          const largeur = (b.a - b.de) * L;
          const infobulle = `${b.code} · ${b.client}\n${dateFr(b.arrivee)} → ${dateFr(b.depart)} (${b.nuits} nuit(s), ${TYPES_SEJOUR[b.type_sejour] || ""})\n${STATUT_RESA[b.statut]?.libelle || b.statut} · ${b.personnes} pers.${b.solde_du ? `\nMontant du séjour : ${fcfa(b.solde_du)}` : ""}`;
          return (
            <button key={b.id} type="button" onClick={() => onDetail?.(b.id)} title={infobulle} aria-label={`Séjour ${b.code}, ${b.client}, du ${dateFr(b.arrivee)} au ${dateFr(b.depart)}`}
              className={`absolute top-1 z-[5] flex items-center gap-1 overflow-hidden whitespace-nowrap px-1.5 text-left text-[11px] font-semibold shadow-sm ring-1 hover:brightness-95 ${choix ? "!bg-[#f6a35b] !text-[#0A1E3D] ring-orange-700" : st.classe} ${b.gauche ? "rounded-l-none" : "rounded-l-full"} ${b.droite ? "rounded-r-none" : "rounded-r-full"}`}
              style={{ left: b.de * L + 1, width: Math.max(10, largeur - 2), height: HAUT_LIGNE - 8, ...(choix ? {} : st.style) }}>
              {b.gauche && <ChevronLeft className="h-3 w-3 shrink-0" />}
              <I className="h-3 w-3 shrink-0" aria-hidden="true" />
              {largeur > 70 && <IS className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />}
              <span className="truncate">{b.client}</span>
              {largeur > 150 && <span className="shrink-0 font-mono text-[10px] opacity-80">{b.code}</span>}
              {largeur > 110 && <span className="shrink-0 opacity-80">· {b.nuits}n</span>}
              {b.droite && <ChevronRight className="ml-auto h-3 w-3 shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
});

// ---------- composant principal
export default function PlanChambres({ onDetail, onNouvelle, version, selectionne }) {
  const [debut, setDebut] = useState(ajouterJours(aujourdhui(), -2));
  const [jours, setJours] = useState(30);
  const [plan, setPlan] = useState(null);
  const [erreur, setErreur] = useState("");
  const [filtres, setFiltres] = useState({ type: "", categorie: "", etat: "", q: "" });
  const [repliees, setRepliees] = useState(() => new Set());
  const [etroit, setEtroit] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  const auj = aujourdhui();

  // Largeur d'écran : colonnes de 38 px sur téléphone, 46 px sinon
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const h = () => setEtroit(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, []);
  const L = etroit ? 38 : 46, gauche = etroit ? 118 : 178;

  // Lecture du plan (avec toasts si demandé par le bouton Actualiser ; relecture silencieuse toutes les 60 s)
  const charger = useCallback(() => get("/reservations/plan", { debut, jours }).then((p) => { setPlan(p); setErreur(""); return p.chambres.length; }).catch((e) => { setErreur(e.message); throw e; }), [debut, jours]);
  useEffect(() => { charger().catch(() => {}); }, [charger, version]);
  useEffect(() => { const t = setInterval(() => charger().catch(() => {}), 60000); return () => clearInterval(t); }, [charger]);

  const liste = useMemo(() => Array.from({ length: jours }, (_, i) => ajouterJours(debut, i)), [debut, jours]);
  const jourDe = useCallback((i) => ajouterJours(debut, i), [debut]);
  const idxAuj = nuitsEntre(debut, auj);
  const donnees = useMemo(() => (plan ? calculer(plan, filtres, debut, jours) : null), [plan, filtres, debut, jours]);
  const maj = (k, v) => setFiltres((f) => ({ ...f, [k]: v, ...(k === "type" ? { categorie: "" } : {}) }));

  // Bandeau des mois : segments de jours consécutifs d'un même mois
  const mois = useMemo(() => {
    const seg = [];
    liste.forEach((j) => {
      const cle = j.slice(0, 7);
      if (!seg.length || seg[seg.length - 1].cle !== cle) seg.push({ cle, n: 0, texte: majuscule(new Date(`${j}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })) });
      seg[seg.length - 1].n += 1;
    });
    return seg;
  }, [liste]);

  const basculer = (cle) => setRepliees((s) => { const n = new Set(s); n.has(cle) ? n.delete(cle) : n.add(cle); return n; });
  const toutReplie = donnees && donnees.groupes.length > 0 && donnees.groupes.every((g) => repliees.has(g.cle));
  const droit = !!onNouvelle;
  const largeurGrille = jours * L;
  const cellule = { width: L };

  return (
    <div>
      {/* Barre d'outils : navigation, date, zoom, filtres, actualisation */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button onClick={() => setDebut(ajouterJours(debut, -7))} className="flex h-10 w-10 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50 sm:h-9 sm:w-9" aria-label="Semaine précédente" title="Semaine précédente"><ChevronLeft className="h-4 w-4" /></button>
        <button onClick={() => setDebut(ajouterJours(auj, -2))} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium ring-1 ring-slate-300 hover:bg-slate-50 sm:h-9"><CalendarClock className="h-4 w-4" />Aujourd'hui</button>
        <button onClick={() => setDebut(ajouterJours(debut, 7))} className="flex h-10 w-10 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50 sm:h-9 sm:w-9" aria-label="Semaine suivante" title="Semaine suivante"><ChevronRight className="h-4 w-4" /></button>
        <div className="w-40"><Entree type="date" value={debut} onChange={(e) => e.target.value && setDebut(e.target.value)} aria-label="Aller à la date" title="Aller à…" /></div>
        <div className="w-32"><Liste value={jours} onChange={(e) => setJours(Number(e.target.value))} options={ZOOMS.map((n) => ({ valeur: n, libelle: `${n} jours` }))} aria-label="Nombre de jours affichés" title="Zoom" /></div>
        <BoutonActualiser libelle="Plan des chambres" onActualiser={charger} resultat={(n) => `Plan actualisé : ${n} chambre(s).`} />
        <button onClick={() => setRepliees(toutReplie ? new Set() : new Set(donnees.groupes.map((g) => g.cle)))} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm ring-1 ring-slate-300 hover:bg-slate-50 sm:h-9" title={toutReplie ? "Tout déplier" : "Tout replier"}>
          {toutReplie ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}<span className="hidden sm:inline">{toutReplie ? "Tout déplier" : "Tout replier"}</span>
        </button>
      </div>
      <div className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Liste value={filtres.type} onChange={(e) => maj("type", e.target.value)} vide="Tous les types" options={[{ valeur: "chambre", libelle: "Chambres" }, { valeur: "appartement", libelle: "Appartements" }]} aria-label="Type" />
        <Liste value={filtres.categorie} onChange={(e) => maj("categorie", e.target.value)} vide="Toutes les catégories" options={donnees?.categories || []} aria-label="Catégorie" />
        <Liste value={filtres.etat} onChange={(e) => maj("etat", e.target.value)} vide="Tous les états" options={Object.entries(STATUT_CHAMBRE).map(([valeur, v]) => ({ valeur, libelle: v.libelle }))} aria-label="État de la chambre" />
        <Entree icone={Search} value={filtres.q} onChange={(e) => maj("q", e.target.value)} placeholder="Chambre…" aria-label="Rechercher une chambre" />
      </div>
      {/* Légende : couleur + pictogramme + texte */}
      <ul className="mb-2 flex flex-wrap gap-1.5 text-[11px]" aria-label="Légende">
        {["arrivee", "confirmee", "en_attente", "depart"].map((k) => { const I = BARRES[k].icone; return (
          <li key={k} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ring-1 ${BARRES[k].classe}`} style={BARRES[k].style}><I className="h-3 w-3" />{STATUT_RESA[k].libelle}</li>); })}
        {droit && <li className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-300">Cliquez-glissez sur des cases libres pour réserver</li>}
      </ul>
      {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
      {!donnees ? <Chargement /> : (
        <div className="overflow-auto rounded-xl border bg-white defile-fin" style={{ maxHeight: "75vh" }}>
          <div style={{ width: gauche + largeurGrille }}>
            {/* ===== EN-TÊTE FIGÉ : mois, jours, synthèse ===== */}
            <div className="sticky z-30 flex border-b bg-nuit text-white" style={{ top: TOP.mois, height: HAUT_MOIS }}>
              <div className="sticky left-0 z-40 flex shrink-0 items-center bg-nuit px-2 text-[11px] font-semibold uppercase tracking-wide text-sky-200" style={{ width: gauche }}>Chambres ({donnees.nbChambres})</div>
              {mois.map((m) => <div key={m.cle} className="flex shrink-0 items-center overflow-hidden whitespace-nowrap border-l border-white/20 px-2 text-xs font-semibold" style={{ width: m.n * L }}>{m.texte}</div>)}
            </div>
            <div className="sticky z-30 flex border-b bg-slate-50" style={{ top: TOP.jour, height: HAUT_JOUR }}>
              <div className="sticky left-0 z-40 flex shrink-0 items-center border-r bg-slate-50 px-2 text-[11px] text-slate-500" style={{ width: gauche }}>Jour</div>
              {liste.map((j) => {
                const d = new Date(`${j}T12:00:00`), we = [0, 6].includes(d.getDay());
                const nom = d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
                return (
                  <div key={j} style={cellule} className={`flex shrink-0 flex-col items-center justify-center border-r text-[10px] leading-tight ${j === auj ? "bg-amber-300 font-bold text-nuit" : we ? "bg-slate-200 text-slate-600" : "text-slate-600"}`}>
                    <span className="text-[9px] uppercase">{etroit ? nom.slice(0, 1) : nom.slice(0, 3)}</span><span className="text-xs font-semibold">{d.getDate()}</span>
                  </div>
                );
              })}
            </div>
            {[["occ", "Occupées", donnees.occTot, true], ["arr", "Arrivées", donnees.arr, false], ["dep", "Départs", donnees.dep, false]].map(([cle, libelle, valeurs, avecTaux]) => (
              <div key={cle} className="sticky z-30 flex border-b bg-white text-[11px]" style={{ top: TOP[cle], height: HAUT_SYN }}>
                <div className="sticky left-0 z-40 flex shrink-0 items-center justify-between border-r bg-slate-100 px-2 font-semibold text-nuit" style={{ width: gauche }}>
                  <span>{libelle}</span>{avecTaux && <span className="text-[10px] font-normal text-slate-500">/ {donnees.total}</span>}
                </div>
                {valeurs.map((n, i) => {
                  const taux = donnees.total ? n / donnees.total : 0;
                  return <div key={i} style={{ ...cellule, ...(avecTaux ? { backgroundColor: `rgba(30,144,255,${Math.min(0.55, taux * 0.6)})` } : {}) }} title={avecTaux ? `${n} / ${donnees.total} chambres occupées (${Math.round(taux * 100)} %)` : `${n} ${libelle.toLowerCase()}`}
                    className={`flex shrink-0 items-center justify-center border-r tabular-nums ${n === 0 ? "text-slate-300" : "font-bold text-nuit"} ${i === idxAuj ? "bg-amber-100" : ""}`}>{n}</div>;
                })}
              </div>
            ))}
            {/* ===== CORPS : groupes et lignes de chambres ===== */}
            <div className="relative bg-white">
              {/* Habillage de la grille (derrière les barres) : traits de jours, week-ends, jours passés, aujourd'hui */}
              <div className="pointer-events-none absolute bottom-0 top-0 z-[1]" style={{ left: gauche, width: largeurGrille, backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${L - 1}px, #e2e8f0 ${L - 1}px, #e2e8f0 ${L}px)` }}>
                {liste.map((j, i) => [0, 6].includes(new Date(`${j}T12:00:00`).getDay()) && <div key={j} className="absolute bottom-0 top-0 bg-slate-100/70" style={{ left: i * L, width: L }} />)}
                {idxAuj > 0 && <div className="absolute bottom-0 left-0 top-0 bg-slate-300/25" style={{ width: Math.min(idxAuj, jours) * L }} />}
                {idxAuj >= 0 && idxAuj < jours && <div className="absolute bottom-0 top-0 bg-amber-200/30" style={{ left: idxAuj * L, width: L }}><div className="absolute bottom-0 left-1/2 top-0 w-0.5 -translate-x-1/2 bg-amber-500" /></div>}
              </div>
              {donnees.groupes.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Aucune chambre ne correspond à ces filtres.</p>}
              {donnees.groupes.map((g) => {
                const ferme = repliees.has(g.cle);
                return (
                  <div key={g.cle}>
                    <div className="relative z-[2] flex border-b border-slate-300 bg-slate-100" style={{ height: HAUT_GROUPE }}>
                      <button type="button" onClick={() => basculer(g.cle)} aria-expanded={!ferme} className="sticky left-0 z-20 flex shrink-0 items-center gap-1 border-r bg-slate-200 px-2 text-left text-xs font-bold text-nuit hover:bg-sky-100" style={{ width: gauche }}>
                        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${ferme ? "-rotate-90" : ""}`} /><span className="truncate">{g.cle}</span><span className="ml-auto shrink-0 text-[10px] font-normal text-slate-600">{g.chambres.length}</span>
                      </button>
                      {g.occ.map((n, i) => <div key={i} style={cellule} className={`flex shrink-0 items-center justify-center border-r border-slate-200 text-[10px] tabular-nums ${n ? "font-semibold text-slate-700" : "text-slate-300"}`}>{n}</div>)}
                    </div>
                    {!ferme && g.chambres.map((c) => (
                      <div key={c.id} className="relative z-[2]">
                        <LigneChambre ch={c} L={L} gauche={gauche} jours={jours} idxAuj={idxAuj} jourDe={jourDe} selectionId={selectionne} droit={droit} onDetail={onDetail} onNouvelle={onNouvelle} />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            {/* ===== PIED FIGÉ : taux d'occupation du jour ===== */}
            <div className="sticky bottom-0 z-30 flex border-t-2 border-slate-300 bg-slate-100 text-[10px]" style={{ height: HAUT_SYN }}>
              <div className="sticky left-0 z-40 flex shrink-0 items-center border-r bg-slate-200 px-2 font-semibold text-nuit" style={{ width: gauche }}>Taux d'occupation</div>
              {donnees.occTot.map((n, i) => <div key={i} style={cellule} className={`flex shrink-0 items-center justify-center border-r tabular-nums ${i === idxAuj ? "bg-amber-100 font-bold" : ""}`}>{donnees.total ? Math.round((100 * n) / donnees.total) : 0}%</div>)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
