// Change (mode Business) : opérations d'achat / vente de devises au dernier taux, taux du jour, journal et résumé du jour.
// Trois onglets : « Opération », « Taux du jour », « Journal et résumé ». Les nombres sont alignés à droite (règle 3).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Banknote, Coins, FileText, IdCard, Printer, Save, Scale, TrendingUp } from "lucide-react";
import { get, post } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { avecAvis, erreur } from "../../lib/avis";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import { BoutonActualiser, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Liste, Section } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import { dateHeureFr, fcfa } from "../../lib/format";

// Nombre décimal à la française (taux, montants en devise)
const dec = (n, max = 2) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("fr-FR", { maximumFractionDigits: max }));

const ONGLETS = [
  { cle: "operation", libelle: "Opération", icone: Banknote },
  { cle: "taux", libelle: "Taux du jour", icone: Scale },
  { cle: "journal", libelle: "Journal et résumé", icone: FileText },
];

const PIECES = ["Passeport", "CNIB", "Carte consulaire", "Permis de conduire", "Autre"];

export default function Change() {
  const { peut } = useAuth();
  const ecriture = peut("change", true);
  const [onglet, setOnglet] = useState("operation");
  const [tx, setTx] = useState(null);         // { devises, taux[], seuil_identite }
  const [ops, setOps] = useState([]);         // opérations du jour
  const [resume, setResume] = useState(null); // totaux du jour

  // Relit taux, opérations et résumé ; retourne le nombre d'opérations (pour le toast d'actualisation)
  const charger = useCallback(async () => {
    const [t, o, r] = await Promise.all([get("/change/taux"), get("/change/operations"), get("/change/resume")]);
    setTx(t); setOps(o); setResume(r);
    return o.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  if (!tx || !resume) return <Chargement />;
  // Dernier taux de chaque devise, indexé par devise
  const parDevise = Object.fromEntries(tx.taux.map((t) => [t.devise, t]));

  return (
    <div data-testid="page-change">
      <PageEntete icone={Coins} couleur="vert" titre="Change" description="Achat et vente de devises au taux du jour, journal et position de la journée.">
        <BoutonActualiser libelle="Change" onActualiser={charger} resultat={(n) => `Change actualisé : ${n} opération(s) enregistrée(s).`} />
      </PageEntete>

      {/* Onglets */}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {ONGLETS.map((o) => (
          <button key={o.cle} type="button" role="tab" aria-selected={onglet === o.cle} onClick={() => setOnglet(o.cle)}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ring-1 transition ${onglet === o.cle ? "bg-nuit text-white ring-nuit" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>
            <o.icone className="h-4 w-4" />{o.libelle}
          </button>
        ))}
      </div>

      {onglet === "operation" && <Operation tx={tx} parDevise={parDevise} ecriture={ecriture} onFait={charger} />}
      {onglet === "taux" && <Taux tx={tx} ecriture={ecriture} onFait={charger} />}
      {onglet === "journal" && <Journal ops={ops} resume={resume} />}
    </div>
  );
}

// ------------------------------------------------------------------ Onglet « Opération »
function Operation({ tx, parDevise, ecriture, onFait }) {
  const [sens, setSens] = useState("achat");           // achat : le client apporte la devise ; vente : le client la reçoit
  const [devise, setDevise] = useState(tx.devises[0]);
  const [montant, setMontant] = useState("");
  const [nature, setNature] = useState("");
  const [numero, setNumero] = useState("");
  const [reference, setReference] = useState("");
  const [enCours, setEnCours] = useState(false);

  const t = parDevise[devise];
  const m = Number(String(montant).replace(",", ".")) || 0;
  // Contre-valeur FCFA affichée en direct (même calcul que le serveur : montant × taux, arrondi)
  const taux = t ? (sens === "achat" ? t.achat : t.vente) : 0;
  const fcfaCalcule = Math.round(m * taux);
  const pieceRequise = fcfaCalcule > tx.seuil_identite;
  const incomplet = !t || m <= 0 || (pieceRequise && !(nature && numero.trim()));

  // Enregistre l'opération puis relit le journal et le résumé
  const enregistrer = async () => {
    setEnCours(true);
    try {
      await avecAvis("Enregistrement de l'opération de change en cours…",
        () => post("/change/operations", { sens, devise, montant_devise: m, piece_nature: nature, piece_numero: numero.trim(), reference: reference.trim() }),
        (o) => `Opération enregistrée : ${dec(o.montant_devise)} ${o.devise} = ${fcfa(o.montant_fcfa)}.`);
      setMontant(""); setNature(""); setNumero(""); setReference("");
      await onFait();
    } catch { /* déjà signalé par le toast */ }
    finally { setEnCours(false); }
  };

  return (
    <Section titre="Nouvelle opération de change" icone={Banknote} couleur="vert">
      <div className="mb-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Sens de l'opération">
        {[["achat", "Achat de devise", "Le client apporte la devise, l'hôtel verse des FCFA", ArrowDownToLine],
          ["vente", "Vente de devise", "Le client reçoit la devise contre des FCFA", ArrowUpFromLine]].map(([cle, titre, texte, Ic]) => (
          <button key={cle} type="button" role="radio" aria-checked={sens === cle} onClick={() => setSens(cle)}
            className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${sens === cle ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${sens === cle ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"}`}><Ic className="h-5 w-5" /></span>
            <span><span className="block text-sm font-semibold text-nuit">{titre}</span><span className="block text-xs text-slate-500">{texte}</span></span>
          </button>
        ))}
      </div>

      <Grille colonnes={3}>
        <Champ label="Devise" requis aide={t ? `Taux ${sens === "achat" ? "d'achat" : "de vente"} : ${dec(taux, 4)} FCFA` : "Aucun taux enregistré : voir « Taux du jour »."}>
          <Liste icone={Coins} value={devise} onChange={(e) => setDevise(e.target.value)} options={tx.devises} />
        </Champ>
        <Champ label={`Montant en ${devise}`} requis>
          <Entree icone={Banknote} type="number" inputMode="decimal" min="0" step="0.01" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Ex. 100" className="text-right" />
        </Champ>
        <Champ label="Contre-valeur en FCFA">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-right text-sm font-bold tabular-nums text-emerald-800" aria-live="polite">{m > 0 && t ? fcfa(fcfaCalcule) : "—"}</div>
        </Champ>
      </Grille>

      {/* Pièce d'identité : obligatoire au-delà du seuil réglementaire */}
      {pieceRequise && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-800"><IdCard className="h-4 w-4" />Au-delà de {fcfa(tx.seuil_identite)}, la pièce d'identité du client est obligatoire.</p>
          <Grille colonnes={2}>
            <Champ label="Nature de la pièce" requis><Liste icone={IdCard} value={nature} onChange={(e) => setNature(e.target.value)} vide="Choisir…" options={PIECES} /></Champ>
            <Champ label="Numéro de la pièce" requis><Entree icone={IdCard} value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={40} placeholder="Ex. B1234567" /></Champ>
          </Grille>
        </div>
      )}
      <div className="mt-4 max-w-md">
        <Champ label="Référence (facultatif)" aide="Numéro de reçu, chambre, remarque…"><Entree icone={FileText} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} /></Champ>
      </div>
      <div className="mt-4 flex justify-end">
        <BoutonPrincipal icone={Save} couleur="vert" disabled={!ecriture || incomplet || enCours} onClick={enregistrer} title={ecriture ? "" : "Votre rôle n'a pas le droit d'enregistrer"}>Enregistrer l'opération</BoutonPrincipal>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ Onglet « Taux du jour »
function Taux({ tx, ecriture, onFait }) {
  const [devise, setDevise] = useState(tx.devises[0]);
  const [achat, setAchat] = useState("");
  const [vente, setVente] = useState("");
  const [enCours, setEnCours] = useState(false);

  // Préremplit avec le dernier taux de la devise choisie
  useEffect(() => {
    const t = tx.taux.find((x) => x.devise === devise);
    setAchat(t ? String(t.achat) : ""); setVente(t ? String(t.vente) : "");
  }, [devise, tx.taux]);

  const a = Number(String(achat).replace(",", ".")) || 0;
  const v = Number(String(vente).replace(",", ".")) || 0;
  const invalide = a <= 0 || v <= 0 || v < a;

  const fixer = async () => {
    setEnCours(true);
    try {
      await avecAvis("Enregistrement du taux en cours…", () => post("/change/taux", { devise, achat: a, vente: v }), `Taux ${devise} enregistré : achat ${dec(a, 4)} / vente ${dec(v, 4)}.`);
      await onFait();
    } catch { /* déjà signalé */ }
    finally { setEnCours(false); }
  };

  return (
    <>
      <Section titre="Fixer un taux" icone={Scale} couleur="orange">
        <Grille colonnes={3}>
          <Champ label="Devise" requis><Liste icone={Coins} value={devise} onChange={(e) => setDevise(e.target.value)} options={tx.devises} /></Champ>
          <Champ label="Taux d'achat (FCFA)" requis aide="FCFA versés au client pour 1 unité de devise reçue">
            <Entree icone={ArrowDownToLine} type="number" inputMode="decimal" min="0" step="0.0001" value={achat} onChange={(e) => setAchat(e.target.value)} className="text-right" />
          </Champ>
          <Champ label="Taux de vente (FCFA)" requis erreur={a > 0 && v > 0 && v < a ? "La vente ne peut pas être inférieure à l'achat." : ""} aide="FCFA reçus du client pour 1 unité de devise remise">
            <Entree icone={ArrowUpFromLine} type="number" inputMode="decimal" min="0" step="0.0001" value={vente} onChange={(e) => setVente(e.target.value)} className="text-right" />
          </Champ>
        </Grille>
        <div className="mt-4 flex justify-end">
          <BoutonPrincipal icone={Save} couleur="vert" disabled={!ecriture || invalide || enCours} onClick={fixer} title={ecriture ? "" : "Votre rôle n'a pas le droit de fixer un taux"}>Enregistrer le taux</BoutonPrincipal>
        </div>
      </Section>
      <Section titre="Derniers taux enregistrés" icone={Scale} couleur="bleu">
        <DataTable sansDefilement compact vide="Aucun taux enregistré." lignes={tx.taux} cleLigne="devise" colonnes={[
          { cle: "devise", titre: "Devise", type: "texte" },
          { cle: "achat", titre: "Achat (FCFA)", type: "nombre", rendu: (t) => dec(t.achat, 4) },
          { cle: "vente", titre: "Vente (FCFA)", type: "nombre", rendu: (t) => dec(t.vente, 4) },
          { cle: "ecart", titre: "Écart", type: "nombre", valeur: (t) => t.vente - t.achat, rendu: (t) => dec(t.vente - t.achat, 4) },
          { cle: "cree_le", titre: "Fixé le", type: "date", rendu: (t) => dateHeureFr(t.cree_le) },
        ]} />
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ Onglet « Journal et résumé »
function Journal({ ops: toutes, resume }) {
  // Le journal ne montre que les opérations du jour du résumé ; la position nette n'est pas sommable entre devises (une ligne par devise)
  const ops = useMemo(() => toutes.filter((o) => o.jour === resume.jour), [toutes, resume.jour]);
  const nb = ops.length;
  const volume = useMemo(() => ops.reduce((s, o) => s + (o.montant_fcfa || 0), 0), [ops]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-slate-500">Résumé du {resume.jour.split("-").reverse().join("/")}.</p>
        <BoutonPrincipal icone={Printer} couleur="clair" onClick={() => window.print()}>Imprimer</BoutonPrincipal>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Indicateur icone={FileText} couleur="bleu" libelle="Opérations du jour" valeur={String(nb)} />
        <Indicateur icone={Banknote} couleur="violet" libelle="Volume en FCFA" valeur={fcfa(volume)} />
        <Indicateur icone={TrendingUp} couleur="vert" libelle="Marge estimée" valeur={fcfa(resume.marge)} />
      </div>
      <Section titre="Totaux par devise" icone={Coins} couleur="violet">
        <DataTable sansDefilement compact vide="Aucune opération aujourd'hui." lignes={resume.devises} cleLigne="devise" colonnes={[
          { cle: "devise", titre: "Devise", type: "texte" },
          { cle: "achats", titre: "Achats", type: "nombre", rendu: (r) => dec(r.achats) },
          { cle: "ventes", titre: "Ventes", type: "nombre", rendu: (r) => dec(r.ventes) },
          { cle: "position", titre: "Position nette", type: "nombre", rendu: (r) => <span className={r.position < 0 ? "font-semibold text-rose-700" : "font-semibold text-emerald-700"}>{dec(r.position)}</span> },
          { cle: "fcfa_verses", titre: "FCFA versés", type: "montant", total: true, rendu: (r) => fcfa(r.fcfa_verses) },
          { cle: "fcfa_recus", titre: "FCFA reçus", type: "montant", total: true, rendu: (r) => fcfa(r.fcfa_recus) },
        ]} />
      </Section>
      <Section titre="Journal des opérations" icone={FileText} couleur="bleu">
        <DataTable compact vide="Aucune opération enregistrée." lignes={ops} colonnes={[
          { cle: "cree_le", titre: "Heure", type: "date", rendu: (o) => dateHeureFr(o.cree_le) },
          { cle: "sens", titre: "Sens", type: "texte", valeur: (o) => (o.sens === "achat" ? "Achat" : "Vente") },
          { cle: "devise", titre: "Devise", type: "texte" },
          { cle: "montant_devise", titre: "Montant devise", type: "nombre", rendu: (o) => dec(o.montant_devise) },
          { cle: "taux", titre: "Taux", type: "nombre", rendu: (o) => dec(o.taux, 4) },
          { cle: "montant_fcfa", titre: "Montant FCFA", type: "montant", total: true, rendu: (o) => fcfa(o.montant_fcfa) },
          { cle: "marge", titre: "Marge", type: "montant", total: true, rendu: (o) => fcfa(o.marge) },
          { cle: "reference", titre: "Référence", type: "texte", rendu: (o) => o.reference || "—" },
        ]} />
      </Section>
    </div>
  );
}
