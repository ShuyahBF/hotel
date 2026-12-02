// Chat visiteur (bouton flottant bas-droite) : un visiteur écrit à l'hôtel ; la conversation apparaît dans le Centre de messagerie.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, MessageCircle, Phone, Send, User, X } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { heureLocale } from "../../lib/format";
import { Champ, Entree, ZoneTexte } from "../Champs";

const CLE = "hotel_chat_jeton";
// Le stockage navigateur peut être indisponible : tout est protégé
const lire = () => { try { return localStorage.getItem(CLE); } catch { return null; } };
const ecrire = (j) => { try { j ? localStorage.setItem(CLE, j) : localStorage.removeItem(CLE); } catch { /* ignoré */ } };

export default function ChatVisiteur() {
  const [ouvert, setOuvert] = useState(false);
  const [jeton, setJeton] = useState(lire());
  const [msgs, setMsgs] = useState([]);
  const [texte, setTexte] = useState("");
  const [f, setF] = useState({ nom: "", contact: "", message: "" });
  const [enCours, setEnCours] = useState(false);
  const bas = useRef(null);
  const dernier = useRef(0);

  // Relit les nouveaux messages (après le dernier id connu)
  const relire = useCallback(async () => {
    if (!jeton) return;
    try {
      const nouveaux = await get(`/public/chat/${jeton}`, { apres: dernier.current });
      if (nouveaux.length) { dernier.current = nouveaux[nouveaux.length - 1].id; setMsgs((m) => [...m, ...nouveaux]); }
    } catch (e) { if (e.statut === 404) { ecrire(null); setJeton(null); setMsgs([]); dernier.current = 0; } }
  }, [jeton]);

  // Relecture toutes les 5 secondes tant que la fenêtre est ouverte
  useEffect(() => {
    if (!ouvert || !jeton) return undefined;
    relire();
    const t = setInterval(relire, 5000);
    return () => clearInterval(t);
  }, [ouvert, jeton, relire]);
  useEffect(() => { bas.current?.scrollIntoView({ block: "end" }); }, [msgs, ouvert]);

  const demarrer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const r = await avecAvis("Patientez… envoi du message", () => post("/public/chat", f), "Message envoyé : l'hôtel vous répondra ici.");
      ecrire(r.jeton); dernier.current = 0; setMsgs([]); setJeton(r.jeton);
    } catch { /* déjà signalé */ } finally { setEnCours(false); }
  };
  const envoyer = async (e) => {
    e.preventDefault();
    if (!texte.trim()) return;
    try { await post(`/public/chat/${jeton}/messages`, { corps: texte }); setTexte(""); relire(); } catch (err) { erreur(err); }
  };

  return (
    <>
      {!ouvert && (
        <button onClick={() => setOuvert(true)} className="fixed bottom-4 right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-brand px-5 font-semibold text-white shadow-xl hover:bg-brand-dark" aria-label="Écrire à l'hôtel">
          <MessageCircle className="h-5 w-5" /><span className="hidden sm:inline">Écrivez-nous</span>
        </button>
      )}
      {ouvert && (
        <div className="fixed inset-x-2 bottom-2 z-50 flex max-h-[80dvh] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96" role="dialog" aria-label="Discussion avec l'hôtel">
          <div className="flex items-center gap-2 bg-nuit px-4 py-3 text-white">
            <MessageCircle className="h-5 w-5 text-sky-300" /><h2 className="flex-1 font-display text-sm font-semibold">Discutez avec la réception</h2>
            <button onClick={() => setOuvert(false)} aria-label="Fermer le chat" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/10"><X className="h-4 w-4" /></button>
          </div>
          {!jeton ? (
            <form onSubmit={demarrer} className="space-y-3 overflow-y-auto p-4">
              <p className="text-sm text-slate-600">Posez votre question : nous répondons dans cette fenêtre.</p>
              <Champ label="Votre nom" requis><Entree icone={User} required minLength={2} value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder="BADINI Awa" /></Champ>
              <Champ label="Téléphone ou e-mail" requis><Entree icone={Phone} required minLength={5} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="awa.badini@gmail.com" /></Champ>
              <Champ label="Votre message" requis><ZoneTexte required maxLength={1000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Champ>
              <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white disabled:opacity-60"><Send className="h-4 w-4" />Envoyer</button>
            </form>
          ) : (
            <>
              <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 p-3" style={{ minHeight: "14rem" }} aria-live="polite">
                {msgs.map((m) => (
                  <div key={m.id} className={`flex ${m.de === "moi" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${m.de === "moi" ? "bg-brand text-white" : "bg-white text-slate-900 ring-1 ring-slate-200"}`}>
                      <p className="whitespace-pre-wrap break-words">{m.corps}</p>
                      <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">{heureLocale(m.quand)}{m.de === "moi" ? <Check className="h-3 w-3" /> : <CheckCheck className="h-3 w-3" />}</p>
                    </div>
                  </div>
                ))}
                <div ref={bas} />
              </div>
              <form onSubmit={envoyer} className="flex items-end gap-2 border-t p-2">
                <ZoneTexte rows={2} value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={1000} placeholder="Votre message…" aria-label="Votre message" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); envoyer(e); } }} />
                <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700" aria-label="Envoyer" title="Envoyer"><Send className="h-4 w-4" /></button>
              </form>
            </>
          )}
        </div>
      )}
    </>
  );
}
