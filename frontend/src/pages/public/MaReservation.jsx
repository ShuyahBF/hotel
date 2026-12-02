// « Ma réservation » : retrouver sa réservation avec son code + e-mail ou téléphone, payer, annuler, actualiser.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Ban, CalendarCheck, CheckCircle2, Clock, Hash, Mail, RefreshCw, Search, XCircle } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { STATUT_RESA } from "../../lib/constantes";
import { dateFr, fcfa } from "../../lib/format";
import { Champ, Entree } from "../../components/Champs";
import { BoutonActualiser } from "../../components/Boutons";
import Etat from "../../components/Etat";
import Modal from "../../components/Modal";
import EnteteSite from "../../components/public/EnteteSite";
import PiedSite from "../../components/public/PiedSite";
import ChatVisiteur from "../../components/public/ChatVisiteur";
import PaiementEnLigne, { CLE_RETOUR } from "../../components/public/PaiementEnLigne";
import Chargement from "../../components/Chargement";

export default function MaReservation() {
  const { code: codeUrl } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [hotel, setHotel] = useState(null);
  const [code, setCode] = useState(codeUrl || "");
  const [verif, setVerif] = useState(state?.verification || "");
  const [resa, setResa] = useState(null);
  const [enCours, setEnCours] = useState(false);
  const [payer, setPayer] = useState(false);
  const [confirmerAnnul, setConfirmerAnnul] = useState(false);
  // Retour de la page de paiement PawaPay (?depositId=…) : suivi du paiement { id, verif, statut: en_attente | reussi | echoue | delai, message }
  const [params] = useSearchParams();
  const depositId = params.get("depositId");
  const [suivi, setSuivi] = useState(null);
  const essais = useRef(0);
  const DELAI_MAX = 30; // 30 relectures toutes les 4 s = 2 minutes

  useEffect(() => { get("/public/hotel").then(setHotel).catch(() => {}); }, []);
  // Arrivée depuis la confirmation (code dans l'adresse + vérification transmise) : la réservation s'affiche directement
  useEffect(() => { if (codeUrl && state?.verification) lire().catch(() => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // Retour PawaPay : {code, verification} gardés avant la redirection permettent de vérifier tout de suite ; sinon le formulaire est demandé
  useEffect(() => {
    if (!depositId) return;
    let m = null;
    try { m = JSON.parse(sessionStorage.getItem(CLE_RETOUR) || "null"); } catch { /* ignoré */ }
    if (m?.verification && (!codeUrl || m.code?.toUpperCase() === codeUrl.toUpperCase())) {
      setCode(m.code); setVerif(m.verification);
      essais.current = 0;
      setSuivi({ id: depositId, verif: m.verification, statut: "en_attente", message: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositId]);

  // Une lecture du paiement : met à jour le suivi et la réservation affichée ; nettoie l'adresse quand le résultat est connu
  const verifierPaiement = useCallback(async (s0) => {
    const r = await get(`/public/paiements/${encodeURIComponent(s0.id)}`, { verification: s0.verif });
    essais.current += 1;
    setResa(r.reservation);
    let statut = r.statut;
    if (statut === "en_attente" && essais.current >= DELAI_MAX) statut = "delai";
    setSuivi({ ...s0, statut, message: r.message });
    if (statut !== "en_attente") {
      try { window.history.replaceState(null, "", window.location.pathname); } catch { /* ignoré */ }
      if (statut !== "delai") { try { sessionStorage.removeItem(CLE_RETOUR); } catch { /* ignoré */ } }
    }
    return statut;
  }, []);
  // Tant que « en attente » : relecture immédiate puis toutes les 4 secondes (2 minutes au plus)
  useEffect(() => {
    if (!suivi || suivi.statut !== "en_attente") return undefined;
    const t = setTimeout(() => { verifierPaiement(suivi).catch((e) => { erreur(e); setSuivi({ ...suivi, statut: "delai" }); }); }, essais.current === 0 ? 0 : 4000);
    return () => clearTimeout(t);
  }, [suivi, verifierPaiement]);
  const actualiserPaiement = () => { essais.current = 0; return verifierPaiement({ ...suivi, statut: "en_attente" }); };

  // Relit la réservation (code + vérification)
  const lire = useCallback(() => get(`/public/reservations/${encodeURIComponent(code.trim())}`, { verification: verif.trim() }).then((r) => { setResa(r); return r; }), [code, verif]);
  const chercher = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      await avecAvis("Patientez… recherche de la réservation", lire, "Réservation retrouvée.");
      if (depositId) { essais.current = 0; setSuivi({ id: depositId, verif: verif.trim(), statut: "en_attente", message: null }); }
      else navigate(`/ma-reservation/${code.trim().toUpperCase()}`, { replace: true, state: { verification: verif } });
    }
    catch { setResa(null); } finally { setEnCours(false); }
  };
  const annuler = async () => {
    setConfirmerAnnul(false);
    try { const r = await avecAvis("Patientez… annulation en cours", () => post(`/public/reservations/${resa.code}/annuler?verification=${encodeURIComponent(verif)}`), "Réservation annulée."); setResa(r); } catch { /* signalé */ }
  };

  const restant = resa ? (resa.acompte_restant > 0 ? resa.acompte_restant : resa.solde) : 0;
  const peutPayer = resa && ["en_attente", "confirmee"].includes(resa.statut) && resa.solde > 0 && suivi?.statut !== "en_attente";
  const peutAnnuler = resa && ["en_attente", "confirmee"].includes(resa.statut);
  const ligne = (l, v) => <div className="flex justify-between gap-3 border-b border-slate-100 py-2 text-sm"><span className="text-slate-500">{l}</span><b className="text-right text-nuit">{v}</b></div>;

  return (
    <div className="min-h-screen bg-slate-50">
      <EnteteSite nom={hotel?.hotel_nom} />
      <main className="mx-auto max-w-xl px-4 py-8">
        <h1 className="mb-1 flex items-center gap-2 font-display text-2xl font-bold text-nuit"><CalendarCheck className="h-6 w-6 text-brand" />Ma réservation</h1>
        <p className="mb-5 text-sm text-slate-500">Saisissez votre code de réservation et l'e-mail ou le téléphone utilisé lors de la réservation.</p>
        <form onSubmit={chercher} className="space-y-3 rounded-2xl border border-l-4 border-l-brand bg-white p-4 shadow-sm">
          <Champ label="Code de réservation" requis><Entree icone={Hash} required value={code} onChange={(e) => setCode(e.target.value)} placeholder="R-2026-00001" /></Champ>
          <Champ label="E-mail ou téléphone" requis><Entree icone={Mail} required value={verif} onChange={(e) => setVerif(e.target.value)} placeholder="awa.badini@gmail.com" /></Champ>
          <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark disabled:opacity-60"><Search className="h-4 w-4" />Retrouver ma réservation</button>
        </form>

        {suivi && (
          <div role="status" aria-live="polite" className="mt-5">
            {suivi.statut === "en_attente" && <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3"><Chargement texte="Confirmation de votre paiement par l'opérateur…" /></div>}
            {suivi.statut === "reussi" && (
              <div className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                <div><p className="font-display font-bold">Paiement reçu — réservation confirmée</p>
                  {resa && <p className="mt-1 text-sm">Reçu : {fcfa(resa.paye)} payés sur {fcfa(resa.montant_total)} · reste {fcfa(resa.solde)}.</p>}</div>
              </div>
            )}
            {suivi.statut === "echoue" && (
              <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-rose-900">
                <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
                <div className="min-w-0 flex-1"><p className="font-display font-bold">Paiement non abouti</p><p className="mt-1 text-sm">{suivi.message || "L'opérateur a refusé ou annulé le paiement. Aucun montant n'a été débité."}</p></div>
                <button onClick={() => { setSuivi(null); setPayer(true); }} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700"><RefreshCw className="h-4 w-4" />Réessayer</button>
              </div>
            )}
            {suivi.statut === "delai" && (
              <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
                <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
                <p className="min-w-0 flex-1 text-sm">Nous n'avons pas encore la confirmation ; elle arrivera par SMS/e-mail, vous pouvez actualiser.</p>
                <button onClick={() => avecAvis("Patientez… vérification du paiement", actualiserPaiement, (st) => (st === "reussi" ? "Paiement reçu." : st === "echoue" ? "Paiement non abouti." : "Toujours en attente de l'opérateur.")).catch(() => {})}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-amber-800 ring-1 ring-amber-400"><RefreshCw className="h-4 w-4" />Actualiser</button>
              </div>
            )}
          </div>
        )}

        {resa && (
          <section className="mt-5 rounded-2xl border bg-white p-4 shadow-sm" aria-label="Détail de la réservation">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="flex-1 font-display text-lg font-bold text-nuit">{resa.code}</h2>
              <Etat table={STATUT_RESA} valeur={resa.statut} />
              <BoutonActualiser libelle="Ma réservation" onActualiser={lire} resultat="Réservation actualisée." />
            </div>
            <p className="mb-2 text-sm text-slate-600">Bonjour {resa.prenom || resa.nom},</p>
            {ligne("Hébergement", resa.chambre)}
            {ligne("Arrivée", `${dateFr(resa.date_arrivee)} (dès ${resa.heure_arrivee})`)}
            {ligne("Départ", `${dateFr(resa.date_depart)} (avant ${resa.heure_depart})`)}
            {ligne("Personnes", `${resa.nb_adultes} adulte(s), ${resa.nb_enfants} enfant(s)`)}
            {ligne("Total du séjour", fcfa(resa.montant_total))}
            {ligne("Déjà payé", fcfa(resa.paye))}
            {ligne("Solde", fcfa(resa.solde))}
            {resa.statut === "en_attente" && resa.acompte_restant > 0 && (
              <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><Clock className="mt-0.5 h-4 w-4 shrink-0" />Acompte restant à payer pour confirmer : <b>{fcfa(resa.acompte_restant)}</b></p>
            )}
            <div className="mt-4 flex gap-2">
              {peutPayer && <button onClick={() => setPayer(true)} className="min-h-[44px] flex-1 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-700">Payer en ligne</button>}
              {peutAnnuler && <button onClick={() => setConfirmerAnnul(true)} className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-white font-semibold text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50"><Ban className="h-4 w-4" />Annuler</button>}
            </div>
          </section>
        )}
      </main>
      {payer && resa && (
        <Modal titre="Paiement en ligne" sousTitre={resa.code} icone={CalendarCheck} couleur="vert" onFermer={() => setPayer(false)}>
          <PaiementEnLigne code={resa.code} verification={verif} hotel={hotel} montant={restant} onPaye={(r) => { setResa(r); setPayer(false); }} />
        </Modal>
      )}
      {confirmerAnnul && (
        <Modal titre="Annuler la réservation ?" sousTitre={resa.code} icone={Ban} couleur="rouge" onFermer={() => setConfirmerAnnul(false)}
          pied={<><button onClick={() => setConfirmerAnnul(false)} className="min-h-[40px] rounded-lg bg-white px-4 text-sm font-semibold ring-1 ring-slate-300">Garder</button><button onClick={annuler} className="min-h-[40px] rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white">Oui, annuler</button></>}>
          <p className="text-sm text-slate-700">Cette action est définitive. Un acompte déjà payé est remboursé sur demande à la réception.</p>
        </Modal>
      )}
      <PiedSite hotel={hotel} />
      <ChatVisiteur />
    </div>
  );
}
