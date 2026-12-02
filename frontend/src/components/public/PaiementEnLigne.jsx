// Formulaire de paiement en ligne (acompte ou solde) : mode, numéro Mobile Money / carte. Partagé par la réservation et « Ma réservation ».
import React, { useState } from "react";
import { CreditCard, FlaskConical, Phone, ShieldCheck, Smartphone, Wallet } from "lucide-react";
import { post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { Champ, Entree, Liste } from "../Champs";
import { fcfa } from "../../lib/format";

// Mémorise {code, verification} le temps de la redirection vers PawaPay : la page de retour s'en sert pour vérifier le paiement
export const CLE_RETOUR = "hotel_retour_paiement";
function memoriserRetour(code, verification) {
  try { sessionStorage.setItem(CLE_RETOUR, JSON.stringify({ code, verification })); } catch { /* stockage indisponible : le formulaire de retour sera demandé */ }
}

export default function PaiementEnLigne({ code, verification, hotel, montant, telephone = "", onPaye }) {
  const [mode, setMode] = useState(hotel?.modes_paiement?.[0]?.code || "orange_money");
  const [numero, setNumero] = useState(telephone || "");
  const pawapay = hotel?.paiement_fournisseur === "pawapay";
  const [enCours, setEnCours] = useState(false);
  const carte = mode === "carte";

  // PawaPay : le serveur crée la page de paiement hébergée ; aucun paiement n'existe avant la confirmation de l'opérateur
  const payerPawapay = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const r = await avecAvis("Patientez… connexion à PawaPay", () => post(`/public/reservations/${code}/paiement`, { verification, mode: "mobile_money", numero: numero.trim() || undefined, montant }),
        "Redirection vers la page de paiement sécurisée…");
      memoriserRetour(code, verification);
      window.location.href = r.redirect_url;
    } catch { setEnCours(false); /* erreur déjà affichée en toast */ }
  };

  const payer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const r = await avecAvis("Patientez… paiement en cours", () => post(`/public/reservations/${code}/paiement`, { verification, mode, numero, montant }),
        (res) => `Paiement de ${fcfa(res.montant_paye)} réussi (réf. ${res.reference}).`);
      onPaye(r);
    } catch { /* erreur déjà affichée en toast */ } finally { setEnCours(false); }
  };

  if (pawapay) {
    return (
      <form onSubmit={payerPawapay} className="space-y-3" aria-label="Paiement PawaPay">
        <div className="flex items-center gap-2 rounded-xl bg-sky-50 p-3 text-sm font-semibold text-nuit ring-1 ring-sky-200"><ShieldCheck className="h-5 w-5 shrink-0 text-brand" />Paiement Mobile Money sécurisé par PawaPay</div>
        <p className="text-sm text-slate-700">Montant à payer : <b className="font-display text-lg text-brand-dark">{fcfa(montant)}</b></p>
        <Champ label="Numéro Mobile Money" aide="Facultatif : vous pourrez le modifier sur la page PawaPay.">
          <Entree icone={Smartphone} inputMode="tel" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="+226 70 12 34 56" />
        </Champ>
        <p className="text-xs text-slate-500">Vous serez redirigé vers la page de paiement de PawaPay ; aucun numéro ni code n'est enregistré par l'hôtel.</p>
        <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 font-semibold text-white shadow hover:bg-emerald-700 disabled:opacity-60">
          <Smartphone className="h-4 w-4" />Payer avec PawaPay
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={payer} className="space-y-3">
      {hotel?.paiement_simulation && (
        <div className="flex items-start gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm font-semibold text-amber-900" role="note">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0" />
          <span>MODE DÉMONSTRATION : aucun argent n'est débité. (Un numéro se terminant par 0000 simule un refus.)</span>
        </div>
      )}
      <p className="text-sm text-slate-700">Montant à payer : <b className="font-display text-lg text-brand-dark">{fcfa(montant)}</b></p>
      <Champ label="Mode de paiement" requis>
        <Liste icone={Wallet} value={mode} onChange={(e) => setMode(e.target.value)} options={(hotel?.modes_paiement || []).map((m) => ({ valeur: m.code, libelle: m.libelle }))} />
      </Champ>
      <Champ label={carte ? "Numéro de carte" : "Numéro Mobile Money"} requis aide="Ce numéro n'est jamais enregistré.">
        <Entree icone={carte ? CreditCard : Phone} inputMode="numeric" required value={numero} onChange={(e) => setNumero(e.target.value)} placeholder={carte ? "4000 0000 0000 1234" : "+226 70 12 34 56"} />
      </Champ>
      <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 font-semibold text-white shadow hover:bg-emerald-700 disabled:opacity-60">
        <CreditCard className="h-4 w-4" />Payer {fcfa(montant)}
      </button>
    </form>
  );
}
