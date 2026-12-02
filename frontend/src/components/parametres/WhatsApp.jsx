// Rubrique « WhatsApp » des Paramètres : état de la connexion, adresse du webhook, modèles approuvés par Meta, guide de mise en route.
// Aucun secret n'est jamais affiché ni demandé ici : jeton, numéro et clés se saisissent dans Render.
import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, ExternalLink, LayoutTemplate, MessageCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { get } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { BoutonActualiser } from "../Boutons";
import Chargement from "../Chargement";
import DataTable from "../DataTable";
import { Section } from "../Champs";

// Copie un texte dans le presse-papiers avec toast « en cours » puis résultat
export const copier = async (texte, libelle) => {
  try { await navigator.clipboard.writeText(texte); toast.success(`${libelle} copié(e) dans le presse-papiers.`); } catch { toast.error("Copie impossible : sélectionnez le texte à la main."); }
};

// Ligne d'état : pictogramme + texte (jamais la couleur seule)
export const LigneEtat = ({ ok, libelle, detail }) => (
  <li className="flex items-start gap-2 text-sm">
    {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />}
    <span><b>{libelle}</b> : {ok ? "oui" : "non"}{detail && <span className="block text-xs text-slate-500">{detail}</span>}</span>
  </li>
);

const COLONNES = [
  { cle: "nom", titre: "Modèle", type: "texte" },
  { cle: "langue", titre: "Langue", type: "texte" },
  { cle: "categorie", titre: "Catégorie", type: "texte" },
  { cle: "nb_variables", titre: "Variables", type: "nombre" },
  { cle: "corps", titre: "Texte", type: "texte", rendu: (m) => <span className="block max-w-md truncate" title={m.corps}>{m.corps}</span> },
];

const ETAPES = [
  "Créez une application dans Meta for Developers (type « Business ») et ajoutez le produit WhatsApp ; enregistrez et vérifiez votre numéro WhatsApp Business.",
  "Dans Meta Business → Utilisateurs système, créez un utilisateur système et générez un jeton PERMANENT avec les droits « whatsapp_business_messaging » et « whatsapp_business_management ».",
  "Dans Render, sur le service de l'hôtel, ajoutez les variables : WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_WABA_ID, WHATSAPP_VERIFY_TOKEN (un mot de passe long de votre choix) et WHATSAPP_APP_SECRET (clé secrète de l'application Meta). Puis redéployez.",
  "Dans Meta → WhatsApp → Configuration → Webhook : collez l'adresse du webhook ci-dessus et le jeton de vérification (la valeur de WHATSAPP_VERIFY_TOKEN), puis abonnez-vous au champ « messages ».",
  "Dans le gestionnaire de modèles de messages de Meta, créez vos modèles (confirmation, rappel d'arrivée…) et attendez leur approbation : ils apparaissent alors dans la liste ci-dessus.",
  "Testez : écrivez au numéro WhatsApp depuis un téléphone ; la conversation apparaît dans le Centre de Messagerie avec la fenêtre de 24 h ouverte.",
];

export default function WhatsApp() {
  const [etat, setEtat] = useState(null);
  const [modeles, setModeles] = useState([]);
  const charger = useCallback(async () => {
    const [e, m] = await Promise.all([get("/whatsapp/etat"), get("/whatsapp/modeles")]);
    setEtat(e); setModeles(m);
    return m.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!etat) return <Chargement />;
  return (
    <div className="space-y-4" data-testid="rubrique-whatsapp">
      <div className="flex items-center gap-2"><MessageCircle className="h-5 w-5 text-emerald-600" /><h2 className="font-display text-lg font-semibold text-nuit">WhatsApp Business</h2>
        <span className="ml-auto"><BoutonActualiser libelle="WhatsApp" onActualiser={charger} resultat={(n) => `État WhatsApp actualisé : ${n} modèle(s) approuvé(s).`} /></span></div>
      <Section titre="État de la connexion" icone={MessageCircle} couleur="vert">
        <ul className="grid gap-2 sm:grid-cols-2">
          <LigneEtat ok={etat.configure} libelle="Connecté à WhatsApp" detail="Jeton et numéro définis dans Render" />
          <LigneEtat ok={etat.modeles_actifs} libelle="Modèles Meta disponibles" detail="Identifiant du compte WhatsApp Business défini" />
          <LigneEtat ok={etat.verification_definie} libelle="Jeton de vérification défini" />
          <LigneEtat ok={etat.signature_activee} libelle="Signature des appels de Meta contrôlée" detail="Recommandé : définissez WHATSAPP_APP_SECRET" />
        </ul>
      </Section>
      {etat.adresse_webhook && (
        <Section titre="Adresse du webhook (à coller dans Meta)" icone={ExternalLink} couleur="cyan">
          <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-xs ring-1 ring-slate-200" data-testid="adresse-webhook">{etat.adresse_webhook}</code>
            <button type="button" onClick={() => copier(etat.adresse_webhook, "Adresse du webhook")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-brand ring-1 ring-brand"><Copy className="h-4 w-4" />Copier</button></div>
        </Section>
      )}
      <Section titre="Modèles approuvés par Meta" icone={LayoutTemplate} couleur="violet">
        {modeles.length === 0 ? <p className="text-sm text-slate-600">Aucun modèle approuvé disponible (WhatsApp non configuré ou modèles en attente d'approbation).</p>
          : <DataTable colonnes={COLONNES} lignes={modeles.map((m) => ({ ...m, id: `${m.nom}|${m.langue}` }))} />}
      </Section>
      <Section titre="Mise en route en 6 étapes" icone={CheckCircle2} couleur="orange">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">{ETAPES.map((e) => <li key={e}>{e}</li>)}</ol>
        <p className="mt-2 text-xs text-slate-500">Les jetons et clés ne sont jamais saisis ni affichés dans ce site : ils restent dans les variables d'environnement de Render.</p>
      </Section>
    </div>
  );
}
