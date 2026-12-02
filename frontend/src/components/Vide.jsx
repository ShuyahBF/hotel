// Page / bloc vide ou erreur de chargement, avec pictogramme
import React from "react";
import { Inbox } from "lucide-react";

export default function Vide({ icone: Icone = Inbox, titre = "Rien à afficher", texte }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center text-slate-500">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100"><Icone className="h-6 w-6 text-slate-400" /></span>
      <p className="font-display font-semibold text-slate-700">{titre}</p>
      {texte && <p className="max-w-sm text-sm">{texte}</p>}
    </div>
  );
}
