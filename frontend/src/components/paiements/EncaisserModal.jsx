// Encaissement : sur une facture émise OU un acompte / solde de réservation. Montant pré-rempli avec le solde (jamais au-delà).
// `facture` ou `reservation` peuvent être fournis ({id, numero|code, solde}) ; sinon l'utilisateur choisit dans une liste déroulante.
import React, { useEffect, useState } from "react";
import { Banknote, CreditCard, Hash, Wallet } from "lucide-react";
import Modal from "../Modal";
import { Champ, Entree, Liste } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { fcfa } from "../../lib/format";
import { MODES_PAIEMENT } from "../../lib/constantes";

export default function EncaisserModal({ facture, reservation, onFermer, onFait }) {
  const [options, setOptions] = useState([]); // [{valeur: "F:12", libelle, solde}]
  const [cible, setCible] = useState(facture ? `F:${facture.id}` : reservation ? `R:${reservation.id}` : "");
  const [montant, setMontant] = useState((facture || reservation)?.solde || "");
  const [mode, setMode] = useState("especes");
  const [reference, setReference] = useState("");
  const [erreur, setErreur] = useState("");
  const [modifie, setModifie] = useState(false);
  const preset = facture || reservation;

  // Sans cible imposée : charge les factures à solder et les réservations avec un solde
  useEffect(() => {
    if (preset) return;
    Promise.all([get("/factures", { statut: "emise,partielle", limite: 300 }), get("/reservations", { statut: "en_attente,confirmee,arrivee", limite: 300 })])
      .then(([f, r]) => setOptions([
        ...f.filter((x) => x.solde > 0).map((x) => ({ valeur: `F:${x.id}`, libelle: `Facture ${x.numero} · ${x.client} · reste ${fcfa(x.solde)}`, solde: x.solde })),
        ...r.filter((x) => x.solde > 0).map((x) => ({ valeur: `R:${x.id}`, libelle: `Séjour ${x.code} · ${x.client} · reste ${fcfa(x.solde)}`, solde: x.solde })),
      ])).catch((e) => setErreur(e.message));
  }, [preset]);

  const soldeCible = preset ? preset.solde : options.find((o) => o.valeur === cible)?.solde || 0;
  const choisir = (v) => { setCible(v); setModifie(true); const o = options.find((x) => x.valeur === v); if (o) setMontant(o.solde); };

  const enregistrer = async () => {
    setErreur("");
    const m = Number(montant);
    if (!cible) return setErreur("Choisissez la facture ou le séjour à encaisser.");
    if (!m || m <= 0) return setErreur("Saisissez un montant supérieur à zéro.");
    if (m > soldeCible) return setErreur(`Le montant dépasse le solde (${fcfa(soldeCible)}).`);
    const [type, id] = cible.split(":");
    try {
      await avecAvis("Encaissement en cours…", () => post("/paiements", { [type === "F" ? "facture_id" : "reservation_id"]: Number(id), montant: m, mode, reference }), `Paiement de ${fcfa(m)} enregistré.`);
      onFait?.();
    } catch (e) { setErreur(e.message); }
  };

  return (
    <Modal titre="Encaisser un paiement" sousTitre={preset ? (preset.numero || preset.code) : undefined} icone={Wallet} couleur="vert" onFermer={onFermer} modifie={modifie}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal couleur="vert" icone={Banknote} onClick={enregistrer}>Encaisser</BoutonPrincipal></>}>
      <div className="space-y-3">
        {erreur && <p className="rounded-lg bg-rose-50 p-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p>}
        {!preset && <Champ label="Facture ou séjour à encaisser" requis><Liste icone={Hash} value={cible} onChange={(e) => choisir(e.target.value)} vide="— Choisir —" options={options.map((o) => ({ valeur: o.valeur, libelle: o.libelle }))} /></Champ>}
        {preset && <p className="rounded-lg bg-slate-50 p-2 text-sm">Solde à encaisser : <b>{fcfa(soldeCible)}</b></p>}
        <Champ label="Montant (FCFA)" requis aide={soldeCible ? `Maximum : ${fcfa(soldeCible)}` : undefined}><Entree icone={Banknote} type="number" min="1" max={soldeCible || undefined} value={montant} onChange={(e) => { setMontant(e.target.value); setModifie(true); }} /></Champ>
        <Champ label="Mode de paiement" requis><Liste icone={CreditCard} value={mode} onChange={(e) => { setMode(e.target.value); setModifie(true); }} options={Object.entries(MODES_PAIEMENT).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
        <Champ label="Référence (n° de transaction, reçu…)"><Entree icone={Hash} value={reference} onChange={(e) => { setReference(e.target.value); setModifie(true); }} placeholder="Facultatif" /></Champ>
      </div>
    </Modal>
  );
}
