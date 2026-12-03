// Résultat de la génération du code TV (compte du séjour sur le téléviseur de la chambre) : fenêtre affichée après l'arrivée
// ou après « Nouveau code TV ». Si WhatsApp a envoyé le code, il n'est PAS montré ; sinon la réception le communique au client.
import React from "react";
import { CheckCircle2, Tv, TriangleAlert } from "lucide-react";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";

export default function EncartCodeTv({ tv, chambre, onFermer }) {
  return (
    <Modal titre="Code TV de la chambre" sousTitre={chambre ? `Chambre ${chambre}` : undefined} icone={Tv} couleur="cyan" onFermer={onFermer}
      pied={<BoutonPrincipal onClick={onFermer}>Fermer</BoutonPrincipal>}>
      {tv.envoye ? (
        <p className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-900"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <span>Code TV envoyé au client par WhatsApp. Avec le numéro de chambre, il lui permet de suivre son compte sur le téléviseur (page /tv).</span></p>
      ) : (
        <div className="text-center">
          <p className="mb-2 flex items-center justify-center gap-2 text-sm text-amber-800"><TriangleAlert className="h-4 w-4" />{tv.erreur || "Le code n'a pas pu être envoyé."}</p>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Code à communiquer au client</p>
          <p className="my-2 font-mono text-5xl font-bold tracking-[0.3em] text-nuit" data-testid="code-tv">{tv.code}</p>
          <p className="text-xs text-slate-500">À saisir sur le téléviseur avec le numéro de chambre. Ce code ne sera plus affiché.</p>
        </div>
      )}
    </Modal>
  );
}
