// Envoi groupé : un modèle interne, un texte libre ou un MODÈLE WHATSAPP (Meta) envoyé, personnalisé, à plusieurs clients.
// Les contacts bloqués sont ignorés ; hors fenêtre de 24 h WhatsApp, le texte libre n'est pas envoyé (utiliser un modèle Meta).
import React, { useEffect, useState } from "react";
import { MessageCircle, Send, Users } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Liste, ZoneTexte } from "../Champs";
import { rendreModele } from "./ModeleWhatsApp";

const SOURCES = [{ valeur: "interne", libelle: "Modèle ou texte du site" }, { valeur: "whatsapp", libelle: "Modèle WhatsApp (Meta)" }];

// Résumé lisible du résultat : n envoyés, m bloqués, k hors fenêtre 24 h, j sans WhatsApp
export const resumeEnvoi = (x) => `${x.envoyes} envoyé(s), ${x.ignores} bloqué(s) ignoré(s), ${x.fenetre_fermee || 0} hors fenêtre 24 h (utilisez un modèle), ${x.sans_whatsapp || 0} sans WhatsApp.`;

export default function EnvoiGroupe({ clientIds, modeles, onFermer, onFait }) {
  const [source, setSource] = useState("interne");
  const [modeleId, setModeleId] = useState("");
  const [texte, setTexte] = useState("");
  const [modelesWa, setModelesWa] = useState(null);
  const [choixWa, setChoixWa] = useState("");
  const [vars, setVars] = useState([]);
  const [confirmer, setConfirmer] = useState(false);
  const modele = modeles.find((m) => String(m.id) === String(modeleId));
  const modeleWa = (modelesWa || []).find((m) => `${m.nom}|${m.langue}` === choixWa);

  // Les modèles Meta ne sont chargés que si on les choisit
  useEffect(() => { if (source === "whatsapp" && modelesWa === null) get("/whatsapp/modeles").then(setModelesWa).catch(() => setModelesWa([])); }, [source, modelesWa]);
  useEffect(() => { setVars(Array(modeleWa?.nb_variables || 0).fill("")); }, [modeleWa]);

  const apercu = source === "whatsapp" ? (modeleWa ? rendreModele(modeleWa.corps, vars) : "") : (modele ? modele.corps : texte);
  const pret = source === "whatsapp" ? !!modeleWa && vars.every((v) => v.trim()) : !!apercu.trim();

  const envoyer = async () => {
    const corps = source === "whatsapp"
      ? { client_ids: clientIds, whatsapp: { nom: modeleWa.nom, langue: modeleWa.langue, variables: vars } }
      : { client_ids: clientIds, modele_id: modeleId ? Number(modeleId) : null, corps: modeleId ? "" : texte };
    const r = await avecAvis("Envoi groupé en cours…", () => post("/messagerie/envoi-groupe", corps), resumeEnvoi);
    onFait(r);
  };
  return (
    <Modal titre="Envoi groupé" sousTitre={`${clientIds.length} destinataire(s)`} icone={Users} couleur="violet" taille="md" onFermer={onFermer}
      pied={confirmer
        ? <><BoutonPrincipal couleur="clair" onClick={() => setConfirmer(false)}>Retour</BoutonPrincipal><BoutonPrincipal icone={Send} couleur="vert" onClick={envoyer}>Oui, envoyer</BoutonPrincipal></>
        : <BoutonPrincipal icone={Send} disabled={!pret} onClick={() => setConfirmer(true)}>Envoyer</BoutonPrincipal>}>
      {confirmer ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Envoyer ce message à <strong>{clientIds.length} destinataire(s)</strong> ? Chacun recevra un message personnalisé.</p>
      ) : (
        <div className="space-y-3">
          <Champ label="Type de message"><Liste icone={MessageCircle} value={source} onChange={(e) => setSource(e.target.value)} options={SOURCES} data-testid="source-envoi" /></Champ>
          {source === "interne" ? (
            <>
              <Champ label="Modèle de message" aide="Les variables {{nom}} {{code}} {{arrivee}} {{depart}} {{chambre}} {{hotel}} sont remplacées pour chaque client.">
                <Liste value={modeleId} onChange={(e) => setModeleId(e.target.value)} vide="— Écrire un texte libre —" options={modeles.map((m) => ({ valeur: m.id, libelle: m.nom }))} />
              </Champ>
              {!modeleId && <Champ label="Texte du message" requis><ZoneTexte rows={4} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={1000} /></Champ>}
            </>
          ) : modelesWa === null ? <p className="text-sm text-slate-500">Chargement des modèles Meta…</p> : modelesWa.length === 0 ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">Aucun modèle approuvé par Meta n'est disponible (WhatsApp non configuré ou aucun modèle approuvé). Voir Paramètres → WhatsApp.</p>
          ) : (
            <>
              <Champ label="Modèle approuvé par Meta" requis aide="Seuls les clients joignables par WhatsApp le reçoivent ; les autres sont comptés « sans WhatsApp ».">
                <Liste value={choixWa} onChange={(e) => setChoixWa(e.target.value)} vide="— Choisir un modèle —" data-testid="liste-modeles-wa-groupe" options={modelesWa.map((m) => ({ valeur: `${m.nom}|${m.langue}`, libelle: `${m.nom} · ${m.langue}` }))} />
              </Champ>
              {vars.map((v, i) => (
                <Champ key={i} label={`Variable {{${i + 1}}}`} requis aide="Raccourcis par client : {{nom}} {{code}} {{arrivee}} {{depart}} {{chambre}} {{hotel}}">
                  <Entree value={v} onChange={(e) => setVars((x) => x.map((y, k) => (k === i ? e.target.value : y)))} placeholder="Texte ou raccourci, ex. {{nom}}" />
                </Champ>
              ))}
            </>
          )}
          {apercu && <div><p className="mb-1 text-xs font-semibold text-slate-600">Aperçu</p><p className="whitespace-pre-wrap rounded-xl bg-[#1E90FF] p-3 text-sm text-white">{apercu}</p></div>}
        </div>
      )}
    </Modal>
  );
}
