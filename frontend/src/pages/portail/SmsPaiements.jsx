// SMS de paiement mobile (lot 19) : les SMS reçus par les terminaux attendent ici ; une PERSONNE confirme (choix de la facture), rejette ou ignore.
import React, { useCallback, useEffect, useState } from "react";
import { MessageSquareText, Check, X, EyeOff, Info } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { dateHeureFr, fcfa } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import DataTable from "../../components/DataTable";
import { BoutonActualiser, BoutonIcone } from "../../components/Boutons";

const MODES = { orange_money: "Orange Money", moov_money: "Moov Money", wave: "Wave", mobile_money: "Mobile Money" };

export default function SmsPaiements() {
  const { peut } = useAuth();
  const ecriture = peut("paiements", true);
  const [donnees, setDonnees] = useState(null);
  const [choix, setChoix] = useState({}); // id du SMS -> facture choisie
  const [onglet, setOnglet] = useState("a_verifier");

  const charger = useCallback(async () => {
    const r = await get(`/sms-paiements?statut=${onglet}`);
    setDonnees(r);
    return r.sms.length;
  }, [onglet]);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  const LIBELLES = { a_verifier: "À vérifier", confirme: "Confirmés", rejete: "Rejetés", ignore: "Ignorés", tous: "Tous" };

  // La facture proposée en premier est présélectionnée, mais jamais enregistrée sans le clic « Confirmer »
  const factureDe = (s) => choix[s.id] ?? s.propositions[0]?.facture_id ?? "";

  const confirmer = (s) => {
    const fid = Number(factureDe(s));
    if (!fid) return erreur(new Error("Choisissez d'abord une facture."));
    avecAvis("Enregistrement du paiement en cours…", () => post(`/sms-paiements/${s.id}/confirmer`, { facture_id: fid }), "Paiement enregistré sur la facture.").then(charger).catch(() => {});
  };
  const classer = (s, action) => avecAvis("Traitement en cours…", () => post(`/sms-paiements/${s.id}/${action}`), action === "rejeter" ? "SMS rejeté." : "SMS ignoré.").then(charger).catch(() => {});

  const colonnes = [
    { cle: "recu_le", titre: "Reçu le", type: "date", valeur: (s) => s.recu_le, rendu: (s) => dateHeureFr(s.recu_le) },
    { cle: "expediteur", titre: "Expéditeur" },
    { cle: "mode", titre: "Mode", valeur: (s) => MODES[s.mode] || s.mode, rendu: (s) => MODES[s.mode] || s.mode },
    { cle: "montant", titre: "Montant", type: "nombre", rendu: (s) => <span className="font-semibold">{fcfa(s.montant)}</span> },
    { cle: "tel", titre: "Téléphone", rendu: (s) => s.tel || "—" },
    { cle: "solde", titre: "Solde annoncé", type: "nombre", rendu: (s) => (s.solde != null ? fcfa(s.solde) : "—") },
    ...(onglet === "a_verifier" ? [] : [{ cle: "statut", titre: "Statut", valeur: (s) => LIBELLES[s.statut] || s.statut, rendu: (s) => LIBELLES[s.statut] || s.statut }]),
    { cle: "reference", titre: "Référence", rendu: (s) => s.reference || "—" },
    ...(onglet !== "a_verifier" && onglet !== "tous" ? [] : [{ cle: "facture", titre: "Facture à créditer", valeur: (s) => s.propositions[0]?.numero || "", rendu: (s) => (
      s.propositions.length === 0 ? <span className="text-slate-500">Aucune facture ne correspond</span> : (
        <select className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={factureDe(s)} onChange={(e) => setChoix((c) => ({ ...c, [s.id]: e.target.value }))} onClick={(e) => e.stopPropagation()}>
          {s.propositions.map((p) => <option key={p.facture_id} value={p.facture_id}>{p.numero} — solde {fcfa(p.solde)} ({p.raisons.join(", ")})</option>)}
        </select>
      )
    ) }]),
    { cle: "actions", titre: "Actions", actions: true, rendu: (s) => ecriture && s.statut === "a_verifier" && (
      <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
        <BoutonIcone icone={Check} couleur="vert" titre="Confirmer le paiement" onClick={() => confirmer(s)} />
        <BoutonIcone icone={X} couleur="rouge" titre="Rejeter (pas un paiement de client)" onClick={() => classer(s, "rejeter")} />
        <BoutonIcone icone={EyeOff} couleur="orange" titre="Ignorer" onClick={() => classer(s, "ignorer")} />
      </span>
    ) },
  ];

  return (
    <div>
      <PageEntete icone={MessageSquareText} couleur="cyan" titre="SMS De Paiement" description="Paiements mobiles lus par les terminaux, à vérifier avant d'être enregistrés.">
        <BoutonActualiser onActualiser={charger} libelle="SMS de paiement" resultat={(n) => `SMS (${LIBELLES[onglet]}) : ${n}.`} />
      </PageEntete>
      <div className="mb-3 flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Un SMS n'encaisse jamais rien tout seul : vérifiez la facture proposée puis confirmez. Le paiement prend l'heure réelle du SMS. Seuls les SMS annonçant un paiement reçu sont gardés ; les autres messages du téléphone ne quittent pas le terminal.</span>
      </div>
      {/* Récapitulatif comme dans « Lecture des SMS » d'auRor : par opérateur, nombre et total des paiements lus */}
      {donnees?.operateurs?.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          {donnees.operateurs.map((o) => (
            <div key={o.mode} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <div className="text-xs text-slate-500">{MODES[o.mode] || o.mode}</div>
              <div className="text-lg font-semibold">{fcfa(o.total)}</div>
              <div className="text-xs text-slate-500">{o.nb} SMS · {o.confirmes} confirmé(s)</div>
            </div>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        {Object.entries(LIBELLES).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setOnglet(k)} className={`rounded-lg px-3 py-1.5 text-sm ring-1 ${onglet === k ? "bg-brand text-white ring-brand" : "bg-white text-slate-700 ring-slate-200"}`}>
            {l}{donnees?.compteurs && k !== "tous" ? ` (${donnees.compteurs[k] ?? 0})` : ""}
          </button>
        ))}
      </div>
      <DataTable colonnes={colonnes} lignes={donnees?.sms || []} vide={donnees ? "Aucun SMS dans cet onglet." : "Chargement…"} />
    </div>
  );
}
