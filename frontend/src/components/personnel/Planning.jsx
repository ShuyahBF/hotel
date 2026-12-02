// Onglet « Planning » : grille d'une semaine (lundi → dimanche), une liste déroulante par case, enregistrée à la volée.
import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { get, put } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, ajouterJours, dateFr, jourCourt } from "../../lib/format";
import { EQUIPES } from "../../lib/constantes";
import Chargement from "../Chargement";
import { BoutonActualiser, BoutonIcone } from "../Boutons";

export default function Planning() {
  const { peut } = useAuth();
  const ecriture = peut("personnel", true);
  const [debut, setDebut] = useState(aujourdhui());
  const [plan, setPlan] = useState(null);
  const charger = useCallback(() => get("/planning", { debut }).then((p) => { setPlan(p); return p.lignes.length; }), [debut]);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  // Change l'équipe d'un agent pour un jour (mise à jour locale immédiate, toast de résultat)
  const changer = async (ligne, idx, equipe) => {
    const jour = plan.jours[idx];
    const id = toast.loading("Enregistrement du planning en cours…");
    try {
      await put("/planning", { utilisateur_id: ligne.utilisateur_id, jour, equipe });
      setPlan((p) => ({ ...p, lignes: p.lignes.map((l) => (l === ligne ? { ...l, equipes: l.equipes.map((e, k) => (k === idx ? equipe || null : e)) } : l)) }));
      toast.success(`Planning mis à jour (${dateFr(jour)}).`, { id });
    } catch (e) { toast.error(e.message, { id }); }
  };
  if (!plan) return <Chargement />;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <BoutonIcone icone={ChevronLeft} titre="Semaine précédente" onClick={() => setDebut(ajouterJours(plan.jours[0], -7))} />
        <span className="min-w-[180px] text-center text-sm font-semibold text-nuit">Semaine du {dateFr(plan.jours[0])} au {dateFr(plan.jours[6])}</span>
        <BoutonIcone icone={ChevronRight} titre="Semaine suivante" onClick={() => setDebut(ajouterJours(plan.jours[0], 7))} />
        <button onClick={() => setDebut(aujourdhui())} className="rounded-lg bg-white px-3 py-2 text-xs font-semibold ring-1 ring-slate-300">Cette semaine</button>
        <BoutonActualiser onActualiser={charger} libelle="Planning" />
      </div>
      <div className="overflow-x-auto rounded-xl border bg-white defile-fin">
        <table className="tbl w-full min-w-[820px] text-sm">
          <thead><tr><th className="bg-slate-50 px-3 py-2 text-left text-xs uppercase text-slate-500">Agent</th>
            {plan.jours.map((j) => <th key={j} className="bg-slate-50 px-2 py-2 text-center text-xs capitalize text-slate-500">{jourCourt(j)}</th>)}</tr></thead>
          <tbody>
            {plan.lignes.map((l) => (
              <tr key={l.utilisateur_id}>
                <td className="border-b bg-white px-3 py-2"><span className="block font-medium">{l.agent}</span><span className="text-[11px] text-slate-500">{l.role}</span></td>
                {l.equipes.map((e, i) => (
                  <td key={i} className="border-b bg-white px-1.5 py-1.5">
                    {/* Couleur + texte de l'équipe (jamais la couleur seule) */}
                    <select value={e || ""} disabled={!ecriture} aria-label={`${l.agent}, ${jourCourt(plan.jours[i])}`} onChange={(ev) => changer(l, i, ev.target.value)}
                      className={`w-full rounded-md border-0 px-1 py-1.5 text-xs font-semibold ${e ? EQUIPES[e].classe : "bg-white text-slate-400 ring-1 ring-slate-200"}`}>
                      <option value="">—</option>
                      {Object.entries(EQUIPES).map(([k, v]) => <option key={k} value={k}>{v.libelle}</option>)}
                    </select>
                  </td>))}
              </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
