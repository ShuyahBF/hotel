// Rubriques en lecture : modèles de messages, journal d'audit, nouveautés (règle 5), à propos / version.
import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, MessageCircle, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { dateHeureLocale } from "../../lib/format";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import Version from "../Version";
import { BoutonActualiser } from "../Boutons";

// Modèles de messages (la gestion se fait dans le Centre de messagerie)
export function Modeles() {
  const [l, setL] = useState(null);
  useEffect(() => { get("/messagerie/modeles").then(setL).catch(erreur); }, []);
  if (!l) return <Chargement />;
  return (
    <div className="space-y-3">
      <Link to="/portail/messagerie" className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" />Ouvrir le Centre de messagerie</Link>
      <DataTable colonnes={[{ cle: "nom", titre: "Modèle", type: "texte" }, { cle: "corps", titre: "Texte", type: "texte", classe: "whitespace-normal min-w-[300px]" }]} lignes={l} />
    </div>
  );
}

// Journal d'audit des actions sensibles
export function Audit() {
  const [l, setL] = useState(null);
  const charger = useCallback(() => get("/audit", { limite: 300 }).then((r) => { setL(r); return r.length; }), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!l) return <Chargement />;
  return (
    <div className="space-y-3"><BoutonActualiser onActualiser={charger} libelle="Journal d'audit" />
      <DataTable colonnes={[
        { cle: "quand", titre: "Date et heure", type: "date", rendu: (a) => dateHeureLocale(a.quand) },
        { cle: "agent", titre: "Agent", type: "texte", rendu: (a) => a.agent || "—" },
        { cle: "action", titre: "Action", type: "texte" },
        { cle: "detail", titre: "Détail", type: "texte" }]} lignes={l} /></div>
  );
}

// Nouveautés : une carte par lot ; le bouton ouvre la rubrique où se règle la nouveauté
const RUBRIQUES = { "Établissement": "etablissement", "Identités visibles": "identites", "Mini-bar": "minibar", "Commodités": "commodites", "Paiement en ligne": "paiement", "Facturation et impression": "facturation" };
export function Nouveautes({ onOuvrir }) {
  const [d, setD] = useState(null);
  useEffect(() => { get("/parametres/nouveautes").then(setD).catch(erreur); }, []);
  if (!d) return <Chargement />;
  return (
    <div className="space-y-3">
      {d.nouveautes.map((n) => (
        <article key={n.lot} className={`rounded-xl border-l-4 bg-white p-4 shadow-sm ${n.lot === d.lot ? "border-brand" : "border-slate-300"}`}>
          <div className="flex flex-wrap items-center gap-2"><Sparkles className="h-4 w-4 text-brand" /><h3 className="font-display font-semibold text-nuit">{n.titre}</h3>
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">Lot {n.lot}{n.lot === d.lot ? " · courant" : ""}</span><span className="ml-auto text-xs text-slate-500">{n.date}</span></div>
          <p className="mt-1 text-sm text-slate-600">{n.description}</p>
          {RUBRIQUES[n.rubrique] && <button onClick={() => onOuvrir(RUBRIQUES[n.rubrique])} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-brand ring-1 ring-brand"><ExternalLink className="h-3.5 w-3.5" />Ouvrir la rubrique « {n.rubrique} »</button>}
        </article>))}
    </div>
  );
}

export function APropos() {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm"><h3 className="mb-2 font-display font-semibold text-nuit">Version déployée</h3>
      <p className="text-slate-700"><Version complet className="!text-sm" /></p></div>
  );
}
