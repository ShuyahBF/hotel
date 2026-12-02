// Liste des contacts du Centre de messagerie : avatar, nom, statut, canal, groupes, dernier message, bulle de non lus.
import React from "react";
import { ArrowDownLeft, ArrowUpRight, Ban, Clock3, Globe, MessageCircle, Users, Building2 } from "lucide-react";
import { depuis } from "../../lib/format";
import Vide from "../Vide";

const COULEURS = ["bg-sky-600", "bg-emerald-600", "bg-violet-600", "bg-amber-600", "bg-pink-600", "bg-cyan-700", "bg-indigo-600", "bg-rose-600"];
const CANAUX = {
  site: { libelle: "Site", icone: Globe, classe: "bg-sky-50 text-sky-800 ring-sky-200" },
  whatsapp: { libelle: "WhatsApp", icone: MessageCircle, classe: "bg-emerald-100 text-emerald-900 ring-emerald-400" },
  reception: { libelle: "Réception", icone: Building2, classe: "bg-amber-50 text-amber-800 ring-amber-200" },
  interne: { libelle: "Interne", icone: Users, classe: "bg-violet-50 text-violet-800 ring-violet-200" },
};

// Avatar à initiales : la couleur dépend du nom (stable)
export function Avatar({ nom, taille = 40 }) {
  const lettres = (nom || "?").replace(/^(Client|Visiteur|Agent)\s+/i, "").split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const h = [...(nom || "?")].reduce((s, c) => s + c.charCodeAt(0), 0);
  return <span style={{ width: taille, height: taille }} className={`flex shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${COULEURS[h % COULEURS.length]}`} aria-hidden="true">{lettres}</span>;
}

export function PastilleCanal({ canal }) {
  const c = CANAUX[canal] || CANAUX.reception;
  return <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${c.classe}`}><c.icone className="h-2.5 w-2.5" />{c.libelle}</span>;
}

// Fenêtre WhatsApp de 24 h : verte = réponse libre autorisée, grise = seuls les modèles approuvés par Meta (texte + pictogramme, jamais la couleur seule)
export function PastilleFenetre({ whatsapp }) {
  if (!whatsapp) return null;
  const ouverte = whatsapp.fenetre_ouverte;
  return (
    <span title={ouverte ? "Fenêtre de 24 h ouverte : réponse libre autorisée" : "Fenêtre de 24 h fermée : modèle Meta obligatoire"}
      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${ouverte ? "bg-emerald-50 text-emerald-800 ring-emerald-300" : "bg-slate-100 text-slate-600 ring-slate-300"}`}>
      <Clock3 className="h-2.5 w-2.5" />24 h {ouverte ? "ouverte" : "fermée"}
    </span>
  );
}

export function BulleNonLus({ n }) {
  if (!n) return null;
  return <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white" aria-label={`${n} message(s) non lu(s)`}>{n > 99 ? "99+" : n}</span>;
}

export default function ListeContacts({ contacts, selection, onBasculer, onOuvrir, ouvertId }) {
  if (!contacts.length) return <Vide icone={MessageCircle} titre="Aucun contact" texte="Aucun contact ne correspond à la recherche ou au filtre." />;
  return (
    <ul className={`divide-y rounded-xl border bg-white ${contacts.length > 30 ? "tbl-defile defile-fin" : ""}`} data-testid="liste-contacts">
      {contacts.map((c) => {
        const cle = `${c.id ?? "c"}-${c.client_id ?? "x"}`;
        const coche = selection.includes(c.client_id) && !!c.client_id;
        const ouvert = ouvertId !== null && ouvertId === c.id && c.id !== null;
        return (
          <li key={cle} data-testid="contact" aria-selected={coche || undefined}
            style={coche ? { background: "#f6a35b", color: "#0A1E3D" } : undefined}
            className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 ${coche ? "" : "hover:bg-[rgba(56,189,248,0.16)]"} ${ouvert ? "ring-2 ring-inset ring-brand" : ""}`}
            onClick={() => onOuvrir(c)}>
          {c.client_id ? (
              <input type="checkbox" checked={coche} onClick={(e) => e.stopPropagation()} onChange={() => onBasculer(c.client_id)} className="h-4 w-4 shrink-0" aria-label={`Sélectionner ${c.nom} pour l'envoi groupé`} />
            ) : <span className="w-4 shrink-0" />}
            <Avatar nom={c.nom} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-semibold">{c.nom}</span>
                {c.code && <code className="rounded bg-slate-100 px-1 text-[11px] text-slate-600">{c.code}</code>}
                {c.statut_client && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">{c.statut_client}</span>}
                {c.type === "client" && <PastilleCanal canal={c.canal} />}
                {c.whatsapp && <PastilleFenetre whatsapp={c.whatsapp} />}
                {c.type === "equipe" && <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900"><Users className="h-2.5 w-2.5" />Équipe</span>}
                {c.bloque && <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800"><Ban className="h-2.5 w-2.5" />Bloqué</span>}
                {(c.groupes || []).map((g) => <span key={g} className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800 ring-1 ring-indigo-200">{g}</span>)}
              </div>
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs opacity-75">
                {c.dernier_message ? <>{c.dernier_direction === "sortant" ? <ArrowUpRight className="h-3 w-3 shrink-0" /> : <ArrowDownLeft className="h-3 w-3 shrink-0" />}<span className="truncate">{c.dernier_message}</span></> : <em>Aucun message — cliquez pour démarrer</em>}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="text-[11px] opacity-70">{c.dernier_message_at && c.dernier_message ? depuis(c.dernier_message_at) : ""}</span>
              <BulleNonLus n={c.non_lus} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
