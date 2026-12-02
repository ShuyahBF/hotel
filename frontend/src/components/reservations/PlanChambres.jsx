// Plan des chambres : grille chambres × jours, barres de séjours colorées par statut (couleur + texte), colonne des chambres figée.
// Clic sur une barre = détail ; clic sur une case vide = nouvelle réservation pré-remplie (chambre + date).
import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarClock } from "lucide-react";
import { get } from "../../lib/api";
import { ajouterJours, aujourdhui, nuitsEntre } from "../../lib/format";
import { BoutonActualiser } from "../Boutons";
import { Liste } from "../Champs";
import Chargement from "../Chargement";
import { STATUT_RESA, STATUT_CHAMBRE } from "../../lib/constantes";

const LARGEUR = 46; // largeur d'un jour (px)
const NOMS_JOURS = ["D", "L", "M", "M", "J", "V", "S"];

export default function PlanChambres({ onDetail, onNouvelle, version }) {
  const [debut, setDebut] = useState(ajouterJours(aujourdhui(), -2));
  const [jours, setJours] = useState(21);
  const [plan, setPlan] = useState(null);
  const [erreur, setErreur] = useState("");
  const charger = useCallback(() => get("/reservations/plan", { debut, jours }).then((p) => { setPlan(p); setErreur(""); return p.chambres.length; }).catch((e) => { setErreur(e.message); throw e; }), [debut, jours]);
  useEffect(() => { charger().catch(() => {}); }, [charger, version]);

  const liste = Array.from({ length: jours }, (_, i) => ajouterJours(debut, i));
  const auj = aujourdhui();
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button onClick={() => setDebut(ajouterJours(debut, -jours))} className="flex h-9 w-9 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50" aria-label="Période précédente" title="Période précédente"><ChevronLeft className="h-4 w-4" /></button>
        <button onClick={() => setDebut(ajouterJours(auj, -2))} className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm ring-1 ring-slate-300 hover:bg-slate-50"><CalendarClock className="h-4 w-4" />Aujourd'hui</button>
        <button onClick={() => setDebut(ajouterJours(debut, jours))} className="flex h-9 w-9 items-center justify-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50" aria-label="Période suivante" title="Période suivante"><ChevronRight className="h-4 w-4" /></button>
        <div className="w-40"><Liste value={jours} onChange={(e) => setJours(Number(e.target.value))} options={[{ valeur: 14, libelle: "14 jours" }, { valeur: 21, libelle: "21 jours" }, { valeur: 30, libelle: "30 jours" }]} aria-label="Nombre de jours" /></div>
        <BoutonActualiser libelle="Plan des chambres" onActualiser={charger} resultat={(n) => `Plan actualisé : ${n} chambre(s).`} />
        <ul className="ml-auto flex flex-wrap gap-1.5 text-[11px]" aria-label="Légende">
          {Object.entries(STATUT_RESA).filter(([k]) => !["annulee", "no_show"].includes(k)).map(([k, v]) => <li key={k} className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${v.classe}`}>{v.libelle}</li>)}
        </ul>
      </div>
      {erreur && <p className="mb-2 text-sm text-rose-700">{erreur}</p>}
      {!plan ? <Chargement /> : (
        <div className="overflow-auto rounded-xl border bg-white defile-fin" style={{ maxHeight: "70vh" }}>
          <div style={{ width: 150 + jours * LARGEUR }}>
            {/* En-tête des jours */}
            <div className="sticky top-0 z-20 flex border-b bg-slate-50">
              <div className="sticky left-0 z-30 flex h-10 shrink-0 items-center border-r bg-slate-50 px-3 text-xs font-semibold uppercase text-slate-500" style={{ width: 150 }}>Chambre</div>
              {liste.map((j) => {
                const d = new Date(`${j}T12:00:00`);
                return <div key={j} className={`flex h-10 shrink-0 flex-col items-center justify-center border-r text-[11px] ${j === auj ? "bg-amber-100 font-bold text-amber-800" : [0, 6].includes(d.getDay()) ? "bg-slate-100 text-slate-500" : "text-slate-600"}`} style={{ width: LARGEUR }}><span>{NOMS_JOURS[d.getDay()]}</span><span className="font-semibold">{d.getDate()}/{d.getMonth() + 1}</span></div>;
              })}
            </div>
            {plan.chambres.map((c) => (
              <div key={c.id} className="flex border-b">
                <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r bg-white px-3 py-1" style={{ width: 150, height: 40 }} title={`${c.nom} — ${STATUT_CHAMBRE[c.statut]?.libelle}`}>
                  <span className="truncate text-xs font-bold text-nuit">{c.numero}</span><span className="truncate text-[10px] text-slate-500">{c.nom}</span>
                </div>
                <div className="relative shrink-0" style={{ width: jours * LARGEUR, height: 40 }}>
                  {/* Cases vides cliquables */}
                  {liste.map((j, i) => <button key={j} type="button" aria-label={`Réserver la chambre ${c.numero} le ${j}`} onClick={() => onNouvelle?.({ chambre_id: c.id, arrivee: j < auj ? auj : j })} className={`absolute top-0 h-full border-r hover:bg-sky-100/70 ${j === auj ? "bg-amber-50" : ""}`} style={{ left: i * LARGEUR, width: LARGEUR }} />)}
                  {/* Barres de séjours */}
                  {c.sejours.map((s) => {
                    const a = s.arrivee < debut ? debut : s.arrivee;
                    const fin = ajouterJours(debut, jours);
                    const d = s.depart > fin ? fin : s.depart;
                    const x = nuitsEntre(debut, a) * LARGEUR + 2, w = Math.max(1, nuitsEntre(a, d)) * LARGEUR - 4;
                    return (
                      <button key={s.id} type="button" onClick={() => onDetail?.(s.id)} title={`${s.code} · ${s.client} · ${STATUT_RESA[s.statut]?.libelle}`}
                        className={`absolute top-1 z-[5] flex h-[30px] items-center truncate rounded-md px-1.5 text-left text-[11px] font-semibold shadow-sm ring-1 hover:brightness-95 ${STATUT_RESA[s.statut]?.classe}`} style={{ left: x, width: w }}>
                        <span className="truncate">{s.client}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
