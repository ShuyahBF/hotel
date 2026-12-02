// Pictogrammes des commodités (nom d'icône lucide envoyé par le serveur) et liste des commodités d'une chambre.
import React from "react";
import {
  Accessibility, Archive, ArrowUpDown, Ban, Bath, BellRing, Briefcase, Car, Check, Coffee, ConciergeBell, CookingPot, Croissant, Dumbbell, Fan, Flame,
  Lock, Microwave, Mountain, Phone, Plane, Plug, Refrigerator, Satellite, Shield, ShieldCheck, Shirt, ShowerHead, Snowflake, Sofa, Sparkles, Sun, Tv,
  WashingMachine, Waves, Wifi, Wind, Wine, Zap,
} from "lucide-react";

// Nom d'icône envoyé par le serveur (kebab-case) → composant. Seules ces icônes sont embarquées dans le site ; icône par défaut : coche.
const ICONES = {
  accessibility: Accessibility, archive: Archive, "arrow-up-down": ArrowUpDown, ban: Ban, bath: Bath, "bell-ring": BellRing, briefcase: Briefcase,
  car: Car, check: Check, coffee: Coffee, "concierge-bell": ConciergeBell, "cooking-pot": CookingPot, croissant: Croissant, dumbbell: Dumbbell, fan: Fan,
  flame: Flame, iron: Shirt, lock: Lock, microwave: Microwave, mountain: Mountain, phone: Phone, plane: Plane, plug: Plug, refrigerator: Refrigerator,
  satellite: Satellite, shield: Shield, "shield-check": ShieldCheck, shirt: Shirt, "shower-head": ShowerHead, snowflake: Snowflake, sofa: Sofa,
  sparkles: Sparkles, sun: Sun, tv: Tv, "washing-machine": WashingMachine, waves: Waves, wifi: Wifi, wind: Wind, wine: Wine, zap: Zap,
};

export function IconeCommodite({ nom, className = "h-4 w-4" }) {
  const C = ICONES[nom] || Check;
  return <C className={className} aria-hidden="true" />;
}

// Liste des commodités d'une chambre : `catalogue` = commodités du serveur, `codes` = celles de la chambre
export default function Commodites({ catalogue, codes, compact = false }) {
  const index = Object.fromEntries((catalogue || []).map((c) => [c.code, c]));
  const items = (codes || []).map((k) => index[k]).filter(Boolean);
  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {items.slice(0, 6).map((c) => (
          <span key={c.code} title={c.libelle} className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200"><IconeCommodite nom={c.icone} /></span>
        ))}
        {items.length > 6 && <span className="inline-flex h-7 items-center rounded-lg bg-slate-100 px-2 text-[11px] font-semibold text-slate-600">+{items.length - 6}</span>}
      </div>
    );
  }
  const groupes = items.reduce((g, c) => ({ ...g, [c.categorie]: [...(g[c.categorie] || []), c] }), {});
  return (
    <div className="space-y-3">
      {Object.entries(groupes).map(([cat, liste]) => (
        <div key={cat}>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{cat}</p>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {liste.map((c) => (
              <li key={c.code} className="flex items-center gap-2 text-sm text-slate-800">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200"><IconeCommodite nom={c.icone} /></span>{c.libelle}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
