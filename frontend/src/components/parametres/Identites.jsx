// Rubrique « Identités visibles » (anonymisation) et « Paiement en ligne » : cases à cocher enregistrées via PUT /parametres.
import React, { useCallback, useEffect, useState } from "react";
import { Copy, CreditCard, Lock, Save, ShieldCheck } from "lucide-react";
import { get, put } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { BoutonActualiser } from "../Boutons";
import { copier, LigneEtat } from "./WhatsApp";
import { ROLES } from "../../lib/constantes";
import { BoutonPrincipal } from "../Boutons";
import { Interrupteur, Section } from "../Champs";

const DIRECTION = ["super_admin", "admin", "gerant"];

// Compare deux listes sans tenir compte de l'ordre
const memes = (a, b) => [...a].sort().join() === [...b].sort().join();

export function Identites({ params, ecriture, onEnregistre, onModifie }) {
  const initial = params.roles_identites_visibles || DIRECTION;
  const [sel, setSel] = useState(initial);
  const modifie = !memes(sel, initial);
  const basculer = (r, v) => { const n = v ? [...sel, r] : sel.filter((x) => x !== r); setSel(n); onModifie?.(!memes(n, initial)); };
  const enregistrer = async () => {
    try { const r = await avecAvis("Enregistrement des identités visibles en cours…", () => put("/parametres", { roles_identites_visibles: sel }), "Identités visibles enregistrées."); onEnregistre(r); onModifie?.(false); } catch { /* signalé */ }
  };
  return (
    <div>
      <div className="mb-3 flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
        <p>Par défaut, seuls le <b>super-administrateur</b>, l'<b>administrateur</b> et le <b>gérant</b> voient les vrais noms des clients et du personnel. Les autres rôles voient des identités anonymisées par le serveur : <b>« Client C0042 »</b> et <b>« Agent 7F3A »</b>, avec coordonnées masquées. Cochez un rôle pour lui permettre de voir les vraies identités.</p>
      </div>
      <Section titre="Rôles qui voient les identités" icone={ShieldCheck} couleur="violet">
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(ROLES).map(([r, l]) => (
            <div key={r} className="flex items-center gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200">
              {DIRECTION.includes(r) ? <><Lock className="h-4 w-4 text-slate-400" /><span className="text-sm font-medium">{l}</span><span className="ml-auto text-xs text-slate-500">toujours visible</span></>
                : <Interrupteur checked={sel.includes(r)} onChange={(v) => ecriture && basculer(r, v)} label={l} />}
            </div>))}
        </div>
      </Section>
      {ecriture && <div className="flex items-center gap-3"><BoutonPrincipal icone={Save} disabled={!modifie} onClick={enregistrer}>Enregistrer</BoutonPrincipal>{modifie && <span className="text-xs font-medium text-amber-700">● Modifié, non enregistré</span>}</div>}
    </div>
  );
}

// État du fournisseur de paiement (PawaPay ou simulation) + adresses de rappel pour les administrateurs
function EtatPawaPay() {
  const [e, setE] = useState(null);
  const charger = useCallback(async () => { const r = await get("/paiement-en-ligne/etat"); setE(r); return r.fournisseur; }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!e) return null;
  const actif = e.fournisseur === "pawapay";
  return (
    <Section titre="Fournisseur de paiement : PawaPay (Mobile Money)" icone={CreditCard} couleur="vert">
      <div className="mb-2 flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${actif ? "bg-emerald-100 text-emerald-900 ring-emerald-300" : "bg-amber-100 text-amber-900 ring-amber-300"}`}>{actif ? "PawaPay actif" : "Simulation (démonstration)"}</span>
        <span className="ml-auto"><BoutonActualiser libelle="Paiement en ligne" onActualiser={charger} resultat={(f) => `État actualisé : fournisseur ${f === "pawapay" ? "PawaPay" : "simulation"}.`} /></span></div>
      <ul className="grid gap-2 sm:grid-cols-2">
        <LigneEtat ok={actif} libelle="PawaPay actif" detail={`Environnement : ${e.environnement === "production" ? "production" : "sandbox (essais)"} · pays ${e.pays}`} />
        <LigneEtat ok={e.cle_definie} libelle="Clé API définie" />
        <LigneEtat ok={e.secret_defini} libelle="Secret des adresses de rappel défini" />
      </ul>
      {e.rappel_depots && [["Adresse de rappel des dépôts", e.rappel_depots], ["Adresse de rappel des remboursements", e.rappel_remboursements]].map(([t, u]) => u && (
        <div key={t} className="mt-3"><p className="mb-1 text-xs font-semibold text-slate-600">{t}</p>
          <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-xs ring-1 ring-slate-200">{u}</code>
            <button type="button" onClick={() => copier(u, t)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-brand ring-1 ring-brand"><Copy className="h-4 w-4" />Copier</button></div></div>))}
      <p className="mt-3 rounded-lg bg-sky-50 p-2 text-xs text-sky-900 ring-1 ring-sky-200">Dans Render : <code>HOTEL_PAIEMENT_FOURNISSEUR=pawapay</code>, <code>PAWAPAY_API_TOKEN</code>, <code>PAWAPAY_ENV</code> (sandbox ou production), <code>PAWAPAY_CALLBACK_SECRET</code>. Dans le tableau de bord PawaPay → Callback URLs, collez les adresses ci-dessus. Les clés ne sont jamais saisies ni affichées dans ce site.</p>
    </Section>
  );
}

const MODES = { orange_money: "Orange Money", moov_money: "Moov Money", wave: "Wave", carte: "Carte bancaire" };

export function PaiementEnLigne({ params, ecriture, onEnregistre, onModifie }) {
  const initial = params.paiement_modes_en_ligne || [];
  const [sel, setSel] = useState(initial);
  const modifie = !memes(sel, initial);
  const basculer = (m, v) => { const n = v ? [...sel, m] : sel.filter((x) => x !== m); setSel(n); onModifie?.(!memes(n, initial)); };
  const enregistrer = async () => {
    try { const r = await avecAvis("Enregistrement des modes de paiement en cours…", () => put("/parametres", { paiement_modes_en_ligne: sel }), "Modes de paiement enregistrés."); onEnregistre(r); onModifie?.(false); } catch { /* signalé */ }
  };
  return (
    <div>
      <EtatPawaPay />
      <Section titre="Modes proposés aux clients du site" icone={CreditCard} couleur="orange">
        <div className="grid gap-2 sm:grid-cols-2">{Object.entries(MODES).map(([m, l]) => <div key={m} className="rounded-lg bg-white p-2 ring-1 ring-slate-200"><Interrupteur checked={sel.includes(m)} onChange={(v) => ecriture && basculer(m, v)} label={l} /></div>)}</div>
        {sel.length === 0 && <p className="mt-2 text-xs font-medium text-rose-600">Choisissez au moins un mode.</p>}
      </Section>
      {ecriture && <div className="flex items-center gap-3"><BoutonPrincipal icone={Save} disabled={!modifie || sel.length === 0} onClick={enregistrer}>Enregistrer</BoutonPrincipal>{modifie && <span className="text-xs font-medium text-amber-700">● Modifié, non enregistré</span>}</div>}
    </div>
  );
}
