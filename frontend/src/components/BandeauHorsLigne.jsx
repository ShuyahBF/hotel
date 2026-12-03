// Bandeau du travail hors connexion (lot 9) : signale l'absence de réseau, le nombre d'actions en attente ou en conflit,
// permet de synchroniser, d'actualiser et d'abandonner une action. Se masque quand tout est synchronisé.
import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, CloudOff, RefreshCw, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { lireJeton } from "../lib/api";
import { abandonner, abonner, rafraichir, reessayer, synchroniser } from "../lib/horsLigne";

// Libellé lisible d'une action en file d'après son chemin
function libelle(el) {
  const c = el.chemin;
  if (/^\/reservations$/.test(c)) return "Nouvelle réservation";
  if (/^\/reservations\/\d+\/arrivee/.test(c)) return "Arrivée (check-in)";
  if (/^\/reservations\/\d+\/depart/.test(c)) return "Départ (check-out)";
  if (/^\/reservations\/\d+\/paiement/.test(c) || /^\/paiements/.test(c)) return "Encaissement";
  if (/^\/clients/.test(c)) return "Nouveau client";
  if (/^\/services/.test(c)) return "Service de chambre";
  if (/^\/locations/.test(c)) return "Location de véhicule";
  if (/^\/navettes/.test(c)) return "Navette aéroport";
  if (/^\/change/.test(c)) return "Opération de change";
  return `${el.methode} ${c}`;
}
const heure = (iso) => { try { return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

export default function BandeauHorsLigne() {
  const [reseau, setReseau] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [etat, setEtat] = useState({ file: [], enCours: false, donneesDu: null });
  const [ouvert, setOuvert] = useState(false);

  // Suivi du réseau et de l'état de la file ; relecture de la file au démarrage
  useEffect(() => {
    const haut = () => setReseau(true), bas = () => setReseau(false);
    window.addEventListener("online", haut); window.addEventListener("offline", bas);
    const fin = abonner(setEtat);
    rafraichir();
    return () => { window.removeEventListener("online", haut); window.removeEventListener("offline", bas); fin(); };
  }, []);

  // Synchronisation (manuelle avec toasts, ou automatique silencieuse)
  const synchro = useCallback(async (manuel) => {
    const id = manuel ? toast.loading("Synchronisation en cours…") : null;
    const r = await synchroniser(lireJeton);
    if (!manuel) { if (r.envoyees || r.conflits) toast.success(`Synchronisé : ${r.envoyees} envoyée(s), ${r.conflits} en conflit.`); return; }
    if (r.ignore) return toast.info("Synchronisation déjà en cours.", { id });
    if (r.restantes && !r.envoyees && !r.conflits) toast.error("Serveur injoignable : actions conservées, nouvel essai plus tard.", { id });
    else if (r.conflits) toast.warning(`${r.envoyees} envoyée(s), ${r.conflits} en conflit à examiner.`, { id });
    else toast.success(`${r.envoyees} action(s) envoyée(s).`, { id });
  }, []);

  // Rejeu automatique : au retour du réseau, puis toutes les 30 secondes tant qu'il reste des actions en attente
  const nbAttente = etat.file.filter((e) => e.etat === "attente").length;
  useEffect(() => { if (reseau && nbAttente) synchro(false); }, [reseau]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!nbAttente) return undefined;
    const t = setInterval(() => { if (navigator.onLine) synchro(false); }, 30000);
    return () => clearInterval(t);
  }, [nbAttente, synchro]);

  const nbConflit = etat.file.filter((e) => e.etat === "conflit").length;
  if (reseau && !etat.file.length && !etat.donneesDu) return null;

  const abandon = (el) => { if (window.confirm(`Abandonner « ${libelle(el)} » enregistré le ${heure(el.le)} ? Cette action ne sera jamais envoyée.`)) abandonner(el.cle).then(() => toast.success("Action abandonnée.")); };
  const actualiser = async () => { const id = toast.loading("Actualisation en cours…"); await rafraichir(); toast.success(`${etat.file.length} action(s) dans la file.`, { id }); };

  return (
    <div role="status" className="border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="bandeau-hors-ligne">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2">
        {reseau ? <UploadCloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
        <b>{reseau ? "En ligne" : "Hors connexion"}</b>
        <span>— {nbAttente} action(s) en attente{nbConflit ? `, ${nbConflit} en conflit` : ""}.</span>
        {etat.donneesDu && <span className="text-xs">Données affichées du {heure(etat.donneesDu)}.</span>}
        <span className="ml-auto flex items-center gap-2">
          <button type="button" onClick={actualiser} className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold hover:bg-amber-100"><RefreshCw className="h-3.5 w-3.5" />Actualiser</button>
          <button type="button" disabled={!reseau || etat.enCours || !nbAttente} onClick={() => synchro(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-nuit px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"><UploadCloud className="h-3.5 w-3.5" />Synchroniser maintenant</button>
          {etat.file.length > 0 && <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="inline-flex items-center gap-1 text-xs font-semibold underline">
            {ouvert ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}Détail</button>}
        </span>
      </div>
      {ouvert && (
        <ul className="mx-auto mt-2 max-w-7xl space-y-1">
          {etat.file.map((el) => (
            <li key={el.cle} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-amber-200">
              {el.etat === "conflit" ? <AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> : <CloudOff className="h-3.5 w-3.5 text-amber-700" />}
              <b>{libelle(el)}</b><span className="text-slate-500">{heure(el.le)}</span>
              <span className={el.etat === "conflit" ? "font-semibold text-rose-700" : "text-slate-600"}>{el.etat === "conflit" ? `En conflit : ${el.message}` : "En attente"}</span>
              <span className="ml-auto flex gap-2">
                {el.etat === "conflit" && <button type="button" onClick={() => reessayer(el.cle)} className="inline-flex items-center gap-1 font-semibold text-brand underline"><RefreshCw className="h-3 w-3" />Réessayer</button>}
                <button type="button" onClick={() => abandon(el)} className="inline-flex items-center gap-1 font-semibold text-rose-700 underline"><Trash2 className="h-3 w-3" />Abandonner</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
