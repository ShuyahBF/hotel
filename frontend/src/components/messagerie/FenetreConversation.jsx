// Fenêtre de conversation (calquée sur SAWALI) : en-tête + pictogrammes d'action, onglets Discussion / Groupes / Séjours et services,
// bulles, relecture automatique toutes les 5 s, composeur, sélection de messages pour transfert.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Bell, BellOff, Ban, Clock3, Forward, History, Lock, Unlock, X, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { get, patch } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { titreMenu } from "../../lib/titreMenu";
import { dateFr, heureLocale } from "../../lib/format";
import { Liste, Entree } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import Etat from "../Etat";
import { STATUT_RESA } from "../../lib/constantes";
import Chargement from "../Chargement";
import Vide from "../Vide";
import { Avatar, PastilleCanal } from "./ListeContacts";
import BulleMessage from "./BulleMessage";
import Composeur from "./Composeur";
import ModeleWhatsApp from "./ModeleWhatsApp";
import TransfertMessages from "./TransfertMessages";

const jourDe = (iso) => { const t = new Date(String(iso).endsWith("Z") ? iso : `${iso}Z`); return t.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); };

export default function FenetreConversation({ contact, modeles, onFermer, onMaj }) {
  const { peut, user } = useAuth();
  const [conv, setConv] = useState(contact);
  const [messages, setMessages] = useState(null);
  const [onglet, setOnglet] = useState("discussion");
  const [reponse, setReponse] = useState(null);
  const [selection, setSelection] = useState(null); // null = hors mode sélection
  const [transfert, setTransfert] = useState(false);
  const [modeleWa, setModeleWa] = useState(false); // fenêtre « Modèle WhatsApp » ouverte
  const [nouveaux, setNouveaux] = useState(false);
  const [chargeEnCours, setChargeEnCours] = useState(false);
  const [sejours, setSejours] = useState(null);
  const [groupesConnus, setGroupesConnus] = useState([]);
  const [autreGroupe, setAutreGroupe] = useState(null);
  const zone = useRef(null);
  const fin = useRef(null);
  const dernierId = useRef(0);
  const equipe = conv.type === "equipe";
  // onMaj change à chaque affichage du parent : on le garde dans une référence pour ne pas relancer le chargement en boucle
  const majRef = useRef(onMaj);
  majRef.current = onMaj;

  const procheDuBas = () => { const z = zone.current; return !z || z.scrollHeight - z.scrollTop - z.clientHeight < 120; };
  const defilerBas = () => setTimeout(() => fin.current?.scrollIntoView({ block: "end" }), 30);

  // Chargement initial (tous les messages) ou relecture (seulement les nouveaux, après le dernier id connu)
  const charger = useCallback(async (relecture = false) => {
    const r = await get(`/messagerie/conversations/${conv.id}/messages`, relecture ? { apres: dernierId.current } : {});
    setConv((c) => ({ ...c, ...r.conversation }));
    if (!relecture) {
      setMessages(r.messages);
    } else if (r.messages.length) {
      const bas = procheDuBas();
      setMessages((m) => [...(m || []), ...r.messages.filter((x) => !(m || []).some((y) => y.id === x.id))]);
      if (bas) defilerBas(); else setNouveaux(true);
    }
    if (r.messages.length) dernierId.current = Math.max(dernierId.current, ...r.messages.map((x) => x.id));
    majRef.current();
    return r.messages.length;
  }, [conv.id]);

  useEffect(() => { charger(false).then(defilerBas).catch((e) => toast.error(e.message)); }, [charger]);
  // Relecture automatique toutes les 5 secondes
  useEffect(() => { const t = setInterval(() => charger(true).catch(() => {}), 5000); return () => clearInterval(t); }, [charger]);
  // Les statuts (distribué / lu) évoluent : relecture complète toutes les 15 s sans toucher au défilement
  useEffect(() => {
    const t = setInterval(() => get(`/messagerie/conversations/${conv.id}/messages`, { lire: "false" }).then((r) => setMessages(r.messages)).catch(() => {}), 15000);
    return () => clearInterval(t);
  }, [conv.id]);

  // Séjours du client (si le droit de lecture des réservations existe)
  useEffect(() => {
    if (!conv.client_id || !peut("reservations")) { setSejours([]); return; }
    get("/reservations", { client_id: conv.client_id }).then(setSejours).catch(() => setSejours([]));
  }, [conv.client_id, peut]);
  useEffect(() => { if (!equipe) get("/messagerie/groupes").then(setGroupesConnus).catch(() => {}); }, [equipe]);

  // Séjour en cours ou à venir (bandeau en haut de la discussion)
  const sejour = useMemo(() => (sejours || []).find((s) => s.statut === "arrivee") || (sejours || []).filter((s) => ["confirmee", "en_attente"].includes(s.statut)).sort((a, b) => a.date_arrivee.localeCompare(b.date_arrivee))[0], [sejours]);

  const actualiser = () => avecAvis("Actualisation de la conversation en cours…", async () => { setChargeEnCours(true); try { return await charger(false); } finally { setChargeEnCours(false); } }, (n) => `Conversation actualisée : ${n} message(s).`).then(defilerBas).catch(() => {});

  // Blocage / déblocage avec confirmation
  const bloquer = async () => {
    const cible = !conv.bloque;
    if (!window.confirm(cible ? "Bloquer ce contact ? Plus aucun message ne pourra lui être envoyé." : "Débloquer ce contact ?")) return;
    const c = await avecAvis(cible ? "Blocage en cours…" : "Déblocage en cours…", () => patch(`/messagerie/conversations/${conv.id}`, { bloque: cible }), cible ? "Contact bloqué." : "Contact débloqué.").catch(() => null);
    if (c) { setConv((x) => ({ ...x, ...c })); onMaj(); }
  };
  const alerte = async () => {
    const c = await avecAvis("Mise à jour de l'alerte en cours…", () => patch(`/messagerie/conversations/${conv.id}`, { alerte_gerant: !conv.alerte_gerant }), !conv.alerte_gerant ? "Alerte du gérant activée." : "Alerte du gérant désactivée.").catch(() => null);
    if (c) setConv((x) => ({ ...x, ...c }));
  };
  const majGroupes = async (groupes) => {
    const c = await avecAvis("Mise à jour des groupes en cours…", () => patch(`/messagerie/conversations/${conv.id}`, { groupes }), "Groupes mis à jour.").catch(() => null);
    if (c) { setConv((x) => ({ ...x, ...c })); onMaj(); }
  };
  const basculerSel = (m) => setSelection((s) => (s.includes(m.id) ? s.filter((x) => x !== m.id) : s.length < 20 ? [...s, m.id] : s));

  const ajoutGroupe = (v) => {
    if (v === "__autre") { setAutreGroupe(""); return; }
    if (v && !(conv.groupes || []).includes(v)) majGroupes([...(conv.groupes || []), v]);
  };

  // Classes d'un onglet (même style que SAWALI)
  const Onglet = ({ id, children }) => (
    <button type="button" role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)} data-testid={`onglet-${id}`}
      className={`flex-1 whitespace-nowrap px-2 py-2 text-sm font-medium ${onglet === id ? "border-b-2 border-brand bg-white text-brand" : "text-slate-600 hover:bg-slate-100"}`}>{children}</button>
  );
  const Pic = ({ icone: I, titre, onClick, actif, couleur = "border-slate-300 bg-white text-slate-700 hover:bg-slate-50", testid }) => (
    <button type="button" onClick={onClick} title={titre} aria-label={titre} aria-pressed={actif} data-testid={testid}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border ${actif ? "border-sky-500 bg-sky-100 text-sky-800" : couleur}`}><I className="h-4 w-4" /></button>
  );

  let jourPrecedent = "";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onFermer()} role="dialog" aria-modal="true" aria-label="Conversation" data-testid="fenetre-conversation">
      <div className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl" style={{ height: "85dvh" }}>
        {/* En-tête : avatar, nom, code, pictogrammes d'action */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-nuit px-4 py-3 text-white">
          <Avatar nom={conv.nom} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-base font-semibold">{conv.nom}</h2>
            <p className="flex items-center gap-1.5 text-xs text-sky-200">{conv.code && <code>{conv.code}</code>}{!equipe && <PastilleCanal canal={conv.canal} />}{conv.bloque && <span className="font-semibold text-rose-300">· Bloqué</span>}</p>
          </div>
          <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
            {!equipe && <Pic icone={conv.bloque ? Unlock : Lock} titre={conv.bloque ? "Débloquer ce contact" : "Bloquer ce contact"} onClick={bloquer} couleur="border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100" testid="action-bloquer" />}
            {!equipe && <Pic icone={conv.alerte_gerant ? Bell : BellOff} titre={conv.alerte_gerant ? "Alerte du gérant activée (cliquer pour désactiver)" : "Alerte du gérant désactivée (cliquer pour activer)"} onClick={alerte} couleur="border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100" />}
            <Pic icone={Forward} titre={selection ? "Annuler la sélection" : "Sélectionner des messages à transférer"} actif={!!selection} onClick={() => setSelection((s) => (s ? null : []))} testid="action-selection" />
            <button type="button" onClick={actualiser} title="Actualiser la conversation" aria-label="Actualiser la conversation" className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"><RefreshCw className={`h-4 w-4 ${chargeEnCours ? "animate-spin" : ""}`} /></button>
            <button type="button" onClick={onFermer} aria-label="Fermer" title="Fermer" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
        </div>
        {!equipe && (
          <div className="flex overflow-x-auto border-b bg-slate-50/70" role="tablist">
            <Onglet id="discussion">{titreMenu("discussion")}</Onglet>
            <Onglet id="groupes">{titreMenu("groupes")} ({(conv.groupes || []).length})</Onglet>
            <Onglet id="sejours">{titreMenu("séjours et services")}</Onglet>
          </div>
        )}

        {onglet === "groupes" && !equipe ? (
          <div className="flex-1 space-y-3 overflow-y-auto p-4" data-testid="contenu-groupes">
            <div className="flex flex-wrap gap-1.5">
              {(conv.groupes || []).length === 0 && <p className="text-sm text-slate-500">Ce contact n'appartient à aucun groupe.</p>}
              {(conv.groupes || []).map((g) => (
                <span key={g} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 ring-1 ring-indigo-200">{g}
                  <button type="button" onClick={() => majGroupes(conv.groupes.filter((x) => x !== g))} aria-label={`Retirer le groupe ${g}`}><X className="h-3 w-3" /></button></span>
              ))}
            </div>
            <Liste value="" onChange={(e) => ajoutGroupe(e.target.value)} vide="Ajouter à un groupe…" options={[...groupesConnus.filter((g) => !(conv.groupes || []).includes(g)), { valeur: "__autre", libelle: "Autre…" }]} aria-label="Ajouter à un groupe" />
            {autreGroupe !== null && (
              <div className="flex gap-2"><Entree value={autreGroupe} onChange={(e) => setAutreGroupe(e.target.value)} placeholder="Nom du nouveau groupe" maxLength={40} />
                <BoutonPrincipal onClick={() => { if (autreGroupe.trim()) majGroupes([...(conv.groupes || []), autreGroupe.trim()]); setAutreGroupe(null); }}>Ajouter</BoutonPrincipal></div>
            )}
          </div>
        ) : onglet === "sejours" && !equipe ? (
          <div className="flex-1 overflow-y-auto p-4" data-testid="contenu-sejours">
            {!conv.client_id ? <Vide icone={History} titre="Visiteur sans fiche client" texte="Aucun séjour n'est rattaché à ce visiteur du site." />
              : !peut("reservations") ? <Vide icone={Lock} titre="Accès non autorisé" texte="Votre rôle ne permet pas de consulter les séjours." />
              : sejours === null ? <Chargement /> : sejours.length === 0 ? <Vide icone={History} titre="Aucun séjour" />
              : <ul className="space-y-2">{sejours.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl border bg-slate-50/60 p-3 text-sm">
                  <code className="font-semibold text-brand">{s.code}</code><Etat table={STATUT_RESA} valeur={s.statut} />
                  <span className="text-slate-600">{dateFr(s.date_arrivee)} → {dateFr(s.date_depart)} · {s.chambre}</span></li>))}</ul>}
          </div>
        ) : (
          <>
            {/* Bandeau de la fenêtre WhatsApp de 24 h (conversations WhatsApp seulement) */}
            {conv.whatsapp?.actif && (conv.whatsapp.fenetre_ouverte ? (
              <div className="flex items-center gap-2 border-b bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-900" data-testid="bandeau-fenetre-ouverte">
                <Clock3 className="h-4 w-4 shrink-0" />Fenêtre 24 h ouverte — réponse libre autorisée · expire à {heureLocale(conv.whatsapp.fenetre_expire_le)}
              </div>
            ) : (
              <div className="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900" data-testid="bandeau-fenetre-fermee">
                <Clock3 className="h-4 w-4 shrink-0" />Fenêtre 24 h fermée — seuls les modèles approuvés par Meta peuvent être envoyés
              </div>
            ))}
            {sejour && (
              <div className="flex flex-wrap items-center gap-2 border-b bg-emerald-50/60 px-4 py-2 text-xs" data-testid="bandeau-sejour">
                <History className="h-4 w-4 text-emerald-700" /><code className="font-semibold">{sejour.code}</code><Etat table={STATUT_RESA} valeur={sejour.statut} />
                <span className="text-slate-700">{dateFr(sejour.date_arrivee)} → {dateFr(sejour.date_depart)} · chambre {sejour.chambre_numero}</span>
              </div>
            )}
            <div ref={zone} onScroll={() => procheDuBas() && setNouveaux(false)} className="relative flex-1 space-y-1 overflow-y-auto bg-slate-50/60 p-3 defile-fin" data-testid="zone-messages">
              {messages === null ? <Chargement /> : messages.length === 0 ? <p className="py-10 text-center text-sm italic text-slate-400">Aucun message échangé pour l'instant.</p> : messages.map((m) => {
                const j = jourDe(m.envoye_at); const sep = j !== jourPrecedent; jourPrecedent = j;
                return (
                  <React.Fragment key={m.id}>
                    {sep && <div className="py-1 text-center"><span className="rounded-full bg-slate-200 px-3 py-0.5 text-[11px] font-medium capitalize text-slate-600">{j}</span></div>}
                    <BulleMessage m={m} tous={messages} selection={selection} onBasculer={basculerSel} onRepondre={setReponse} />
                  </React.Fragment>
                );
              })}
              <div ref={fin} />
              {nouveaux && (
                <button type="button" onClick={() => { defilerBas(); setNouveaux(false); }} className="sticky bottom-1 left-full ml-auto flex items-center gap-1 rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white shadow-lg" data-testid="nouveaux-messages">
                  <ArrowDown className="h-3.5 w-3.5" />Nouveaux messages
                </button>
              )}
            </div>
            {selection ? (
              <div className="flex items-center justify-between gap-2 border-t border-sky-200 bg-sky-50 px-4 py-2 text-sm" data-testid="barre-selection">
                <span>{selection.length} message(s) sélectionné(s) (20 au plus)</span>
                <BoutonPrincipal icone={Forward} couleur="nuit" disabled={!selection.length} onClick={() => setTransfert(true)}>Transférer</BoutonPrincipal>
              </div>
            ) : (
              <Composeur conv={conv} modeles={modeles} reponse={reponse} onAnnulerReponse={() => setReponse(null)} onOuvrirModeleWa={() => setModeleWa(true)}
                onEnvoye={(m) => { setMessages((x) => [...(x || []), m]); dernierId.current = Math.max(dernierId.current, m.id); defilerBas(); onMaj(); }} />
            )}
          </>
        )}
      </div>
      {modeleWa && <ModeleWhatsApp conversationId={conv.id} onFermer={() => setModeleWa(false)}
        onEnvoye={(m) => { setModeleWa(false); setMessages((x) => [...(x || []), m]); dernierId.current = Math.max(dernierId.current, m.id); defilerBas(); charger(true).catch(() => {}); onMaj(); }} />}
      {transfert && <TransfertMessages messageIds={selection} convSourceId={conv.id} onFermer={() => setTransfert(false)} onFait={() => { setTransfert(false); setSelection(null); onMaj(); }} />}
    </div>
  );
}
