// Carte « Mon pointage » : arrivée / départ du membre du personnel connecté + derniers pointages.
import React, { useCallback, useEffect, useState } from "react";
import { Clock3, LogIn, LogOut } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { dateHeureLocale } from "../../lib/format";
import { BoutonPrincipal, BoutonActualiser } from "../Boutons";

export default function MonPointage() {
  const [etat, setEtat] = useState(null);
  const charger = useCallback(() => get("/pointages/moi").then((e) => { setEtat(e); return e.historique.length; }), []);
  useEffect(() => { charger().catch(() => {}); }, [charger]);
  if (!etat) return null;
  // Pointe l'arrivée ou le départ avec toast « en cours » puis résultat
  const agir = () => avecAvis(etat.en_poste ? "Pointage du départ en cours…" : "Pointage de l'arrivée en cours…",
    () => post(etat.en_poste ? "/pointages/moi/depart" : "/pointages/moi/arrivee").then(setEtat),
    etat.en_poste ? "Départ pointé." : "Arrivée pointée.").catch(() => {});
  return (
    <section className="rounded-xl border-l-4 border-amber-500 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Clock3 className="h-5 w-5" /></span>
        <div className="flex-1"><h3 className="font-display font-semibold text-nuit">Mon pointage</h3>
          <p className="text-sm text-slate-500">{etat.en_poste ? `En poste depuis ${dateHeureLocale(etat.debut)}` : "Vous n'êtes pas en poste."}</p></div>
        <BoutonActualiser onActualiser={charger} libelle="Pointages" />
        <BoutonPrincipal icone={etat.en_poste ? LogOut : LogIn} couleur={etat.en_poste ? "rouge" : "vert"} onClick={agir}>{etat.en_poste ? "Pointer mon départ" : "Pointer mon arrivée"}</BoutonPrincipal>
      </div>
      {etat.historique.length > 0 && (
        <ul className="mt-3 divide-y text-sm">{etat.historique.slice(0, 5).map((p) => (
          <li key={p.id} className="flex justify-between py-1.5"><span>{dateHeureLocale(p.debut)}</span><span className="text-slate-500">{p.fin ? `→ ${dateHeureLocale(p.fin)}` : "en cours"}</span></li>))}</ul>)}
    </section>
  );
}
