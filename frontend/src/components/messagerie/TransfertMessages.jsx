// Transfert de messages sélectionnés vers d'autres conversations (20 destinations au plus).
import React, { useEffect, useState } from "react";
import { Forward, Search } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";
import { Entree } from "../Champs";
import Chargement from "../Chargement";

export default function TransfertMessages({ messageIds, convSourceId, onFermer, onFait }) {
  const [contacts, setContacts] = useState(null);
  const [q, setQ] = useState("");
  const [choix, setChoix] = useState([]);

  // Seules les conversations existantes et non bloquées peuvent recevoir un transfert
  useEffect(() => { get("/messagerie/contacts", { q }).then((l) => setContacts(l.filter((c) => c.id && !c.bloque && c.id !== convSourceId))).catch(() => setContacts([])); }, [q, convSourceId]);
  const basculer = (id) => setChoix((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < 20 ? [...c, id] : c));
  const envoyer = async () => {
    await avecAvis("Transfert en cours…", () => post("/messagerie/transferer", { message_ids: messageIds, vers: choix }), (r) => `${r.envoyes} message(s) transféré(s).`);
    onFait();
  };
  return (
    <Modal titre="Transférer des messages" sousTitre={`${messageIds.length} message(s) · ${choix.length} destination(s) (20 au plus)`} icone={Forward} couleur="cyan" taille="md" onFermer={onFermer}
      pied={<BoutonPrincipal icone={Forward} onClick={envoyer} disabled={!choix.length}>Transférer</BoutonPrincipal>}>
      <Entree icone={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un contact…" />
      <div className="mt-3 max-h-72 space-y-1 overflow-y-auto defile-fin">
        {contacts === null ? <Chargement /> : contacts.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Aucune conversation disponible.</p> : contacts.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-sky-50">
            <input type="checkbox" checked={choix.includes(c.id)} onChange={() => basculer(c.id)} />
            <span className="text-sm">{c.nom}</span>{c.code && <code className="text-[11px] text-slate-500">{c.code}</code>}
          </label>
        ))}
      </div>
    </Modal>
  );
}
