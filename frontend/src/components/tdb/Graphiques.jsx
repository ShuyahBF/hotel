// Petits graphiques recharts réutilisés par le tableau de bord (couleurs de la charte SAWALI, textes en français).
import React from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fcfa, nombre } from "../../lib/format";

export const COULEURS = ["#1E90FF", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#0E1F3D", "#f97316"];

// Carte de graphique : titre + pictogramme + contenu
export function Carte({ titre, icone: Icone, children, className = "" }) {
  return (
    <section className={`rounded-xl border bg-white p-3 shadow-sm ${className}`}>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-nuit">{Icone && <Icone className="h-4 w-4 text-brand" />}{titre}</h3>
      {children}
    </section>
  );
}

// Beignet de répartition ; `donnees` = [{nom, valeur}] ; `montant` = affiche en FCFA
export function Beignet({ donnees, montant = false }) {
  const d = (donnees || []).filter((x) => x.valeur > 0);
  if (!d.length) return <p className="py-8 text-center text-sm text-slate-400">Aucune donnée sur la période.</p>;
  const fmt = montant ? fcfa : nombre;
  return (
    <div className="h-56" role="img" aria-label={`Répartition : ${d.map((x) => `${x.nom} ${fmt(x.valeur)}`).join(", ")}`}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={d} dataKey="valeur" nameKey="nom" innerRadius={42} outerRadius={72} paddingAngle={2} isAnimationActive={false}>
            {d.map((_, i) => <Cell key={i} fill={COULEURS[i % COULEURS.length]} />)}
          </Pie>
          <Tooltip formatter={(v, n) => [fmt(v), n]} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

// Barres horizontales ; `donnees` = [{nom, valeur}]
export function Barres({ donnees, montant = false, couleur = "#1E90FF" }) {
  const d = donnees || [];
  if (!d.length) return <p className="py-8 text-center text-sm text-slate-400">Aucune donnée sur la période.</p>;
  const fmt = montant ? fcfa : nombre;
  return (
    <div style={{ height: Math.max(160, d.length * 34 + 30) }} role="img" aria-label={`Classement : ${d.map((x) => `${x.nom} ${fmt(x.valeur)}`).join(", ")}`}>
      <ResponsiveContainer>
        <BarChart data={d} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => nombre(v)} />
          <YAxis type="category" dataKey="nom" width={118} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v) => [fmt(v), ""]} />
          <Bar dataKey="valeur" isAnimationActive={false} fill={couleur} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
