// Personnel : équipe et comptes, planning hebdomadaire, pointages, charge de travail.
import React, { useState } from "react";
import { BarChart3, CalendarRange, Clock3, UsersRound } from "lucide-react";
import { titreMenu } from "../../lib/titreMenu";
import PageEntete from "../../components/PageEntete";
import Equipe from "../../components/personnel/Equipe";
import Planning from "../../components/personnel/Planning";
import Pointages from "../../components/personnel/Pointages";
import Charge from "../../components/personnel/Charge";

const ONGLETS = [
  { cle: "equipe", libelle: "Équipe", icone: UsersRound },
  { cle: "planning", libelle: "Planning", icone: CalendarRange },
  { cle: "pointages", libelle: "Pointages", icone: Clock3 },
  { cle: "charge", libelle: "Charge de travail", icone: BarChart3 },
];

export default function Personnel() {
  const [onglet, setOnglet] = useState("equipe");
  return (
    <div>
      <PageEntete icone={UsersRound} couleur="violet" titre="Personnel" description="Équipe, planning, pointages et charge de travail." />
      <div className="mb-4 flex gap-1 overflow-x-auto border-b" role="tablist">
        {ONGLETS.map((o) => (
          <button key={o.cle} role="tab" aria-selected={onglet === o.cle} onClick={() => setOnglet(o.cle)}
            className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm font-medium ${onglet === o.cle ? "border-brand bg-white text-brand" : "border-transparent text-slate-600 hover:bg-slate-100"}`}>
            <o.icone className="h-4 w-4" />{titreMenu(o.libelle)}
          </button>))}
      </div>
      {onglet === "equipe" && <Equipe />}
      {onglet === "planning" && <Planning />}
      {onglet === "pointages" && <Pointages />}
      {onglet === "charge" && <Charge />}
    </div>
  );
}
