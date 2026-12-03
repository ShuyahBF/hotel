// Page publique « Menu du jour » (/menu) : lien partagé aux clients ; sans connexion, sans donnée personnelle.
import React, { useEffect, useState } from "react";
import { UtensilsCrossed } from "lucide-react";
import { get } from "../../lib/api";
import { fcfa, dateFr } from "../../lib/format";

export default function MenuDuJour() {
  const [d, setD] = useState(null);
  const [erreur, setErreur] = useState(false);

  // Chargement du menu publié du jour
  useEffect(() => { get("/public/menu").then(setD).catch(() => setErreur(true)); }, []);

  const menu = d?.menu;
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-nuit px-4 py-6 text-center text-white">
        <h1 className="font-display text-xl font-bold">{d?.hotel || "Notre hôtel"}</h1>
        {d?.slogan && <p className="mt-1 text-sm text-slate-300">{d.slogan}</p>}
      </header>
      <main className="mx-auto max-w-xl px-4 py-6">
        {erreur && <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-600 shadow-sm">Le menu est momentanément indisponible. Réessayez dans un instant.</p>}
        {d && !menu && (
          <div className="rounded-xl bg-white p-8 text-center shadow-sm">
            <UtensilsCrossed className="mx-auto h-12 w-12 text-slate-300" />
            <h2 className="mt-3 font-display font-semibold text-nuit">Pas de menu publié aujourd'hui</h2>
            <p className="mt-1 text-sm text-slate-600">Le menu du jour n'est pas encore disponible. Renseignez-vous auprès de la réception.</p>
          </div>
        )}
        {menu && (
          <div className="space-y-4">
            <div className="rounded-xl border-l-4 border-brand bg-white p-4 shadow-sm">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-nuit"><UtensilsCrossed className="h-5 w-5 text-brand" />{menu.titre}</h2>
              <p className="text-sm text-slate-500">{dateFr(menu.date)}</p>
              {menu.note && <p className="mt-2 text-sm text-slate-700">{menu.note}</p>}
            </div>
            {menu.groupes.map((g) => (
              <section key={g.categorie} className="rounded-xl bg-white p-4 shadow-sm">
                <h3 className="mb-2 font-display text-sm font-semibold uppercase tracking-wide text-brand">{g.libelle}</h3>
                <ul className="divide-y divide-slate-100">
                  {g.plats.map((p, i) => {
                    const dispo = p.disponible !== false;
                    return (
                      <li key={i} className="flex items-start justify-between gap-3 py-2">
                        <div className={dispo ? "" : "text-slate-400 line-through"}>
                          <p className="text-sm font-medium">{p.nom}</p>
                          {p.description && <p className="text-xs text-slate-500">{p.description}</p>}
                          {!dispo && <span className="text-xs no-underline">Épuisé</span>}
                        </div>
                        <span className={`whitespace-nowrap text-sm font-semibold tabular-nums ${dispo ? "text-nuit" : "text-slate-400 line-through"}`}>{p.prix ? fcfa(p.prix) : ""}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
