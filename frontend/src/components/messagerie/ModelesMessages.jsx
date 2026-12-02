// Gestion des modèles de messages (créer, modifier, supprimer) : réservé à la direction (le serveur refuse sinon).
import React, { useState } from "react";
import { LayoutTemplate, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { del, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import Modal from "../Modal";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { Champ, Entree, ZoneTexte } from "../Champs";

export default function ModelesMessages({ modeles, peutGerer, onFermer, onMaj }) {
  const [edition, setEdition] = useState(null); // { id?, nom, corps }
  const enregistrer = async () => {
    await avecAvis("Enregistrement du modèle en cours…", () => (edition.id ? put(`/messagerie/modeles/${edition.id}`, edition) : post("/messagerie/modeles", edition)), "Modèle enregistré.");
    setEdition(null); onMaj();
  };
  const supprimer = async (m) => {
    if (!window.confirm(`Supprimer le modèle « ${m.nom} » ?`)) return;
    await avecAvis("Suppression en cours…", () => del(`/messagerie/modeles/${m.id}`), "Modèle supprimé.");
    onMaj();
  };
  return (
    <Modal titre="Modèles de messages" icone={LayoutTemplate} couleur="orange" taille="xl" onFermer={onFermer}
      modifie={edition ? true : undefined}
      pied={edition ? <><BoutonPrincipal couleur="clair" onClick={() => setEdition(null)}>Annuler</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer} disabled={!edition.nom || !edition.corps}>Enregistrer</BoutonPrincipal></> : null}>
      {edition ? (
        <div className="space-y-3">
          <Champ label="Nom du modèle" requis><Entree value={edition.nom} onChange={(e) => setEdition({ ...edition, nom: e.target.value })} /></Champ>
          <Champ label="Texte" requis aide="Variables : {{nom}} {{code}} {{arrivee}} {{depart}} {{chambre}} {{hotel}}"><ZoneTexte rows={5} value={edition.corps} onChange={(e) => setEdition({ ...edition, corps: e.target.value })} /></Champ>
        </div>
      ) : (
        <div className="space-y-2">
          {peutGerer && <BoutonPrincipal icone={Plus} onClick={() => setEdition({ nom: "", corps: "" })}>Nouveau modèle</BoutonPrincipal>}
          {!peutGerer && <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">Seule la direction peut créer ou modifier les modèles.</p>}
          {modeles.map((m) => (
            <div key={m.id} className="rounded-xl border bg-slate-50/60 p-3">
              <div className="flex items-center gap-2"><strong className="flex-1 text-sm text-nuit">{m.nom}</strong>
                {peutGerer && <><BoutonIcone icone={Pencil} titre="Modifier" couleur="bleu" onClick={() => setEdition({ ...m })} /><BoutonIcone icone={Trash2} titre="Supprimer" couleur="rouge" onClick={() => supprimer(m)} /></>}</div>
              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{m.corps}</p>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
