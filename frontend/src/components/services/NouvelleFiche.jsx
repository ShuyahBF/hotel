// Création d'une fiche de service : chambre, type, jour, agent (ou affectation automatique), notes.
import React, { useEffect, useState } from "react";
import { BedDouble, CalendarDays, ClipboardList, Plus, UserRound } from "lucide-react";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { aujourdhui } from "../../lib/format";
import { TYPES_SERVICE, ROLES } from "../../lib/constantes";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Liste, ZoneTexte, Grille } from "../Champs";
import { listeControle } from "./FicheService";

export default function NouvelleFiche({ agents, onFermer, onCree }) {
  const [chambres, setChambres] = useState([]);
  const [f, setF] = useState({ chambre_id: "", type: "menage", date_prevue: aujourdhui(), assigne_id: "", notes: "" });
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { get("/chambres").then(setChambres).catch(() => {}); }, []);
  const creer = async () => {
    if (!f.chambre_id) return;
    try {
      // Mini-bar : le serveur remplit la dotation ; ménage / maintenance : liste de contrôle de départ
      const corps = { chambre_id: +f.chambre_id, type: f.type, date_prevue: f.date_prevue, notes: f.notes, assigne_id: f.assigne_id ? +f.assigne_id : null, lignes: listeControle(f.type) };
      const s = await avecAvis("Création de la fiche en cours…", () => post("/services", corps), "Fiche de service créée.");
      onCree(s);
    } catch { /* signalé */ }
  };
  return (
    <Modal titre="Nouvelle fiche de service" icone={ClipboardList} couleur="cyan" taille="xl" onFermer={onFermer} modifie={!!f.chambre_id}
      pied={<BoutonPrincipal icone={Plus} disabled={!f.chambre_id} onClick={creer}>Créer la fiche</BoutonPrincipal>}>
      <Grille>
        <Champ label="Chambre" requis><Liste icone={BedDouble} value={f.chambre_id} onChange={(e) => maj("chambre_id", e.target.value)} vide="Choisir une chambre…" options={chambres.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} /></Champ>
        <Champ label="Type de prestation" requis><Liste icone={ClipboardList} value={f.type} onChange={(e) => maj("type", e.target.value)} options={Object.entries(TYPES_SERVICE).map(([v, l]) => ({ valeur: v, libelle: l }))} /></Champ>
        <Champ label="Jour prévu" requis><Entree icone={CalendarDays} type="date" value={f.date_prevue} onChange={(e) => maj("date_prevue", e.target.value)} /></Champ>
        <Champ label="Personnel affecté" aide="Sans choix, le serveur affecte l'agent le moins chargé du jour.">
          <Liste icone={UserRound} value={f.assigne_id} onChange={(e) => maj("assigne_id", e.target.value)} vide="Affectation automatique"
            options={(agents || []).filter((a) => a.actif).map((a) => ({ valeur: a.id, libelle: `${a.nom_affiche} (${ROLES[a.role] || a.role})` }))} /></Champ>
      </Grille>
      <div className="mt-3"><Champ label="Notes"><ZoneTexte value={f.notes} onChange={(e) => maj("notes", e.target.value)} /></Champ></div>
    </Modal>
  );
}
