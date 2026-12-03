// Fiche d'une entreprise (Modal large) : Synthèse (encours, plafond, vieillissement), Factures, Séjours, Relevé de compte imprimable, encaissement avec lettrage.
import React, { useCallback, useEffect, useState } from "react";
import { Banknote, Building2, ClipboardList, FileText, Pencil, Printer, Receipt, ScrollText } from "lucide-react";
import { toast } from "sonner";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import DataTable from "../DataTable";
import Etat from "../Etat";
import Chargement from "../Chargement";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { aujourdhui, dateFr, fcfa, nombre } from "../../lib/format";
import { MODES_PAIEMENT, STATUT_FACTURE, STATUT_RESA, TYPES_SEJOUR } from "../../lib/constantes";

const ROLES_ENCAISSEMENT = ["super_admin", "admin", "gerant", "caissier", "comptable"];

// Relevé de compte : période, tableau débit / crédit / solde cumulé, impression (la classe imprimable est gérée par l'application)
function Releve({ entreprise }) {
  const [du, setDu] = useState(`${new Date().getFullYear()}-01-01`);
  const [au, setAu] = useState(aujourdhui());
  const [r, setR] = useState(null);
  const charger = useCallback(() => avecAvis("Calcul du relevé en cours…", () => get(`/entreprises/${entreprise.id}/releve`, { du, au }).then(setR), "Relevé à jour."), [entreprise.id, du, au]);
  useEffect(() => { charger().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const colonnes = [
    { cle: "date", titre: "Date", type: "date", rendu: (l) => dateFr(l.date) },
    { cle: "reference", titre: "Référence", type: "texte" },
    { cle: "libelle", titre: "Libellé", type: "texte" },
    { cle: "debit", titre: "Débit", type: "montant", total: true, rendu: (l) => (l.debit ? fcfa(l.debit) : "") },
    { cle: "credit", titre: "Crédit", type: "montant", total: true, rendu: (l) => (l.credit ? fcfa(l.credit) : "") },
    { cle: "solde", titre: "Solde", type: "montant", rendu: (l) => fcfa(l.solde) },
  ];
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-end gap-2">
        <Champ label="Du"><Entree type="date" value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
        <Champ label="Au"><Entree type="date" value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
        <BoutonPrincipal icone={ScrollText} onClick={() => charger().catch(() => {})}>Actualiser le relevé</BoutonPrincipal>
        <BoutonPrincipal icone={Printer} couleur="clair" onClick={() => window.print()} disabled={!r}>Imprimer</BoutonPrincipal>
      </div>
      {!r ? <Chargement /> : (
        <div className="releve-imprimable">
          <p className="mb-1 font-display text-base font-bold text-nuit">Relevé de compte — {r.entreprise.nom} ({r.entreprise.code})</p>
          <p className="mb-2 text-sm text-slate-600">Du {dateFr(r.du)} au {dateFr(r.au)} · Solde initial : <b>{fcfa(r.solde_initial)}</b></p>
          <DataTable colonnes={colonnes} lignes={r.lignes} vide="Aucun mouvement sur cette période." />
          <p className="mt-2 text-right text-sm">Solde final : <b className="text-base text-nuit">{fcfa(r.solde_final)}</b></p>
        </div>
      )}
    </div>
  );
}

// Encaissement d'un règlement : le serveur le répartit sur les factures les plus anciennes (lettrage)
function Encaisser({ entreprise, encours, onFait }) {
  const [montant, setMontant] = useState("");
  const [mode, setMode] = useState("virement");
  const [reference, setReference] = useState("");
  const [rep, setRep] = useState(null);
  const valider = async () => {
    const m = Number(montant);
    if (!(m > 0)) return toast.error("Indiquez un montant.");
    if (m > encours) return toast.error(`Le règlement dépasse l'encours (${fcfa(encours)}).`);
    try {
      const r = await avecAvis("Encaissement en cours…", () => post(`/entreprises/${entreprise.id}/encaisser`, { montant: m, mode, reference }), (x) => `Règlement encaissé : ${x.repartition.length} facture(s) lettrée(s), encours restant ${fcfa(x.encours_restant)}.`);
      setRep(r); setMontant(""); setReference(""); onFait();
    } catch { /* message déjà affiché */ }
  };
  return (
    <div className="rounded-xl border-l-4 border-emerald-500 bg-emerald-50/60 p-3">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-nuit"><Banknote className="h-4 w-4 text-emerald-600" />Encaisser un règlement</h4>
      <Grille colonnes={3}>
        <Champ label="Montant (FCFA)" requis aide={`Encours : ${fcfa(encours)}`}><Entree type="number" min="1" max={encours} icone={Banknote} value={montant} onChange={(e) => setMontant(e.target.value)} /></Champ>
        <Champ label="Mode de paiement" requis><Liste value={mode} onChange={(e) => setMode(e.target.value)} options={Object.entries(MODES_PAIEMENT).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
        <Champ label="Référence"><Entree icone={FileText} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="N° de virement ou de chèque" /></Champ>
      </Grille>
      <div className="mt-2"><BoutonPrincipal icone={Banknote} couleur="vert" onClick={valider} disabled={encours <= 0}>Encaisser</BoutonPrincipal></div>
      {rep && (
        <ul className="mt-2 text-sm text-slate-700">
          {rep.repartition.map((x) => <li key={x.numero}>{x.numero} : <b>{fcfa(x.montant)}</b> réglés — solde restant {fcfa(x.solde_apres)}</li>)}
        </ul>
      )}
    </div>
  );
}

export default function FicheEntreprise({ id, role, peutEcrire, onFermer, onModifier, onChange }) {
  const [e, setE] = useState(null);
  const [onglet, setOnglet] = useState("synthese");
  const charger = useCallback(() => get(`/entreprises/${id}`).then(setE).catch((x) => toast.error(x.message)), [id]);
  useEffect(() => { charger(); }, [charger]);

  const apresEncaissement = () => { charger(); onChange?.(); };
  const colFactures = [
    { cle: "numero", titre: "Numéro", type: "texte", classe: "font-mono text-sky-700" },
    { cle: "date_emission", titre: "Date", type: "date", rendu: (f) => dateFr(f.date_emission) },
    { cle: "client", titre: "Client hébergé", type: "texte" },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (f) => STATUT_FACTURE[f.statut]?.libelle, rendu: (f) => <Etat table={STATUT_FACTURE} valeur={f.statut} /> },
    { cle: "total_ttc", titre: "Net à payer", type: "montant", total: true, rendu: (f) => fcfa(f.total_ttc) },
    { cle: "paye", titre: "Payé", type: "montant", total: true, rendu: (f) => fcfa(f.paye) },
    { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (f) => <span className={f.solde > 0 ? "font-semibold text-rose-700" : "text-slate-500"}>{fcfa(f.solde)}</span> },
  ];
  const colSejours = [
    { cle: "code", titre: "Réservation", type: "texte" },
    { cle: "client", titre: "Client", type: "texte" },
    { cle: "chambre", titre: "Chambre", type: "texte" },
    { cle: "date_arrivee", titre: "Arrivée", type: "date", rendu: (r) => dateFr(r.date_arrivee) },
    { cle: "date_depart", titre: "Départ", type: "date", rendu: (r) => dateFr(r.date_depart) },
    { cle: "type_sejour", titre: "Séjour", type: "texte", valeur: (r) => TYPES_SEJOUR[r.type_sejour] },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (r) => STATUT_RESA[r.statut]?.libelle, rendu: (r) => <Etat table={STATUT_RESA} valeur={r.statut} /> },
    { cle: "montant_total", titre: "Montant", type: "montant", total: true, rendu: (r) => fcfa(r.montant_total) },
  ];
  const ONGLETS = [["synthese", "Synthèse", Building2], ["factures", "Factures", Receipt], ["sejours", "Séjours", ClipboardList], ["releve", "Relevé de compte", ScrollText]];
  const pct = e?.plafond_utilise_pct;

  return (
    <Modal titre={e?.nom || "Entreprise"} sousTitre={e ? `Code ${e.code}` : ""} icone={Building2} taille="apercu" onFermer={onFermer}
      pied={peutEcrire && e && <BoutonPrincipal icone={Pencil} couleur="clair" onClick={() => onModifier(e)}>Modifier la fiche</BoutonPrincipal>}>
      <div className="mb-3 flex flex-wrap border-b" role="tablist">
        {ONGLETS.map(([k, l, I]) => (
          <button key={k} role="tab" aria-selected={onglet === k} onClick={() => setOnglet(k)} className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2 text-sm font-medium ${onglet === k ? "border-brand text-brand" : "border-transparent text-slate-500"}`}><I className="h-4 w-4" />{l}</button>
        ))}
      </div>
      {!e ? <Chargement /> : onglet === "synthese" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Encours (à recevoir)</p><p className="text-xl font-bold tabular-nums text-nuit">{fcfa(e.encours)}</p><p className="text-xs text-slate-500">{e.nb_impayees} facture(s) ouverte(s)</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Plafond de crédit</p><p className="text-xl font-bold tabular-nums text-nuit">{e.plafond ? fcfa(e.plafond) : "Illimité"}</p><p className="text-xs text-slate-500">Délai : {e.delai_jours} jours</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">En retard de paiement</p><p className={`text-xl font-bold tabular-nums ${e.vieillissement.en_retard > 0 ? "text-rose-700" : "text-nuit"}`}>{fcfa(e.vieillissement.en_retard)}</p></div>
          </div>
          {pct !== null && pct !== undefined && (
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-700">Plafond utilisé : {nombre(pct)} %</p>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-full ${pct >= 100 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-brand"}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </div>
          )}
          <div>
            <h4 className="mb-1 text-sm font-semibold text-nuit">Vieillissement des créances</h4>
            <DataTable sansDefilement compact colonnes={[{ cle: "libelle", titre: "Ancienneté", type: "texte" }, { cle: "montant", titre: "Montant dû", type: "montant", total: true, rendu: (t) => fcfa(t.montant) }]} lignes={e.vieillissement.tranches} />
          </div>
          <div className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
            {e.ifu && <p>IFU : {e.ifu}</p>}{e.rccm && <p>RCCM : {e.rccm}</p>}{e.adresse && <p>{e.adresse}</p>}{e.telephone && <p>{e.telephone}</p>}{e.email && <p>{e.email}</p>}
            {e.contact_nom && <p>Contact : {e.contact_nom} {e.contact_telephone}</p>}
          </div>
          {ROLES_ENCAISSEMENT.includes(role) && <Encaisser entreprise={e} encours={e.encours} onFait={apresEncaissement} />}
        </div>
      ) : onglet === "factures" ? <DataTable colonnes={colFactures} lignes={e.factures} vide="Aucune facture pour cette entreprise." />
        : onglet === "sejours" ? <DataTable colonnes={colSejours} lignes={e.sejours} vide="Aucun séjour facturé à cette entreprise." />
          : <Releve entreprise={e} />}
    </Modal>
  );
}
