// Rubrique « Mode De Fonctionnement » (super-administrateur) : Basic, PRO ou Business. Le mode règle les fonctions disponibles
// pour tout l'hôtel : le serveur refuse ce qui n'est pas inclus et les menus correspondants disparaissent.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Briefcase, Check, Layers, ListChecks, RefreshCw, Rocket, Sparkles, Undo2 } from "lucide-react";
import { get, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { BoutonPrincipal } from "../Boutons";
import { Interrupteur, Section } from "../Champs";

// Contenu de chaque offre ; « à venir » = module annoncé, pas encore livré
const OFFRES = [
  { cle: "basic", titre: "Basic", icone: Layers, couleur: "border-slate-400", resume: "Le socle de l'hôtel",
    inclus: ["Chambres et appartements, réservations, Gantt", "Arrivées, départs, fiches clients", "Factures, proforma, caisse, taxes", "Services de chambre, personnel", "Messagerie interne, rapports"] },
  { cle: "pro", titre: "PRO", icone: Rocket, couleur: "border-brand", resume: "Basic + communication et paiement en ligne",
    inclus: ["Tout Basic", "Messagerie WhatsApp", "Paiement en ligne PawaPay", "Automations (notifications WhatsApp au responsable)", "Compte en temps réel sur le téléviseur de la chambre (code WhatsApp)"] },
  { cle: "business", titre: "Business", icone: Briefcase, couleur: "border-amber-500", resume: "PRO + services avancés",
    inclus: ["Tout PRO", "Comptes sociétés (City Ledger)", "Location de véhicules", "Navette aéroport", "Opérations de change",
      "Restauration et room service (à venir)", "Blanchisserie et pressing (à venir)", "Salles de conférence (à venir)", "Téléphone et communications (à venir)", "Tarifs saisonniers (à venir)"] },
];

// Regroupement des modules dans la liste de cases à cocher (une clé inconnue va dans « Autres »)
const GROUPES = [
  { titre: "Communication", cles: ["whatsapp", "pawapay", "automations", "tv"] },
  { titre: "Business", cles: ["entreprises", "vehicules", "navette", "change"] },
  { titre: "Opérations", cles: ["restauration", "blanchisserie", "conferences", "saisonnier"] },
  { titre: "Autres", cles: [] },
];

export default function ModeFonctionnement({ params, onEnregistre }) {
  const { user, setUser } = useAuth();
  const superAdmin = user?.role === "super_admin";
  const courant = params.mode_fonctionnement || "business";
  const [choix, setChoix] = useState(courant);

  // --- Modules accordés selon la souscription (super-administrateur) ---
  const [cat, setCat] = useState(null);          // catalogue renvoyé par GET /api/modes
  const [perso, setPerso] = useState(false);     // true = la sélection remplace les modules du mode
  const [coches, setCoches] = useState([]);      // clés cochées
  const [modifie, setModifie] = useState(false); // « Modifié, non enregistré »

  // Relit le catalogue et réinitialise la sélection sur l'état actuel du serveur
  const charger = useCallback(async () => {
    try {
      const c = await get("/modes");
      setCat(c);
      setPerso(!!c.personnalise);
      setCoches(Object.entries(c.fonctions).filter(([, f]) => f.actif).map(([k]) => k));
      setModifie(false);
    } catch { /* erreur déjà affichée par le client HTTP */ }
  }, []);
  useEffect(() => { if (superAdmin) charger(); }, [superAdmin, charger]);

  // Modules regroupés ; toute clé absente des groupes connus tombe dans « Autres »
  const groupes = useMemo(() => {
    if (!cat) return [];
    const cles = Object.keys(cat.fonctions);
    const connues = new Set(GROUPES.flatMap((g) => g.cles));
    return GROUPES.map((g) => ({ ...g, cles: g.titre === "Autres" ? cles.filter((k) => !connues.has(k)) : g.cles.filter((k) => cles.includes(k)) })).filter((g) => g.cles.length);
  }, [cat]);

  const basculer = (cle, val) => { setCoches((l) => (val ? [...new Set([...l, cle])] : l.filter((k) => k !== cle))); setModifie(true); };
  const changerPerso = (val) => { setPerso(val); setModifie(true); };

  // Enregistre la sélection (ou revient aux modules du mode) après confirmation, puis relit droits et menus
  const appliquerModules = async (retour = false) => {
    const msg = retour || !perso
      ? "Revenir aux modules du mode choisi ? La sélection personnalisée sera supprimée."
      : `Accorder ${coches.length} module(s) à l'hôtel ? Les autres seront masqués et refusés par le serveur pour tous les utilisateurs.`;
    if (!window.confirm(msg)) return;
    try {
      const corps = retour || !perso ? { modules_accordes: null } : { modules_accordes: coches };
      const p = await avecAvis("Enregistrement des modules en cours…", () => put("/parametres", corps), retour || !perso ? "Modules du mode rétablis." : "Modules accordés enregistrés.");
      onEnregistre?.(p);
      setUser(await get("/moi"));
      await charger();
    } catch { /* erreur déjà affichée */ }
  };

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
      {superAdmin && (
        <Section titre="Modules Accordés (Souscription)" icone={ListChecks} couleur="brand">
          <p className="mb-3 text-xs text-slate-600">Cochez les modules accordés à l'hôtel selon sa souscription. Quand la personnalisation est active, cette sélection remplace les modules du mode.</p>
          {!cat ? <p className="text-sm text-slate-500">Chargement des modules…</p> : (
            <div className="space-y-4">
              <Interrupteur checked={perso} onChange={changerPerso} label="Personnaliser les modules (remplace le mode)" aide={perso ? "Seuls les modules cochés ci-dessous sont accordés." : "Les modules du mode choisi s'appliquent."} />
              <div className="grid gap-4 md:grid-cols-2">
                {groupes.map((g) => (
                  <fieldset key={g.titre} disabled={!perso} className={`rounded-lg border border-slate-200 p-3 ${perso ? "" : "opacity-60"}`}>
                    <legend className="px-1 font-display text-sm font-semibold text-nuit">{g.titre}</legend>
                    <ul className="space-y-1.5">
                      {g.cles.map((k) => (
                        <li key={k}>
                          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
                            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand" checked={coches.includes(k)} onChange={(e) => basculer(k, e.target.checked)} />
                            <span>{cat.fonctions[k].libelle}<span className="block text-[11px] text-slate-500">Mode minimal : {cat.fonctions[k].mode_minimal}</span></span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </fieldset>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <BoutonPrincipal icone={Check} disabled={!modifie} onClick={() => appliquerModules(false)}>Enregistrer les modules</BoutonPrincipal>
                {cat.personnalise && <button type="button" onClick={() => appliquerModules(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><Undo2 className="h-4 w-4" />Revenir aux modules du mode</button>}
                <button type="button" onClick={() => avecAvis("Actualisation des modules en cours…", charger, "Modules actualisés.").catch(() => {})} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><RefreshCw className="h-4 w-4" />Actualiser</button>
                {modifie && <span className="text-xs font-medium text-amber-700">Modifié, non enregistré</span>}
              </div>
            </div>
          )}
        </Section>
      )}
      <Section titre="Appliquer" icone={Rocket} couleur="orange">
        <div className="flex flex-wrap items-center gap-3">
          <BoutonPrincipal icone={Check} disabled={choix === courant} onClick={appliquer}>Appliquer ce mode</BoutonPrincipal>
          {choix !== courant && <span className="text-xs font-medium text-amber-700">Choix non appliqué</span>}
        </div>
      </Section>
    </div>
  );
}
