// Pastille d'état : texte + pictogramme + couleur (jamais la couleur seule). `table` = un dictionnaire de constantes.js
import React from "react";
import { Ban, BedDouble, CalendarCheck, CheckCircle2, Circle, CircleDollarSign, Clock, FileText, ListTodo, Loader, LogOut, Receipt, Sparkles, Undo2, UserX, Wrench, XCircle } from "lucide-react";

// Icônes disponibles pour les pastilles d'état (seules celles-ci sont embarquées dans le site)
const Icones = { Ban, BedDouble, CalendarCheck, CheckCircle2, Circle, CircleDollarSign, Clock, FileText, ListTodo, Loader, LogOut, Receipt, Sparkles, Undo2, UserX, Wrench, XCircle };

export default function Etat({ table, valeur, className = "" }) {
  const e = table[valeur] || { libelle: valeur || "—", classe: "bg-slate-100 text-slate-700 ring-slate-300", icone: "Circle" };
  const Icone = Icones[e.icone] || Icones.Circle;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${e.classe} ${className}`}>
      <Icone className="h-3 w-3" aria-hidden="true" />{e.libelle}
    </span>
  );
}
