// Onglet « Pointages » : tableau des pointages sur une période, avec heures travaillées et total.
import React, { useCallback, useEffect, useState } from "react";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { aujourdhui } from "../../lib/format";
import { dateHeureLocale } from "../../lib/format";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import { BoutonActualiser } from "../Boutons";
import { Entree, Champ } from "../Champs";
import MonPointage from "./MonPointage";

export default function Pointages() {
  const [du, setDu] = useState(aujourdhui(-30));
  const [au, setAu] = useState(aujourdhui());
  const [lignes, setLignes] = useState(null);
  const charger = useCallback(() => get("/pointages", { du, au }).then((l) => { setLignes(l.map((p) => ({ ...p, id: p.id }))); return l.length; }), [du, au]);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  const colonnes = [
    { cle: "agent", titre: "Agent", type: "texte" },
    { cle: "role", titre: "Rôle", type: "texte" },
    { cle: "debut", titre: "Arrivée", type: "date", rendu: (p) => dateHeureLocale(p.debut) },
    { cle: "fin", titre: "Départ", type: "date", rendu: (p) => (p.fin ? dateHeureLocale(p.fin) : <span className="text-emerald-700 font-semibold">● En poste</span>) },
    { cle: "heures", titre: "Heures", type: "nombre", total: true, rendu: (p) => p.heures.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) },
  ];
  return (
    <div className="space-y-4">
      <MonPointage />
      <div className="flex flex-wrap items-end gap-2">
        <Champ label="Du"><Entree type="date" value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
        <Champ label="Au"><Entree type="date" value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
        <BoutonActualiser onActualiser={charger} libelle="Pointages" />
      </div>
      {lignes ? <DataTable colonnes={colonnes} lignes={lignes} vide="Aucun pointage sur cette période." /> : <Chargement />}
    </div>
  );
}
