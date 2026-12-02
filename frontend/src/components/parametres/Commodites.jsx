// Rubrique « Commodités » : catalogue groupé par catégorie, ajout et suppression (la ventilation standard est verrouillée).
import React, { useCallback, useEffect, useState } from "react";
import { Lock, Plus, Trash2 } from "lucide-react";
import { del, get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import Chargement from "../Chargement";
import { IconeCommodite } from "../Commodites";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Grille, Liste, Section } from "../Champs";

const ICONES = ["check", "wifi", "tv", "coffee", "wine", "car", "sun", "shield-check", "waves", "dumbbell", "sofa", "snowflake"];
const CATEGORIES = ["Confort", "Connectivité et divertissement", "Restauration", "Salle de bain", "Équipements", "Services de l'hôtel"];

export default function Commodites({ ecriture }) {
  const [liste, setListe] = useState(null);
  const [n, setN] = useState({ libelle: "", categorie: "Équipements", icone: "check" });
  const charger = useCallback(() => get("/commodites").then((l) => { setListe(l); return l.length; }), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!liste) return <Chargement />;
  const groupes = liste.reduce((g, c) => ({ ...g, [c.categorie]: [...(g[c.categorie] || []), c] }), {});
  const supprimer = (c) => { if (window.confirm(`Supprimer la commodité « ${c.libelle} » ? Elle sera retirée de toutes les chambres.`)) avecAvis("Suppression en cours…", () => del(`/commodites/${c.code}`), "Commodité supprimée.").then(charger).catch(() => {}); };
  const ajouter = () => avecAvis("Ajout de la commodité en cours…", () => post("/commodites", n), "Commodité ajoutée.").then(() => { setN({ ...n, libelle: "" }); return charger(); }).catch(() => {});
  return (
    <div className="space-y-4">
      <BoutonActualiser onActualiser={charger} libelle="Commodités" />
      {Object.entries(groupes).map(([cat, items]) => (
        <Section key={cat} titre={`${cat} (${items.length})`} couleur="cyan">
          <ul className="grid gap-1.5 sm:grid-cols-2">{items.map((c) => (
            <li key={c.code} className="flex items-center gap-2 rounded-lg bg-white p-2 text-sm ring-1 ring-slate-200">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700"><IconeCommodite nom={c.icone} /></span><span className="flex-1">{c.libelle}</span>
              {c.standard ? <span title="Standard dans toutes les chambres" className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Lock className="h-3.5 w-3.5" />Standard</span>
                : ecriture && <BoutonIcone icone={Trash2} titre={`Supprimer ${c.libelle}`} couleur="rouge" onClick={() => supprimer(c)} />}
            </li>))}</ul>
        </Section>))}
      {ecriture && (
        <Section titre="Ajouter une commodité" icone={Plus} couleur="vert">
          <Grille colonnes={3}>
            <Champ label="Libellé" requis><Entree value={n.libelle} onChange={(e) => setN({ ...n, libelle: e.target.value })} /></Champ>
            <Champ label="Catégorie"><Liste value={n.categorie} onChange={(e) => setN({ ...n, categorie: e.target.value })} options={[...new Set([...CATEGORIES, ...Object.keys(groupes)])]} /></Champ>
            <Champ label="Pictogramme"><Liste value={n.icone} onChange={(e) => setN({ ...n, icone: e.target.value })} options={ICONES} /></Champ>
          </Grille>
          <div className="mt-3"><BoutonPrincipal icone={Plus} disabled={n.libelle.trim().length < 2} onClick={ajouter}>Ajouter</BoutonPrincipal></div>
        </Section>)}
    </div>
  );
}
