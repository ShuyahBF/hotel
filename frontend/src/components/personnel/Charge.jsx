// Onglet « Charge de travail » : prestations par agent (tableau + graphique).
import React, { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { aujourdhui } from "../../lib/format";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import { BoutonActualiser } from "../Boutons";
import { Champ, Entree } from "../Champs";

export default function Charge() {
  const [du, setDu] = useState(aujourdhui(-30));
  const [au, setAu] = useState(aujourdhui());
  const [lignes, setLignes] = useState(null);
  const charger = useCallback(() => get("/personnel/charge", { du, au }).then((l) => { setLignes(l.map((x, i) => ({ ...x, id: i }))); return l.length; }), [du, au]);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  const colonnes = [
    { cle: "agent", titre: "Agent", type: "texte" },
    { cle: "role", titre: "Rôle", type: "texte" },
    { cle: "termine", titre: "Terminées", type: "nombre", total: true },
    { cle: "en_cours", titre: "En cours", type: "nombre", total: true },
    { cle: "a_faire", titre: "À faire", type: "nombre", total: true },
    { cle: "annule", titre: "Annulées", type: "nombre", total: true },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Champ label="Du"><Entree type="date" value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
        <Champ label="Au"><Entree type="date" value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
        <BoutonActualiser onActualiser={charger} libelle="Charge de travail" />
      </div>
      {!lignes ? <Chargement /> : lignes.length === 0 ? <DataTable colonnes={colonnes} lignes={[]} vide="Aucune prestation sur cette période." /> : (<>
        <div className="h-72 rounded-xl border bg-white p-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={lignes}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="agent" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
              <Bar dataKey="termine" name="Terminées" stackId="a" fill="#10b981" /><Bar dataKey="en_cours" name="En cours" stackId="a" fill="#1e90ff" /><Bar dataKey="a_faire" name="À faire" stackId="a" fill="#f59e0b" /></BarChart>
          </ResponsiveContainer>
        </div>
        <DataTable colonnes={colonnes} lignes={lignes} />
      </>)}
    </div>
  );
}
