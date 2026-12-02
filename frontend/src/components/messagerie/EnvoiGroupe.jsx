// Envoi groupé : un modèle (ou un texte libre) envoyé, personnalisé, à plusieurs clients ; les contacts bloqués sont ignorés.
import React, { useState } from "react";
import { Send, Users } from "lucide-react";
import { post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Liste, ZoneTexte } from "../Champs";

export default function EnvoiGroupe({ clientIds, modeles, onFermer, onFait }) {
  const [modeleId, setModeleId] = useState("");
  const [texte, setTexte] = useState("");
  const [confirmer, setConfirmer] = useState(false);
  const modele = modeles.find((m) => String(m.id) === String(modeleId));
  const apercu = modele ? modele.corps : texte;

  const envoyer = async () => {
    const r = await avecAvis("Envoi groupé en cours…", () => post("/messagerie/envoi-groupe", { client_ids: clientIds, modele_id: modeleId ? Number(modeleId) : null, corps: modeleId ? "" : texte }),
      (x) => `${x.envoyes} envoyé(s), ${x.ignores} ignoré(s) (bloqués).`);
    onFait(r);
  };
  return (
    <Modal titre="Envoi groupé" sousTitre={`${clientIds.length} destinataire(s)`} icone={Users} couleur="violet" taille="md" onFermer={onFermer}
      pied={confirmer
        ? <><BoutonPrincipal couleur="clair" onClick={() => setConfirmer(false)}>Retour</BoutonPrincipal><BoutonPrincipal icone={Send} couleur="vert" onClick={envoyer}>Oui, envoyer</BoutonPrincipal></>
        : <BoutonPrincipal icone={Send} disabled={!apercu.trim()} onClick={() => setConfirmer(true)}>Envoyer</BoutonPrincipal>}>
      {confirmer ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Envoyer ce message à <strong>{clientIds.length} destinataire(s)</strong> ? Chacun recevra un message personnalisé.</p>
      ) : (
        <div className="space-y-3">
          <Champ label="Modèle de message" aide="Les variables {{nom}} {{code}} {{arrivee}} {{depart}} {{chambre}} {{hotel}} sont remplacées pour chaque client.">
            <Liste value={modeleId} onChange={(e) => setModeleId(e.target.value)} vide="— Écrire un texte libre —" options={modeles.map((m) => ({ valeur: m.id, libelle: m.nom }))} />
          </Champ>
          {!modeleId && <Champ label="Texte du message" requis><ZoneTexte rows={4} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={1000} /></Champ>}
          {apercu && <div><p className="mb-1 text-xs font-semibold text-slate-600">Aperçu</p><p className="whitespace-pre-wrap rounded-xl bg-[#1E90FF] p-3 text-sm text-white">{apercu}</p></div>}
        </div>
      )}
    </Modal>
  );
}
