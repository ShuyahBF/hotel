// Bulle de message (calquée sur SAWALI) : sortant = bleu à droite, entrant = blanc à gauche, coches d'état, citation, pièces jointes.
import React from "react";
import { ArrowDownLeft, ArrowUpRight, AlertCircle, Check, CheckCheck, Clock, CornerUpLeft, FileText, Forward } from "lucide-react";
import { heureLocale } from "../../lib/format";

// Coches d'état d'un message sortant : texte accessible + couleur (jamais la couleur seule)
const ETATS = {
  envoye: { Icone: Check, couleur: "text-white/70", libelle: "Envoyé" },
  distribue: { Icone: CheckCheck, couleur: "text-white/70", libelle: "Distribué" },
  lu: { Icone: CheckCheck, couleur: "text-cyan-200", libelle: "Lu" },
  echec: { Icone: AlertCircle, couleur: "text-rose-200", libelle: "Échec d'envoi" },
};

export default function BulleMessage({ m, tous, selection, onBasculer, onRepondre }) {
  const sortant = m.direction === "sortant";
  const enSelection = Array.isArray(selection);
  const coche = enSelection && selection.includes(m.id);
  const citation = m.reponse_a_id ? tous.find((x) => x.id === m.reponse_a_id) : null;
  const etat = sortant ? ETATS[m.statut] || ETATS.envoye : null;
  return (
    <div className={`group flex items-center gap-2 rounded-md px-2 py-1 ${sortant ? "justify-end" : "justify-start"} ${coche ? "bg-sky-100/70" : "hover:bg-sky-50/50"}`}
      onClick={enSelection ? () => onBasculer(m) : undefined} data-testid={`msg-${m.id}`}>
      {enSelection && <input type="checkbox" checked={coche} readOnly className={`h-4 w-4 shrink-0 ${sortant ? "order-last" : ""}`} aria-label="Sélectionner ce message" />}
      <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${sortant ? (m.statut === "echec" ? "bg-rose-600 text-white ring-2 ring-rose-300" : "bg-[#1E90FF] text-white") : "border-l-4 border-sky-400 bg-white text-slate-900 ring-1 ring-slate-200"}`}>
        <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-[10px] opacity-80">
          {sortant ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownLeft className="h-3 w-3" />}
          <span>{sortant ? "Envoyé" : "Reçu"}{m.auteur ? ` · ${m.auteur}` : ""}</span>
          {m.transfere && <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold ${sortant ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}><Forward className="h-2.5 w-2.5" />Transféré</span>}
          {m.modele && <code className={`rounded px-1 ${sortant ? "bg-white/20" : "bg-slate-100"}`}>{m.modele}</code>}
        </div>
        {citation && (
          <div className={`mb-1 flex gap-1 rounded-lg border-l-4 px-2 py-1 text-xs italic ${sortant ? "border-white/70 bg-white/15" : "border-sky-500 bg-sky-50 text-slate-700"}`}>
            <CornerUpLeft className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2">{(citation.corps || `[${citation.media_type || "fichier"}]`).slice(0, 120)}</span>
          </div>
        )}
        {m.media_url && (
          <div className="mb-1">
            {m.media_type === "image" ? (
              <a href={m.media_url} target="_blank" rel="noreferrer"><img src={m.media_url} alt={m.media_nom || "Image jointe"} className="max-h-56 rounded-lg" loading="lazy" /></a>
            ) : m.media_type === "audio" ? (
              <audio controls src={m.media_url} className="h-9 max-w-full" />
            ) : (
              <a href={m.media_url} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium underline ${sortant ? "bg-white/15" : "bg-slate-100"}`}><FileText className="h-4 w-4" />{m.media_nom || "Document"}</a>
            )}
          </div>
        )}
        {m.corps && <p className="whitespace-pre-wrap break-words">{m.corps}</p>}
        {/* Échec d'envoi (WhatsApp a refusé le message) : ⚠ + raison, visibles sans survol */}
        {sortant && m.statut === "echec" && (
          <p className="mt-1 flex items-start gap-1 rounded-lg bg-white/20 px-2 py-1 text-xs font-semibold" data-testid="message-echec">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>⚠ Échec d'envoi{m.erreur ? ` : ${m.erreur}` : ""}</span>
          </p>
        )}
        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-80">
          <span>{heureLocale(m.envoye_at)}</span>
          {etat && <span className={`inline-flex items-center gap-0.5 ${etat.couleur}`}><etat.Icone className="h-3.5 w-3.5" /><span className="sr-only">{etat.libelle}</span></span>}
        </div>
      </div>
      {!enSelection && onRepondre && (
        <button type="button" onClick={() => onRepondre(m)} title="Répondre à ce message" aria-label="Répondre à ce message"
          className="hidden h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 group-hover:flex"><CornerUpLeft className="h-4 w-4" /></button>
      )}
    </div>
  );
}
