// Composeur de message : barre d'outils AU-DESSUS de la zone de saisie (joindre, modèles, emojis, note vocale, compteur),
// puis zone de texte (Ctrl/Cmd+Entrée envoie) et bouton « Envoyer ».
import React, { useEffect, useRef, useState } from "react";
import { CornerUpLeft, FileText, Mic, Paperclip, Send, Square, Trash2, X, Ban, LayoutTemplate, Loader2, MessageCircle, Clock3 } from "lucide-react";
import { toast } from "sonner";
import { envoyerFichier, get, post } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { Liste } from "../Champs";
import SelecteurEmojis from "./SelecteurEmojis";

const MAX = 4096;
const TAILLE_MAX = 16 * 1024 * 1024;

export default function Composeur({ conv, modeles, reponse, onAnnulerReponse, onEnvoye, onOuvrirModeleWa }) {
  const [texte, setTexte] = useState("");
  const [fichier, setFichier] = useState(null); // { file, apercu }
  const [envoi, setEnvoi] = useState(false);
  const [rec, setRec] = useState(null); // { recorder, debut } pendant l'enregistrement
  const [secondes, setSecondes] = useState(0);
  const zone = useRef(null);
  const input = useRef(null);

  // Chronomètre de la note vocale
  useEffect(() => {
    if (!rec) return undefined;
    const t = setInterval(() => setSecondes(Math.floor((Date.now() - rec.debut) / 1000)), 500);
    return () => clearInterval(t);
  }, [rec]);

  // Conversation WhatsApp : tant que la fenêtre de 24 h est fermée, seuls les modèles Meta peuvent partir
  const wa = conv.whatsapp?.actif ? conv.whatsapp : null;
  const ferme = !!wa && !wa.fenetre_ouverte;

  if (conv.bloque) {
    return (
      <div className="flex items-center gap-2 border-t bg-rose-50 px-4 py-3 text-sm text-rose-800" data-testid="composeur-bloque">
        <Ban className="h-4 w-4" />Contact bloqué : aucun envoi possible. Débloquez-le (pictogramme en haut) pour écrire.
      </div>
    );
  }

  // Insère un emoji à la position du curseur
  const insererEmoji = (e) => {
    const z = zone.current;
    const d = z ? z.selectionStart : texte.length;
    const f = z ? z.selectionEnd : texte.length;
    setTexte((t) => t.slice(0, d) + e + t.slice(f));
    setTimeout(() => { z?.focus(); z?.setSelectionRange(d + e.length, d + e.length); }, 0);
  };

  // Choix d'un fichier (image, PDF, audio ; 16 Mo au plus)
  const choisir = (f) => {
    if (!f) return;
    if (f.size > TAILLE_MAX) { toast.error("Fichier trop volumineux (16 Mo au plus)."); return; }
    setFichier({ file: f, apercu: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
  };

  // Modèle de message : le texte est personnalisé par le serveur puis reste modifiable
  const appliquerModele = async (id) => {
    if (!id) return;
    const id_toast = toast.loading("Préparation du modèle en cours…");
    try {
      const r = await get(`/messagerie/modeles/${id}/rendu`, { conversation_id: conv.id });
      setTexte(r.corps);
      toast.success(`Modèle « ${r.modele} » inséré : vous pouvez le modifier.`, { id: id_toast });
    } catch (e) { toast.error(e.message, { id: id_toast }); }
  };

  // Le .webm de l'enregistreur du navigateur n'est pas accepté par WhatsApp : pas d'envoi, avertissement
  const noteInterdite = (f) => wa && /\.webm$/i.test(f?.name || "");

  // Note vocale : MediaRecorder → fichier .webm joint au message (absence de micro gérée)
  const demarrerNote = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { toast.error("Enregistrement vocal indisponible sur cet appareil."); return; }
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(flux);
      const morceaux = [];
      recorder.ondataavailable = (e) => e.data.size && morceaux.push(e.data);
      recorder.onstop = () => {
        flux.getTracks().forEach((t) => t.stop());
        const blob = new Blob(morceaux, { type: "audio/webm" });
        if (blob.size) setFichier({ file: new File([blob], "note-vocale.webm", { type: "audio/webm" }), apercu: null });
      };
      recorder.start();
      setSecondes(0);
      setRec({ recorder, debut: Date.now() });
    } catch { toast.error("Micro inaccessible : autorisez-le dans le navigateur ou utilisez « Joindre »."); }
  };
  const arreterNote = () => { rec?.recorder.stop(); setRec(null); };

  // Envoi : téléverse d'abord la pièce jointe puis poste le message
  const envoyer = async () => {
    if (envoi || (!texte.trim() && !fichier)) return;
    if (noteInterdite(fichier?.file)) { toast.error("Note vocale non acceptée par WhatsApp : joignez un fichier MP3, OGG ou M4A."); return; }
    setEnvoi(true);
    const id = toast.loading("Envoi du message en cours…");
    try {
      let media = {};
      if (fichier) {
        const f = await envoyerFichier("/messagerie/fichier", fichier.file);
        media = { media_url: f.url, media_type: f.type, media_nom: f.nom };
      }
      const m = await post(`/messagerie/conversations/${conv.id}/messages`, { corps: texte, reponse_a_id: reponse?.id || null, ...media });
      toast.success("Message envoyé.", { id });
      setTexte(""); setFichier(null); onAnnulerReponse?.();
      onEnvoye(m);
    } catch (e) {
      toast.error(e.message, { id, duration: 7000 });
      // Fenêtre refermée entre-temps : on propose directement le choix d'un modèle approuvé
      if (e.statut === 409 && /Fenêtre WhatsApp/i.test(e.message)) onOuvrirModeleWa?.();
    } finally { setEnvoi(false); }
  };

  const mm = String(Math.floor(secondes / 60)).padStart(2, "0"), ss = String(secondes % 60).padStart(2, "0");
  return (
    <div className="border-t bg-white px-4 py-3" data-testid="composeur">
      {reponse && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border-l-4 border-sky-500 bg-sky-50 px-3 py-2">
          <CornerUpLeft className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <p className="min-w-0 flex-1 truncate text-xs italic text-slate-700">Réponse à : {(reponse.corps || `[${reponse.media_type || "fichier"}]`).slice(0, 120)}</p>
          <button type="button" onClick={onAnnulerReponse} className="text-xs text-rose-600 hover:underline" aria-label="Annuler la réponse"><X className="inline h-4 w-4" />Annuler</button>
        </div>
      )}
      {rec && (
        <div className="mb-2 flex items-center gap-3 rounded-lg bg-rose-50 px-3 py-2 ring-1 ring-rose-200">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
          <span className="text-sm font-medium tabular-nums text-rose-700">Enregistrement… {mm}:{ss}</span>
          <button type="button" onClick={arreterNote} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white"><Square className="h-3 w-3" />Terminer</button>
        </div>
      )}
      {fichier && (
        <div className="mb-2 flex items-center gap-3 rounded-lg bg-emerald-50 p-2 ring-1 ring-emerald-200" data-testid="fichier-en-attente">
          {fichier.apercu ? <img src={fichier.apercu} alt="" className="h-12 w-12 rounded object-cover" /> : fichier.file.type.startsWith("audio") ? <Mic className="h-8 w-8 text-emerald-700" /> : <FileText className="h-8 w-8 text-emerald-700" />}
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-emerald-900">{fichier.file.name}</p><p className="text-[10px] text-emerald-700">{(fichier.file.size / 1024).toFixed(0)} Ko</p></div>
          <button type="button" onClick={() => setFichier(null)} className="text-xs text-rose-600 hover:underline"><Trash2 className="mr-1 inline h-4 w-4" />Retirer</button>
        </div>
      )}
      {ferme && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="fenetre-fermee-composeur">
          <Clock3 className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1">Fenêtre de 24 h fermée : le texte libre et les pièces jointes sont désactivés. Envoyez un modèle approuvé par Meta.</span>
          <BoutonModeleWa onClick={onOuvrirModeleWa} principal />
        </div>
      )}
      {/* Barre d'outils au-dessus de la zone de saisie */}
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5" data-testid="composeur-outils">
        <input ref={input} type="file" accept="image/*,audio/*,application/pdf" className="hidden" onChange={(e) => { choisir(e.target.files?.[0]); e.target.value = ""; }} data-testid="champ-fichier" />
        <button type="button" disabled={ferme || envoi || !!fichier || !!rec} onClick={() => input.current?.click()} title="Joindre un fichier (image, PDF, audio — 16 Mo max)" aria-label="Joindre un fichier"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"><Paperclip className="h-4 w-4" /></button>
        <button type="button" disabled={ferme || envoi || !!fichier || !!rec} onClick={demarrerNote} title="Enregistrer une note vocale" aria-label="Enregistrer une note vocale"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-40"><Mic className="h-4 w-4" /></button>
        <SelecteurEmojis onChoisir={insererEmoji} disabled={envoi || ferme} />
        {wa && !ferme && <BoutonModeleWa onClick={onOuvrirModeleWa} />}
        <div className="w-52 max-w-full" title="Modèles de messages">
          <Liste icone={LayoutTemplate} disabled={ferme} value="" onChange={(e) => appliquerModele(e.target.value)} vide="Modèles de messages…" options={modeles.map((m) => ({ valeur: m.id, libelle: m.nom }))} aria-label="Modèles de messages" />
        </div>
        <span className="ml-auto text-[10px] tabular-nums text-slate-400">{texte.length} / {MAX}</span>
      </div>
      <div className="flex items-end gap-2">
        <textarea ref={zone} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={MAX} rows={3} data-testid="zone-message" disabled={ferme}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); envoyer(); } }}
          placeholder={ferme ? "Fenêtre de 24 h fermée : utilisez « Modèle WhatsApp »" : fichier ? "Légende (facultative)…" : "Tapez votre message… (Ctrl + Entrée pour envoyer)"}
          className="min-h-[76px] max-h-56 min-w-0 flex-1 resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:bg-slate-100 disabled:text-slate-400" />
        <button type="button" onClick={envoyer} disabled={ferme || envoi || (!texte.trim() && !fichier)} data-testid="bouton-envoyer"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40">
          {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{envoi ? "Envoi…" : "Envoyer"}
        </button>
      </div>
    </div>
  );
}


// Bouton « Modèle WhatsApp » : principal (couleur pleine) quand la fenêtre est fermée, pictogramme seul sinon
function BoutonModeleWa({ onClick, principal = false }) {
  if (principal) {
    return <button type="button" onClick={onClick} data-testid="bouton-modele-wa" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"><MessageCircle className="h-4 w-4" />Modèle WhatsApp</button>;
  }
  return <button type="button" onClick={onClick} title="Envoyer un modèle WhatsApp approuvé par Meta" aria-label="Modèle WhatsApp" data-testid="bouton-modele-wa" className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"><MessageCircle className="h-4 w-4" /></button>;
}
