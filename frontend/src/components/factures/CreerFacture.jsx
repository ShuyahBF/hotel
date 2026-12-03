// Création / modification d'un proforma ou d'une facture (Modal xl).
//  - « Depuis un séjour » : le serveur génère les lignes (hébergement et prestations terminées ; les taxes sont comprises dans les prix) ;
//  - « Saisie libre » : client + lignes (libellé, quantité, prix unitaire TTC) + remise.
// Modification : lignes, remise et notes (proforma, ou facture sans paiement).
import React, { useEffect, useState } from "react";
import { FileText, Plus, Receipt, Save, Trash2 } from "lucide-react";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste, Section, ZoneTexte } from "../Champs";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import ChampClient from "../reservations/ChampClient";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { ajouterJours, aujourdhui, dateFr, fcfa } from "../../lib/format";

export default function CreerFacture({ facture, onFermer, onFait }) {
  const edition = !!facture;
  const [mode, setMode] = useState("sejour");
  const [type, setType] = useState(facture?.type || "proforma");
  const [reservations, setReservations] = useState([]);
  const [resaId, setResaId] = useState("");
  const [filtre, setFiltre] = useState(""); // recherche dans la liste des séjours
  const [services, setServices] = useState(true);
  const [client, setClient] = useState(null);
  const [lignes, setLignes] = useState(facture?.lignes?.length ? facture.lignes.map((l) => ({ ...l })) : [{ libelle: "", quantite: 1, pu: 0 }]);
  const [remise, setRemise] = useState(facture?.remise || 0);
  const [notes, setNotes] = useState(facture?.notes || "");
  const [modifie, setModifie] = useState(false);
  const [erreur, setErreur] = useState("");
  const m = (fn) => (...a) => { setModifie(true); fn(...a); };

  // Liste des séjours facturables (création uniquement)
  useEffect(() => { if (!edition) get("/reservations", { statut: "confirmee,arrivee,depart,en_attente", du: ajouterJours(aujourdhui(), -120), limite: 800 }).then(setReservations).catch((e) => setErreur(e.message)); }, [edition]);

  // Séjours correspondant au filtre saisi (le séjour déjà choisi reste toujours listé)
  const visible = (r) => String(r.id) === resaId || `${r.code} ${r.client} ${r.chambre}`.toLowerCase().includes(filtre.toLowerCase());
  const majLigne = (i, k, v) => setLignes((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const total = Math.max(0, lignes.reduce((s, l) => s + (Number(l.quantite) || 0) * (Number(l.pu) || 0), 0) - (Number(remise) || 0));

  const enregistrer = async () => {
    setErreur("");
    const propres = lignes.filter((l) => l.libelle.trim()).map((l) => ({ libelle: l.libelle, quantite: Number(l.quantite) || 1, pu: Number(l.pu) || 0, service_id: l.service_id }));
    try {
      let f;
      if (edition) {
        if (!propres.length) return setErreur("Ajoutez au moins une ligne.");
        f = await avecAvis("Modification en cours…", () => put(`/factures/${facture.id}`, { lignes: propres, remise: Number(remise) || 0, notes }), "Document modifié.");
      } else if (mode === "sejour") {
        if (!resaId) return setErreur("Choisissez un séjour.");
        f = await avecAvis("Création en cours…", () => post("/factures", { reservation_id: Number(resaId), type, inclure_services: services, remise: Number(remise) || 0, notes }), (x) => `${x.numero} créé(e).`);
      } else {
        if (!client) return setErreur("Choisissez un client.");
        if (!propres.length) return setErreur("Ajoutez au moins une ligne.");
        f = await avecAvis("Création en cours…", () => post("/factures", { client_id: client.id, type, lignes: propres, remise: Number(remise) || 0, notes }), (x) => `${x.numero} créé(e).`);
      }
      onFait?.(f);
    } catch (e) { setErreur(e.message); }
  };

  const editeur = (
    <>
      <div className="space-y-2">
        {lignes.map((l, i) => (
          <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200">
            <div className="col-span-12 sm:col-span-6"><Champ label={i === 0 ? "Désignation" : undefined}><Entree value={l.libelle} onChange={m((e) => majLigne(i, "libelle", e.target.value))} placeholder="Ex. Location salle de réunion" /></Champ></div>
            <div className="col-span-4 sm:col-span-2"><Champ label={i === 0 ? "Qté" : undefined}><Entree type="number" min="1" value={l.quantite} onChange={m((e) => majLigne(i, "quantite", e.target.value))} /></Champ></div>
            <div className="col-span-6 sm:col-span-3"><Champ label={i === 0 ? "Prix unit. TTC" : undefined}><Entree type="number" min="0" value={l.pu} onChange={m((e) => majLigne(i, "pu", e.target.value))} /></Champ></div>
            <div className="col-span-2 sm:col-span-1"><BoutonIcone icone={Trash2} couleur="rouge" titre="Supprimer la ligne" onClick={m(() => setLignes((ls) => ls.filter((_, j) => j !== i)))} /></div>
          </div>
        ))}
      </div>
      <button type="button" onClick={m(() => setLignes((ls) => [...ls, { libelle: "", quantite: 1, pu: 0 }]))} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><Plus className="h-4 w-4" />Ajouter une ligne</button>
    </>
  );

  return (
    <Modal titre={edition ? `Modifier ${facture.numero}` : "Nouveau proforma ou facture"} icone={Receipt} couleur="violet" taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer}>Enregistrer</BoutonPrincipal></>}>
      {erreur && <p className="mb-3 rounded-lg bg-rose-50 p-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p>}
      {!edition && (
        <Section titre="Type de document" icone={FileText} couleur="violet">
          <Grille>
            <Champ label="Document" requis><Liste value={type} onChange={m((e) => setType(e.target.value))} options={[{ valeur: "proforma", libelle: "Proforma (devis, ne vaut pas facture)" }, { valeur: "facture", libelle: "Facture (encaissable)" }]} /></Champ>
            <Champ label="Origine" requis><Liste value={mode} onChange={m((e) => setMode(e.target.value))} options={[{ valeur: "sejour", libelle: "Depuis un séjour (lignes automatiques)" }, { valeur: "libre", libelle: "Saisie libre (client + lignes)" }]} /></Champ>
          </Grille>
        </Section>
      )}
      {!edition && mode === "sejour" && (
        <Section titre="Séjour à facturer" icone={Receipt} couleur="brand">
          <Entree value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Filtrer les séjours (code, client, chambre…)" aria-label="Filtrer les séjours" className="mb-2" />
          <Champ label={`Séjour (${reservations.filter(visible).length})`} requis><Liste value={resaId} onChange={m((e) => setResaId(e.target.value))} vide="— Choisir un séjour —" options={reservations.filter(visible).map((r) => ({ valeur: String(r.id), libelle: `${r.code} · ${r.client} · ${r.chambre_numero} · ${dateFr(r.date_arrivee)} → ${dateFr(r.date_depart)} · ${fcfa(r.total_du)}` }))} /></Champ>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={services} onChange={m((e) => setServices(e.target.checked))} />Inclure les prestations terminées (mini-bar, repassage…)</label>
        </Section>
      )}
      {!edition && mode === "libre" && <Section titre="Client" icone={Receipt} couleur="brand"><ChampClient valeur={client} onChange={m(setClient)} peutCreer={false} /></Section>}
      {(edition || mode === "libre") && <Section titre="Lignes (prix TTC)" icone={Receipt} couleur="vert">{editeur}</Section>}
      <Section titre="Remise et notes" icone={FileText} couleur="orange">
        <Grille>
          <Champ label="Remise (FCFA)"><Entree type="number" min="0" value={remise} onChange={m((e) => setRemise(e.target.value))} /></Champ>
          {(edition || mode === "libre") && <p className="self-end rounded-lg bg-white p-2 text-sm ring-1 ring-slate-200">Net à payer (taxes comprises) : <b>{fcfa(total)}</b></p>}
        </Grille>
        <Champ label="Notes (imprimées sur le document)" className="mt-3"><ZoneTexte value={notes} onChange={m((e) => setNotes(e.target.value))} /></Champ>
      </Section>
    </Modal>
  );
}
