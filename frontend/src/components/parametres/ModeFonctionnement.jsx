// Rubrique « Mode De Fonctionnement » (super-administrateur) : Basic, PRO ou Business. Le mode règle les fonctions disponibles
// pour tout l'hôtel : le serveur refuse ce qui n'est pas inclus et les menus correspondants disparaissent.
import React, { useState } from "react";
import { Briefcase, Check, Layers, Rocket, Sparkles } from "lucide-react";
import { get, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { BoutonPrincipal } from "../Boutons";
import { Section } from "../Champs";

// Contenu de chaque offre ; « à venir » = module annoncé, pas encore livré
const OFFRES = [
  { cle: "basic", titre: "Basic", icone: Layers, couleur: "border-slate-400", resume: "Le socle de l'hôtel",
    inclus: ["Chambres et appartements, réservations, Gantt", "Arrivées, départs, fiches clients", "Factures, proforma, caisse, taxes", "Services de chambre, personnel", "Messagerie interne, rapports"] },
  { cle: "pro", titre: "PRO", icone: Rocket, couleur: "border-brand", resume: "Basic + communication et paiement en ligne",
    inclus: ["Tout Basic", "Messagerie WhatsApp", "Paiement en ligne PawaPay", "Automations (notifications WhatsApp au responsable)", "Compte en temps réel sur le téléviseur de la chambre (code WhatsApp)"] },
  { cle: "business", titre: "Business", icone: Briefcase, couleur: "border-amber-500", resume: "PRO + services avancés",
    inclus: ["Tout PRO", "Comptes sociétés (City Ledger)", "Location de véhicules (à venir)", "Navette aéroport (à venir)", "Opérations de change (à venir)"] },
];

export default function ModeFonctionnement({ params, onEnregistre }) {
  const { setUser } = useAuth();
  const courant = params.mode_fonctionnement || "business";
  const [choix, setChoix] = useState(courant);

  // Applique le mode après confirmation, puis relit le profil pour mettre à jour les droits et le menu
  const appliquer = async () => {
    const nom = OFFRES.find((o) => o.cle === choix).titre;
    if (!window.confirm(`Passer l'hôtel en mode ${nom} ? Les fonctions non incluses seront masquées et refusées par le serveur pour tous les utilisateurs.`)) return;
    try {
      const p = await avecAvis("Changement de mode en cours…", () => put("/parametres", { mode_fonctionnement: choix }), `Mode ${nom} appliqué.`);
      onEnregistre?.(p);
      setUser(await get("/moi"));
    } catch { /* erreur déjà affichée */ }
  };

  return (
    <div className="space-y-4" data-testid="rubrique-mode">
      <div className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-amber-500" /><h2 className="font-display text-lg font-semibold text-nuit">Mode De Fonctionnement</h2></div>
      <p className="text-sm text-slate-600">Choisissez l'offre de l'hôtel. Seul le super-administrateur peut la changer.</p>
      <div className="grid gap-3 md:grid-cols-3">
        {OFFRES.map((o) => {
          const Pic = o.icone;
          const actif = choix === o.cle;
          return (
            <button key={o.cle} type="button" onClick={() => setChoix(o.cle)} aria-pressed={actif}
              className={`rounded-xl border-t-4 bg-white p-4 text-left shadow-sm ring-1 transition ${o.couleur} ${actif ? "ring-2 ring-brand" : "ring-slate-200 hover:ring-slate-300"}`}>
              <div className="mb-1 flex items-center gap-2"><Pic className="h-5 w-5 text-nuit" /><b className="font-display text-base text-nuit">{o.titre}</b>
                {courant === o.cle && <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Mode actuel</span>}</div>
              <p className="mb-2 text-xs text-slate-500">{o.resume}</p>
              <ul className="space-y-1">{o.inclus.map((i) => <li key={i} className="flex items-start gap-1.5 text-xs text-slate-700"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />{i}</li>)}</ul>
            </button>
          );
        })}
      </div>
      <Section titre="Appliquer" icone={Rocket} couleur="orange">
        <div className="flex flex-wrap items-center gap-3">
          <BoutonPrincipal icone={Check} disabled={choix === courant} onClick={appliquer}>Appliquer ce mode</BoutonPrincipal>
          {choix !== courant && <span className="text-xs font-medium text-amber-700">Choix non appliqué</span>}
        </div>
      </Section>
    </div>
  );
}
