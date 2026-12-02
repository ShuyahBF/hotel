// Fiche détaillée d'une prestation de service de chambre (fenêtre modale).
// Contenu selon le type : inventaire mini-bar (avant / après), lignes libellé × quantité × prix, ou liste de contrôle (ménage, maintenance).
import React, { useState } from "react";
import { Ban, CheckCircle2, Play, Plus, Receipt, Save, Sparkles, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { fcfa, dateFr } from "../../lib/format";
import { STATUT_SERVICE, TYPES_SERVICE } from "../../lib/constantes";
import Modal from "../Modal";
import Etat from "../Etat";
import DataTable from "../DataTable";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { Champ, Entree, ZoneTexte, Section } from "../Champs";

// Points de contrôle proposés pour un ménage ou une maintenance
export const CONTROLES = {
  menage: ["Literie changée", "Salle de bain nettoyée", "Sols lavés", "Poussières faites", "Mini-bar vérifié", "Poubelles vidées", "Serviettes remplacées"],
  maintenance: ["Climatisation / ventilation testée", "Plomberie vérifiée", "Électricité vérifiée", "Serrure et fenêtres testées", "Équipements testés (TV, wifi)"],
};
export const listeControle = (type) => (CONTROLES[type] || []).map((l) => ({ libelle: l, quantite: 0, pu: 0 }));

const num = (v) => Math.max(0, parseInt(v, 10) || 0);

export default function FicheService({ service: serviceInitial, ecriture, onFermer, onMaj }) {
  const [service, setService] = useState(serviceInitial); // fiche courante (mise à jour après démarrage)
  const [lignes, setLignes] = useState(service.lignes || []);
  const [notes, setNotes] = useState(service.notes || "");
  const [modifie, setModifie] = useState(false);
  const verrou = ["termine", "annule"].includes(service.statut);
  const editable = ecriture && !verrou;
  const t = service.type;
  const changer = (fn) => { setLignes(fn); setModifie(true); };
  const majLigne = (i, champ, val) => changer((ls) => ls.map((l, k) => (k === i ? { ...l, [champ]: val } : l)));

  // Montant à facturer (même calcul que le serveur)
  const montant = t === "minibar"
    ? lignes.reduce((s, l) => s + Math.max(0, l.qte_avant - l.qte_apres) * l.prix, 0)
    : ["menage", "maintenance"].includes(t) ? 0 : lignes.reduce((s, l) => s + (l.quantite || 0) * (l.pu || 0), 0);

  // Enregistre la fiche (lignes + notes) ; retourne la fiche à jour
  const enregistrer = () => put(`/services/${service.id}`, { chambre_id: service.chambre_id, type: t, lignes, notes, assigne_id: undefined, reservation_id: service.reservation_id });
  const action = async (enCours, fn, ok, fermer = true) => {
    try {
      const r = await avecAvis(enCours, async () => { if (editable && modifie) await enregistrer(); return fn(); }, ok);
      setModifie(false); onMaj();
      // Démarrer garde la fiche ouverte (on peut saisir les quantités) ; terminer, annuler et facturer la ferment
      if (r?.statut === "en_cours") setService(r); else if (fermer) onFermer();
    } catch { /* déjà signalé */ }
  };

  // Colonnes selon le type de fiche
  const colsMinibar = [
    { cle: "article", titre: "Article", type: "texte" },
    { cle: "qte_avant", titre: "Avant", type: "nombre" },
    { cle: "qte_apres", titre: "Après", type: "nombre", valeur: (l) => l.qte_apres, rendu: (l) => (editable
      ? <input type="number" min="0" max={l.qte_avant} value={l.qte_apres} aria-label={`Quantité restante : ${l.article}`}
          onChange={(e) => majLigne(lignes.indexOf(l), "qte_apres", Math.min(l.qte_avant, num(e.target.value)))} className="w-16 rounded-md border px-2 py-1 text-right" />
      : l.qte_apres) },
    { cle: "conso", titre: "Consommé", type: "nombre", valeur: (l) => Math.max(0, l.qte_avant - l.qte_apres), total: true },
    { cle: "prix", titre: "Prix", type: "montant", rendu: (l) => fcfa(l.prix) },
    { cle: "mt", titre: "Montant", type: "montant", valeur: (l) => Math.max(0, l.qte_avant - l.qte_apres) * l.prix, rendu: (l) => fcfa(Math.max(0, l.qte_avant - l.qte_apres) * l.prix) },
  ];
  const colsLignes = [
    { cle: "libelle", titre: "Libellé", type: "texte", rendu: (l) => (editable ? <input value={l.libelle} onChange={(e) => majLigne(lignes.indexOf(l), "libelle", e.target.value)} className="w-44 rounded-md border px-2 py-1" aria-label="Libellé" /> : l.libelle) },
    { cle: "quantite", titre: "Qté", type: "nombre", rendu: (l) => (editable ? <input type="number" min="1" value={l.quantite} onChange={(e) => majLigne(lignes.indexOf(l), "quantite", num(e.target.value))} className="w-16 rounded-md border px-2 py-1 text-right" aria-label="Quantité" /> : l.quantite) },
    { cle: "pu", titre: "Prix unitaire", type: "montant", rendu: (l) => (editable ? <input type="number" min="0" step="100" value={l.pu} onChange={(e) => majLigne(lignes.indexOf(l), "pu", num(e.target.value))} className="w-24 rounded-md border px-2 py-1 text-right" aria-label="Prix unitaire" /> : fcfa(l.pu)) },
    { cle: "mt", titre: "Montant", type: "montant", total: true, valeur: (l) => (l.quantite || 0) * (l.pu || 0), rendu: (l) => fcfa((l.quantite || 0) * (l.pu || 0)) },
    ...(editable ? [{ cle: "x", titre: "Retirer", actions: true, rendu: (l) => <BoutonIcone icone={Trash2} titre="Retirer la ligne" couleur="rouge" onClick={() => changer((ls) => ls.filter((x) => x !== l))} /> }] : []),
  ];

  return (
    <Modal titre={`${TYPES_SERVICE[t] || t} — chambre ${service.chambre}`} sousTitre={`Prévue le ${dateFr(service.date_prevue)}`} icone={Sparkles} couleur="cyan" taille="xl" onFermer={onFermer}
      modifie={editable ? modifie : undefined}
      pied={<>
        {editable && <BoutonIcone icone={Save} titre="Enregistrer la fiche" couleur="bleu" disabled={!modifie} onClick={() => action("Enregistrement en cours…", enregistrer, "Fiche enregistrée.")} />}
        {ecriture && service.statut === "a_faire" && <BoutonIcone icone={Play} titre="Démarrer la prestation" couleur="vert" onClick={() => action("Démarrage en cours…", () => post(`/services/${service.id}/demarrer`), "Prestation démarrée.", false)} />}
        {ecriture && !verrou && <BoutonIcone icone={CheckCircle2} titre="Terminer la prestation" couleur="vert" onClick={() => action("Clôture en cours…", () => post(`/services/${service.id}/terminer`), "Prestation terminée.")} />}
        {ecriture && !verrou && <BoutonIcone icone={Ban} titre="Annuler la prestation" couleur="rouge" onClick={() => action("Annulation en cours…", () => post(`/services/${service.id}/annuler`), "Prestation annulée.")} />}
        {ecriture && service.statut === "termine" && service.montant > 0 && service.reservation_id && !service.facture_id &&
          <BoutonIcone icone={Receipt} titre="Facturer sur le séjour" couleur="orange" onClick={() => action("Facturation en cours…", () => post(`/services/${service.id}/facturer`), (f) => `Ajoutée à la facture ${f.numero}.`)} />}
      </>}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Etat table={STATUT_SERVICE} valeur={service.statut} />
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium"><UserRound className="h-3 w-3" />{service.agent || "Non affecté"}</span>
        {service.facture_id && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Facturée</span>}
        <span className="ml-auto font-display font-bold text-nuit">{fcfa(montant)}</span>
      </div>
      {t === "minibar" && <Section titre="Inventaire du mini-bar" couleur="violet"><DataTable colonnes={colsMinibar} lignes={lignes.map((l, i) => ({ ...l, id: i }))} sansDefilement compact libelleTotal="Total" /></Section>}
      {["repassage", "blanchisserie", "room_service", "petit_dejeuner", "autre"].includes(t) && (
        <Section titre="Détail de la prestation" couleur="orange">
          {lignes.length > 0 && <DataTable colonnes={colsLignes} lignes={lignes.map((l, i) => ({ ...l, id: i }))} sansDefilement compact />}
          {editable && <div className="mt-2"><BoutonPrincipal icone={Plus} couleur="clair" onClick={() => changer((ls) => [...ls, { libelle: "", quantite: 1, pu: 0 }])}>Ajouter une ligne</BoutonPrincipal></div>}
        </Section>
      )}
      {["menage", "maintenance"].includes(t) && (
        <Section titre="Liste de contrôle" couleur="vert">
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {lignes.map((l, i) => (
              <li key={i}><label className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-white px-2 text-sm ring-1 ring-slate-200">
                <input type="checkbox" disabled={!editable} checked={l.quantite > 0} onChange={(e) => majLigne(i, "quantite", e.target.checked ? 1 : 0)} className="h-5 w-5" />{l.libelle}</label></li>
            ))}
          </ul>
          {lignes.length === 0 && editable && <BoutonPrincipal couleur="clair" onClick={() => changer(() => listeControle(t))}>Charger la liste de contrôle</BoutonPrincipal>}
        </Section>
      )}
      <Champ label="Notes"><ZoneTexte value={notes} disabled={!editable} onChange={(e) => { setNotes(e.target.value); setModifie(true); }} placeholder="Remarques, anomalies constatées…" /></Champ>
    </Modal>
  );
}
