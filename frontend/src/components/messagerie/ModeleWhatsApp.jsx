// Envoi d'un MODÈLE approuvé par Meta (WhatsApp) : seul message autorisé hors fenêtre de 24 h, utilisable aussi dans la fenêtre.
// Choix du modèle (liste déroulante), un champ par variable {{1}}, {{2}}…, aperçu du texte, envoi avec toasts « … en cours » puis résultat.
import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { LayoutTemplate, MessageCircle, Send, Settings } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import Modal from "../Modal";
import Chargement from "../Chargement";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Liste } from "../Champs";

// Remplace {{1}}, {{2}}… par les valeurs saisies (laisse {{n}} visible tant que la valeur manque)
export const rendreModele = (corps, valeurs) => (corps || "").replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => (valeurs[Number(n) - 1]?.trim() ? valeurs[Number(n) - 1] : m));

export default function ModeleWhatsApp({ conversationId, onFermer, onEnvoye }) {
  const [modeles, setModeles] = useState(null);
  const [choix, setChoix] = useState("");
  const [valeurs, setValeurs] = useState([]);
  const [erreurVars, setErreurVars] = useState(false);

  useEffect(() => { get("/whatsapp/modeles").then(setModeles).catch(() => setModeles([])); }, []);
  const modele = useMemo(() => (modeles || []).find((m) => `${m.nom}|${m.langue}` === choix), [modeles, choix]);
  // Les champs de variables suivent le modèle choisi
  useEffect(() => { setValeurs(Array(modele?.nb_variables || 0).fill("")); setErreurVars(false); }, [modele]);

  const envoyer = async () => {
    if (!modele) return;
    if (valeurs.some((v) => !v.trim())) { setErreurVars(true); return; }
    try {
      const m = await avecAvis("Envoi du modèle en cours…", () => post(`/messagerie/conversations/${conversationId}/modele-whatsapp`, { nom: modele.nom, langue: modele.langue, variables: valeurs }),
        (r) => (r.statut === "echec" ? `Modèle refusé par WhatsApp : ${r.erreur || "échec d'envoi"}` : "Modèle envoyé par WhatsApp."));
      onEnvoye(m);
    } catch { /* déjà signalé par le toast */ }
  };

  return (
    <Modal titre="Modèle WhatsApp" sousTitre="Message approuvé par Meta" icone={MessageCircle} couleur="vert" taille="xl" onFermer={onFermer}
      pied={<BoutonPrincipal icone={Send} couleur="vert" disabled={!modele} onClick={envoyer}>Envoyer le modèle</BoutonPrincipal>}>
      {modeles === null ? <Chargement /> : modeles.length === 0 ? (
        <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="aucun-modele">
          <p className="flex items-start gap-2"><LayoutTemplate className="mt-0.5 h-5 w-5 shrink-0" />Aucun modèle approuvé n'est disponible : WhatsApp n'est pas encore configuré, ou aucun modèle n'a été approuvé par Meta.</p>
          <Link to="/portail/parametres?rubrique=whatsapp" onClick={onFermer} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-brand ring-1 ring-brand"><Settings className="h-3.5 w-3.5" />Ouvrir Paramètres → WhatsApp</Link>
        </div>
      ) : (
        <div className="space-y-3">
          <Champ label="Modèle approuvé" requis aide="Hors fenêtre de 24 h, WhatsApp n'accepte que ces modèles.">
            <Liste icone={LayoutTemplate} value={choix} onChange={(e) => setChoix(e.target.value)} vide="— Choisir un modèle —" data-testid="liste-modeles-wa"
              options={modeles.map((m) => ({ valeur: `${m.nom}|${m.langue}`, libelle: `${m.nom} · ${m.langue} · ${m.categorie || "—"}` }))} />
          </Champ>
          {modele && (
            <>
              {valeurs.map((v, i) => (
                <Champ key={i} label={`Variable {{${i + 1}}}`} requis erreur={erreurVars && !v.trim() ? "Toutes les variables sont obligatoires." : undefined}>
                  <Entree value={v} onChange={(e) => setValeurs((x) => x.map((y, k) => (k === i ? e.target.value : y)))} placeholder={`Valeur de {{${i + 1}}}`} data-testid={`variable-${i + 1}`} />
                </Champ>
              ))}
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-600">Aperçu</p>
                <div className="rounded-xl bg-[#1E90FF] p-3 text-sm text-white" data-testid="apercu-modele">
                  {modele.en_tete && <p className="mb-1 font-semibold">{rendreModele(modele.en_tete, valeurs)}</p>}
                  <p className="whitespace-pre-wrap">{rendreModele(modele.corps, valeurs)}</p>
                  {modele.pied && <p className="mt-1 text-xs opacity-80">{modele.pied}</p>}
                  {(modele.boutons || []).length > 0 && <p className="mt-1 text-xs opacity-80">Boutons : {modele.boutons.join(" · ")}</p>}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
