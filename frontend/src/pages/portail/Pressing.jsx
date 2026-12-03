// Blanchisserie et pressing (module « blanchisserie »), prévu pour PLUSIEURS pressings : un sélecteur de pressing en haut (masqué quand
// l'utilisateur n'a accès qu'à un seul pressing), puis les onglets « Tickets » (dépôt et suivi du linge), « Tarifs », « Pressings »
// (direction seulement) et « Résumé du jour ». Une seule fenêtre pour déposer un ticket ; une seule fenêtre pour créer ET modifier un pressing.
// Toute actualisation demandée par l'utilisateur affiche un toast « en cours » puis le résultat (règle 17). Utilisable sur téléphone.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, BarChart3, BedDouble, Building2, CalendarClock, CheckCircle2, HandCoins, Hand, Minus, Pencil, Phone, Plus, Printer, Save, Shirt, Store, Tags, Trash2, User, UserCog, WashingMachine, Wallet, Zap } from "lucide-react";
import { toast } from "sonner";
import { del, get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, dateFr, fcfa, heureLocale } from "../../lib/format";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import Modal from "../../components/Modal";
import Chargement from "../../components/Chargement";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Vide from "../../components/Vide";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../../components/Champs";

// États d'un ticket (texte + pictogramme + couleur, jamais la couleur seule)
const STATUT_TICKET = {
  recu: { libelle: "Reçu", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "Clock" },
  en_traitement: { libelle: "En traitement", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Loader" },
  pret: { libelle: "Prêt", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "Sparkles" },
  remis: { libelle: "Remis", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annule: { libelle: "Annulé", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};
const EN_COURS = ["recu", "en_traitement", "pret"];
const MAJORATION_URGENT = 50; // % ajoutés pour un traitement urgent (même valeur que le serveur)
const DIRECTION = ["super_admin", "admin", "gerant"];

// Échappe le texte inséré dans la page d'impression (le nom d'un client est une saisie libre)
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Nombre de pièces d'un ticket
const pieces = (t) => (t.lignes || []).reduce((s, l) => s + l.quantite, 0);
// Un ticket est « en retard » s'il n'est pas encore prêt et que la date prévue est passée
const enRetard = (t) => ["recu", "en_traitement"].includes(t.statut) && t.prevu_le && t.prevu_le < aujourdhui();

// ------------------------------------------------------------------ impression du ticket de dépôt (format ticket 80 mm)
function imprimerTicket(t, pressing) {
  const w = window.open("", "_blank", "width=380,height=640");
  if (!w) { toast.error("Autorisez les fenêtres pop-up pour imprimer le ticket."); return; }
  const lignes = (t.lignes || []).map((l) => `<tr><td>${l.quantite} × ${esc(l.article)}<br><small>${esc(l.prestation.replace("_", " + "))}</small></td><td class="d">${esc(fcfa(l.pu * l.quantite))}</td></tr>`).join("");
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket ${esc(t.numero)}</title>
<style>@page{size:80mm auto;margin:3mm}body{font:12px/1.35 Arial,sans-serif;width:74mm;margin:0;color:#000}h1{font-size:15px;text-align:center;margin:0}
.num{font-size:26px;font-weight:700;text-align:center;letter-spacing:1px;margin:6px 0;border:2px solid #000;padding:4px}table{width:100%;border-collapse:collapse}
td{padding:2px 0;vertical-align:top}.d{text-align:right;white-space:nowrap}hr{border:0;border-top:1px dashed #000;margin:6px 0}small{color:#333}.c{text-align:center}</style></head><body>
<h1>${esc(pressing?.nom || "Pressing")}</h1><p class="c">${esc(pressing?.adresse || "")} ${esc(pressing?.telephone || "")}</p>
<div class="num">${esc(t.numero)}</div>
<p>Déposé le ${esc(dateFr(t.jour))}<br>Prévu le <b>${esc(dateFr(t.prevu_le))}</b>${t.urgent ? " — <b>URGENT</b>" : ""}<br>
${t.chambre ? `Chambre ${esc(t.chambre)}` : `Client : ${esc(t.client || "")}`}</p><hr>
<table>${lignes}</table><hr>
<table><tr><td>Total</td><td class="d"><b>${esc(fcfa(t.total))}</b></td></tr>
${t.mode_paiement === "chambre" ? `<tr><td colspan="2">Imputé sur la chambre</td></tr>` : `<tr><td>Acompte</td><td class="d">${esc(fcfa(t.acompte))}</td></tr><tr><td>Reste à payer</td><td class="d"><b>${esc(fcfa(t.total - t.acompte))}</b></td></tr>`}</table>
<hr><p class="c">Présentez ce ticket pour retirer votre linge.<br>Merci de votre confiance !</p></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

// ------------------------------------------------------------------ fenêtre « Nouveau ticket »
function FormTicket({ pressing, tarifs, prestations, onFermer, onEnregistre }) {
  const [sejours, setSejours] = useState(null);
  const [origine, setOrigine] = useState("passage");   // « hotel » (séjour en cours) ou « passage » (client de passage)
  const [f, setF] = useState({ reservation_id: "", client_nom: "", client_telephone: "", urgent: false, acompte: 0, prevu_le: "", notes: "" });
  const [lignes, setLignes] = useState([{ article: "", prestation: Object.keys(prestations)[0], quantite: 1, pu: "" }]);
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));

  // Séjours en cours : chambre + code client seulement
  useEffect(() => { get("/reservations", { statut: "arrivee" }).then(setSejours).catch((e) => { toast.error(e.message); setSejours([]); }); }, []);

  // Tarif proposé pour (article, prestation) : celui du pressing l'emporte sur le tarif commun
  const tarifDe = useCallback((article, prestation) => {
    const c = tarifs.filter((t) => t.article.toLowerCase() === article.trim().toLowerCase() && t.prestation === prestation);
    return c.find((t) => t.pressing_id === pressing.id) || c[0] || null;
  }, [tarifs, pressing.id]);
  const articles = useMemo(() => [...new Set(tarifs.map((t) => t.article))], [tarifs]);

  const majLigne = (i, k, v) => setLignes((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, [k]: v };
    // Un changement d'article ou de prestation propose le prix du tarif tant que l'utilisateur ne l'a pas modifié lui-même
    if ((k === "article" || k === "prestation") && !l.prixSaisi) { const t = tarifDe(k === "article" ? v : l.article, k === "prestation" ? v : l.prestation); n.pu = t ? String(t.prix) : ""; }
    if (k === "pu") n.prixSaisi = true;
    return n;
  }));
  const ajouterLigne = () => setLignes((ls) => [...ls, { article: "", prestation: ls[ls.length - 1]?.prestation || Object.keys(prestations)[0], quantite: 1, pu: "" }]);
  const retirerLigne = (i) => setLignes((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls));

  const valides = lignes.filter((l) => l.article.trim() && Number(l.quantite) > 0);
  const sousTotal = valides.reduce((s, l) => s + (Number(l.pu) || 0) * Number(l.quantite), 0);
  const supplement = f.urgent ? Math.round(sousTotal * MAJORATION_URGENT / 100) : 0;
  const total = sousTotal + supplement;
  const hotel = origine === "hotel";
  const prixManquant = valides.some((l) => l.pu === "" || Number(l.pu) < 0);
  const valide = valides.length > 0 && !prixManquant && (hotel ? !!f.reservation_id : f.client_nom.trim().length > 1) && (hotel || Number(f.acompte) <= total);

  const creer = () => avecAvis("Enregistrement du ticket en cours…", () => post("/pressing/tickets", {
    pressing_id: pressing.id, reservation_id: hotel ? Number(f.reservation_id) : null,
    client_nom: hotel ? "" : f.client_nom, client_telephone: hotel ? "" : f.client_telephone,
    lignes: valides.map((l) => ({ article: l.article.trim(), prestation: l.prestation, quantite: Number(l.quantite), pu: Number(l.pu) })),
    urgent: f.urgent, acompte: hotel ? 0 : Number(f.acompte) || 0, prevu_le: f.prevu_le || null, notes: f.notes,
  }), (t) => `Ticket ${t?.numero ?? ""} enregistré (${fcfa(t?.total ?? total)}).`).then(onEnregistre).catch(() => {});

  return (
    <Modal titre="Nouveau ticket" sousTitre={pressing.nom} icone={Shirt} couleur="cyan" taille="xl" onFermer={onFermer} modifie
      pied={<div className="flex w-full items-center justify-between gap-3"><span className="text-sm text-slate-600">Total : <b className="text-lg text-nuit">{fcfa(total)}</b>
        {supplement > 0 && <span className="ml-2 text-xs text-amber-700">dont urgence {fcfa(supplement)}</span>}</span>
        <BoutonPrincipal icone={Save} onClick={creer} disabled={!valide}>Enregistrer le ticket</BoutonPrincipal></div>}>
      <Section titre="Client" icone={User} couleur="brand">
        <Grille>
          <Champ label="Origine du linge" requis><Liste value={origine} onChange={(e) => setOrigine(e.target.value)}
            options={[{ valeur: "passage", libelle: "Client de passage (paie au comptoir)" }, { valeur: "hotel", libelle: "Client de l'hôtel (sur la chambre)" }]} /></Champ>
          {hotel ? (
            <Champ label="Séjour en cours" requis aide="Le linge remis sera ajouté à la facture du séjour.">
              <Liste icone={BedDouble} vide={sejours ? "Choisir un séjour" : "Chargement…"} value={f.reservation_id} onChange={(e) => maj("reservation_id", e.target.value)}
                options={(sejours || []).map((s) => ({ valeur: s.id, libelle: `Chambre ${s.chambre_numero} · ${s.client_code}` }))} />
            </Champ>
          ) : (
            <>
              <Champ label="Nom du client" requis><Entree icone={User} value={f.client_nom} onChange={(e) => maj("client_nom", e.target.value)} maxLength={80} placeholder="BADINI Awa" /></Champ>
              <Champ label="Téléphone" aide="Le client est prévenu par WhatsApp quand son linge est prêt."><Entree icone={Phone} value={f.client_telephone} onChange={(e) => maj("client_telephone", e.target.value)} maxLength={30} placeholder="+226 70 12 34 56" inputMode="tel" /></Champ>
            </>
          )}
        </Grille>
      </Section>
      <Section titre="Linge déposé" icone={WashingMachine} couleur="cyan">
        <datalist id="articles-pressing">{articles.map((a) => <option key={a} value={a} />)}</datalist>
        <ul className="space-y-2">
          {lignes.map((l, i) => (
            <li key={i} className="grid grid-cols-2 gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200 sm:grid-cols-[1fr_9rem_4.5rem_6.5rem_auto]">
              <div className="col-span-2 sm:col-span-1"><Entree aria-label="Article" list="articles-pressing" placeholder="Article (chemise, drap…)" maxLength={80} value={l.article} onChange={(e) => majLigne(i, "article", e.target.value)} /></div>
              <Liste aria-label="Prestation" value={l.prestation} onChange={(e) => majLigne(i, "prestation", e.target.value)} options={Object.entries(prestations).map(([valeur, libelle]) => ({ valeur, libelle }))} />
              <Entree aria-label="Quantité" type="number" min={1} max={500} value={l.quantite} onChange={(e) => majLigne(i, "quantite", e.target.value)} />
              <Entree aria-label="Prix unitaire (FCFA)" type="number" min={0} placeholder="Prix" value={l.pu} onChange={(e) => majLigne(i, "pu", e.target.value)} />
              <BoutonIcone icone={Minus} titre="Retirer cette ligne" couleur="rouge" onClick={() => retirerLigne(i)} disabled={lignes.length === 1} />
            </li>
          ))}
        </ul>
        <div className="mt-2"><BoutonPrincipal icone={Plus} couleur="clair" onClick={ajouterLigne}>Ajouter une ligne</BoutonPrincipal></div>
        {prixManquant && <p className="mt-2 text-xs text-amber-700">Saisissez le prix des lignes sans tarif enregistré.</p>}
      </Section>
      <Section titre="Délai et règlement" icone={Wallet} couleur="vert">
        <Grille>
          <Champ label="Prévu le" aide="Vide = délai du tarif (24 h si urgent)."><Entree icone={CalendarClock} type="date" min={aujourdhui()} value={f.prevu_le} onChange={(e) => maj("prevu_le", e.target.value)} /></Champ>
          {!hotel && <Champ label="Acompte (FCFA)" erreur={Number(f.acompte) > total ? "L'acompte dépasse le total." : undefined}><Entree icone={HandCoins} type="number" min={0} value={f.acompte} onChange={(e) => maj("acompte", e.target.value)} /></Champ>}
        </Grille>
        <div className="mt-3"><Interrupteur checked={f.urgent} onChange={(v) => maj("urgent", v)} label="Traitement urgent" aide={`Majoration de ${MAJORATION_URGENT} %, prêt sous 24 h.`} /></div>
        <div className="mt-3"><Champ label="Notes"><ZoneTexte rows={2} value={f.notes} onChange={(e) => maj("notes", e.target.value)} maxLength={300} /></Champ></div>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ onglet « Tickets »
function Tickets({ peutEcrire, pressing, pressings, tarifs, prestations }) {
  const [filtre, setFiltre] = useState("en_cours");  // en_cours | remis | toutes
  const [jour, setJour] = useState("");              // vide = tous les jours
  const [lignes, setLignes] = useState(null);
  const [nouveau, setNouveau] = useState(false);

  const charger = useCallback(async () => {
    const l = await get("/pressing/tickets", { pressing_id: pressing?.id || "", statut: filtre === "toutes" ? "" : filtre, jour });
    setLignes(l);
    return l.length;
  }, [pressing, filtre, jour]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [charger]);
  const recharger = () => charger().catch(() => {});

  // Actions d'un ticket : chacune affiche un toast « en cours » puis le résultat
  const agir = (t, action, enCours, ok) => avecAvis(enCours, () => post(`/pressing/tickets/${t.id}/${action}`, action === "regler" ? { mode: "especes" } : undefined), ok).then(recharger).catch(() => {});
  const annuler = (t) => window.confirm(`Annuler le ticket ${t.numero} ?`) && agir(t, "annuler", "Annulation en cours…", "Ticket annulé.");
  const pressingDe = (t) => pressings.find((p) => p.id === t.pressing_id) || pressing;

  const boutons = (t) => {
    if (!peutEcrire) return <BoutonIcone icone={Printer} titre="Imprimer le ticket" onClick={() => imprimerTicket(t, pressingDe(t))} />;
    const soldeDu = t.mode_paiement === "comptoir" && t.solde > 0 && !t.solde_regle;
    return (
      <span className="inline-flex gap-1">
        {t.statut === "recu" && <BoutonIcone icone={WashingMachine} titre="Mettre en traitement" couleur="orange" onClick={() => agir(t, "traiter", "Mise en traitement…", "Ticket en traitement.")} />}
        {["recu", "en_traitement"].includes(t.statut) && <BoutonIcone icone={CheckCircle2} titre="Marquer prêt (prévient le client)" couleur="bleu" onClick={() => agir(t, "pret", "Marquage « prêt » en cours…", "Ticket prêt.")} />}
        {t.statut !== "annule" && soldeDu && <BoutonIcone icone={HandCoins} titre={`Régler le solde (${fcfa(t.solde)})`} couleur="vert" onClick={() => agir(t, "regler", "Encaissement du solde en cours…", "Solde encaissé.")} />}
        {t.statut === "pret" && <BoutonIcone icone={Hand} titre="Remettre le linge au client" couleur="vert" onClick={() => agir(t, "remettre", "Remise du linge en cours…", "Linge remis.")} />}
        {EN_COURS.includes(t.statut) && <BoutonIcone icone={Ban} titre="Annuler le ticket" couleur="rouge" onClick={() => annuler(t)} />}
        <BoutonIcone icone={Printer} titre="Imprimer le ticket de dépôt" onClick={() => imprimerTicket(t, pressingDe(t))} />
      </span>
    );
  };

  const colonnes = useMemo(() => [
    { cle: "numero", titre: "N°", type: "texte", rendu: (t) => <b className="text-brand">{t.numero}</b> },
    { cle: "cree_le", titre: "Dépôt", type: "date", rendu: (t) => `${dateFr(t.jour)} ${heureLocale(t.cree_le)}` },
    { cle: "chambre", titre: "Chambre / Client", type: "texte", valeur: (t) => t.chambre || t.client || "", rendu: (t) => (t.chambre ? <span>Chambre {t.chambre} <span className="text-xs text-slate-500">{t.client}</span></span> : (t.client || "—")) },
    { cle: "pieces", titre: "Pièces", type: "nombre", valeur: pieces, rendu: pieces },
    { cle: "total", titre: "Total", type: "montant", total: true, rendu: (t) => fcfa(t.total) },
    { cle: "acompte", titre: "Acompte", type: "montant", rendu: (t) => fcfa(t.acompte) },
    { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (t) => (t.mode_paiement === "chambre" ? "Sur la chambre" : (t.solde_regle ? fcfa(0) : fcfa(t.solde))) },
    // Retard signalé par un libellé écrit (pas par la couleur seule)
    { cle: "prevu_le", titre: "Prévu le", type: "date", rendu: (t) => <span>{dateFr(t.prevu_le)}{t.urgent && <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700"><Zap className="h-3 w-3" />Urgent</span>}
      {enRetard(t) && <span className="ml-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-300">En retard</span>}</span> },
    { cle: "statut", titre: "État", type: "texte", valeur: (t) => STATUT_TICKET[t.statut]?.libelle || t.statut, rendu: (t) => <Etat table={STATUT_TICKET} valeur={t.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: boutons },
  ], [peutEcrire, pressings, pressing]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-40"><Champ label="Afficher"><Liste value={filtre} onChange={(e) => setFiltre(e.target.value)}
          options={[{ valeur: "en_cours", libelle: "En cours" }, { valeur: "remis", libelle: "Remis" }, { valeur: "toutes", libelle: "Tous" }]} /></Champ></div>
        <div className="w-44"><Champ label="Jour de dépôt"><Entree type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ></div>
        {jour && <BoutonPrincipal couleur="clair" onClick={() => setJour("")}>Tous les jours</BoutonPrincipal>}
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Tickets" onActualiser={charger} resultat={(n) => `Tickets actualisés : ${n} ticket(s).`} />
          {peutEcrire && pressing && <BoutonPrincipal icone={Plus} onClick={() => setNouveau(true)}>Nouveau ticket</BoutonPrincipal>}
        </div>
      </div>
      {peutEcrire && !pressing && <p className="mb-2 text-xs text-slate-500">Choisissez un pressing en haut de la page pour déposer un ticket.</p>}
      {!lignes ? <Chargement /> : <DataTable colonnes={colonnes} lignes={lignes} vide="Aucun ticket pour ces critères." />}
      {nouveau && pressing && <FormTicket pressing={pressing} tarifs={tarifs} prestations={prestations} onFermer={() => setNouveau(false)} onEnregistre={() => { setNouveau(false); recharger(); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ fenêtre tarif
function FormTarif({ pressing, estDirection, prestations, onFermer, onEnregistre }) {
  const [f, setF] = useState({ commun: false, article: "", prestation: Object.keys(prestations)[0], prix: 0, delai_heures: 48 });
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const nb = (k) => (e) => maj(k, e.target.value === "" ? 0 : Number(e.target.value));
  const enregistrer = () => avecAvis("Ajout du tarif en cours…", () => post("/pressing/tarifs", {
    pressing_id: f.commun ? null : pressing?.id ?? null, article: f.article.trim(), prestation: f.prestation, prix: f.prix, delai_heures: f.delai_heures,
  }), "Tarif ajouté.").then(onEnregistre).catch(() => {});
  return (
    <Modal titre="Nouveau tarif" sousTitre={f.commun ? "Tarif commun à tous les pressings" : pressing?.nom} icone={Tags} couleur="cyan" onFermer={onFermer} modifie
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={f.article.trim().length < 2 || (!f.commun && !pressing)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Tarif" icone={Tags} couleur="cyan">
        <Grille>
          <Champ label="Article" requis><Entree icone={Shirt} value={f.article} onChange={(e) => maj("article", e.target.value)} maxLength={80} placeholder="Chemise" /></Champ>
          <Champ label="Prestation" requis><Liste options={Object.entries(prestations).map(([valeur, libelle]) => ({ valeur, libelle }))} value={f.prestation} onChange={(e) => maj("prestation", e.target.value)} /></Champ>
          <Champ label="Prix (FCFA)" requis><Entree icone={Wallet} type="number" min={0} value={f.prix} onChange={nb("prix")} /></Champ>
          <Champ label="Délai (heures)"><Entree icone={CalendarClock} type="number" min={1} max={720} value={f.delai_heures} onChange={nb("delai_heures")} /></Champ>
        </Grille>
        {estDirection && <div className="mt-3"><Interrupteur checked={f.commun} onChange={(v) => maj("commun", v)} label="Tarif commun à tous les pressings" aide="Un tarif propre au pressing l'emporte sur le tarif commun." /></div>}
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ onglet « Tarifs »
function Tarifs({ peutEcrire, estDirection, pressing, pressings, tarifs, prestations, recharger }) {
  const [ajout, setAjout] = useState(false);
  const supprimer = (t) => window.confirm(`Supprimer le tarif « ${t.article} » (${prestations[t.prestation] || t.prestation}) ?`)
    && avecAvis("Suppression en cours…", () => del(`/pressing/tarifs/${t.id}`), "Tarif supprimé.").then(recharger).catch(() => {});
  const colonnes = [
    { cle: "prestation", titre: "Prestation", type: "texte", valeur: (t) => prestations[t.prestation] || t.prestation },
    { cle: "article", titre: "Article", type: "texte" },
    { cle: "prix", titre: "Prix", type: "montant", rendu: (t) => fcfa(t.prix) },
    { cle: "delai_heures", titre: "Délai (h)", type: "nombre" },
    { cle: "portee", titre: "Portée", type: "texte", valeur: (t) => (t.pressing_id ? (pressings.find((p) => p.id === t.pressing_id)?.nom || "Pressing") : "Commun"), },
    { cle: "actions", titre: "Actions", actions: true, rendu: (t) => (peutEcrire && (estDirection || t.pressing_id)) ? <BoutonIcone icone={Trash2} titre="Supprimer le tarif" couleur="rouge" onClick={() => supprimer(t)} /> : null },
  ];
  // Tarifs regroupés par prestation : tableau trié d'abord par prestation (l'en-tête reste triable)
  const lignes = [...tarifs].sort((a, b) => (prestations[a.prestation] || "").localeCompare(prestations[b.prestation] || "", "fr") || a.article.localeCompare(b.article, "fr"));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-600">Tarifs applicables{pressing ? ` à ${pressing.nom}` : " (tous pressings)"}, tarifs communs compris.</p>
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Tarifs" onActualiser={async () => { await recharger(); return tarifs.length; }} resultat={(n) => `Tarifs actualisés : ${n} tarif(s).`} />
          {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setAjout(true)}>Nouveau tarif</BoutonPrincipal>}
        </div>
      </div>
      <DataTable colonnes={colonnes} lignes={lignes} vide="Aucun tarif : ajoutez les articles et prestations." />
      {ajout && <FormTarif pressing={pressing} estDirection={estDirection} prestations={prestations} onFermer={() => setAjout(false)} onEnregistre={() => { setAjout(false); recharger(); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ fenêtre pressing (création et modification)
function FormPressing({ pressing, onFermer, onEnregistre }) {
  const edition = !!pressing?.id;
  const [f, setF] = useState({ nom: pressing?.nom ?? "", code: pressing?.code ?? "", adresse: pressing?.adresse ?? "", telephone: pressing?.telephone ?? "", actif: pressing?.actif ?? true });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const enregistrer = () => avecAvis(edition ? "Enregistrement du pressing en cours…" : "Création du pressing en cours…",
    () => (edition ? put(`/pressings/${pressing.id}`, f) : post("/pressings", { ...f, code: f.code.toUpperCase() })), "Pressing enregistré.").then(onEnregistre).catch(() => {});
  return (
    <Modal titre={edition ? "Modifier le pressing" : "Nouveau pressing"} sousTitre={edition ? pressing.nom : "Point de dépôt et de retrait"} icone={Store} couleur="cyan" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={f.nom.trim().length < 2 || !/^[A-Za-z0-9]{2,6}$/.test(f.code) || (edition && !modifie)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Pressing" icone={Store} couleur="cyan">
        <Grille>
          <Champ label="Nom" requis><Entree icone={Store} value={f.nom} onChange={(e) => maj("nom", e.target.value)} maxLength={80} placeholder="Pressing Ouaga 2000" /></Champ>
          <Champ label="Code des tickets" requis aide={edition ? "Le code ne change plus : les tickets sont déjà numérotés." : "2 à 6 lettres ou chiffres (ex. PA → PA-000001)."}>
            <Entree value={f.code} onChange={(e) => maj("code", e.target.value.toUpperCase())} maxLength={6} disabled={edition} /></Champ>
          <Champ label="Adresse"><Entree value={f.adresse} onChange={(e) => maj("adresse", e.target.value)} maxLength={200} /></Champ>
          <Champ label="Téléphone"><Entree icone={Phone} value={f.telephone} onChange={(e) => maj("telephone", e.target.value)} maxLength={40} inputMode="tel" /></Champ>
        </Grille>
        <div className="mt-3"><Interrupteur checked={f.actif} onChange={(v) => maj("actif", v)} label="Pressing actif" aide="Un pressing inactif n'accepte plus de nouveaux tickets." /></div>
      </Section>
    </Modal>
  );
}

// Fenêtre de rattachement d'un agent à un pressing : l'agent ne verra plus que ce pressing
function FormAgent({ pressing, onFermer, onEnregistre }) {
  const [personnel, setPersonnel] = useState(null);
  const [uid, setUid] = useState("");
  useEffect(() => { get("/personnel").then(setPersonnel).catch((e) => { toast.error(e.message); setPersonnel([]); }); }, []);
  const rattacher = () => avecAvis("Rattachement de l'agent en cours…", () => put(`/pressings/${pressing.id}/agents/${uid}`), "Agent rattaché : il ne voit plus que ce pressing.").then(onEnregistre).catch(() => {});
  const detacher = () => window.confirm("Détacher cet agent du pressing ? Il verra de nouveau tous les pressings que son rôle autorise.")
    && avecAvis("Détachement en cours…", () => put(`/pressings/0/agents/${uid}`), "Agent détaché.").then(onEnregistre).catch(() => {});
  return (
    <Modal titre="Agents du pressing" sousTitre={pressing.nom} icone={UserCog} couleur="cyan" onFermer={onFermer}
      pied={<div className="flex w-full justify-between gap-2"><BoutonPrincipal icone={Ban} couleur="clair" onClick={detacher} disabled={!uid}>Détacher</BoutonPrincipal>
        <BoutonPrincipal icone={Save} onClick={rattacher} disabled={!uid}>Rattacher</BoutonPrincipal></div>}>
      <Section titre="Membre du personnel" icone={UserCog} couleur="cyan">
        <Champ label="Agent" requis aide="Un agent rattaché ne voit et ne modifie que les tickets, tarifs et le résumé de son pressing.">
          <Liste icone={User} vide={personnel ? "Choisir un agent" : "Chargement…"} value={uid} onChange={(e) => setUid(e.target.value)}
            options={(personnel || []).filter((p) => p.actif !== false).map((p) => ({ valeur: p.id, libelle: `${p.nom || ""} ${p.prenom || ""}`.trim() + (p.role ? ` · ${p.role}` : "") }))} />
        </Champ>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ onglet « Pressings » (direction)
function Pressings({ pressings, recharger }) {
  const [edition, setEdition] = useState(null);   // null | {} (nouveau) | pressing
  const [agents, setAgents] = useState(null);
  const colonnes = [
    { cle: "code", titre: "Code", type: "texte", rendu: (p) => <b className="text-brand">{p.code}</b> },
    { cle: "nom", titre: "Nom", type: "texte" },
    { cle: "adresse", titre: "Adresse", type: "texte" },
    { cle: "telephone", titre: "Téléphone", type: "texte" },
    { cle: "actif", titre: "État", type: "texte", valeur: (p) => (p.actif ? "Actif" : "Inactif"), rendu: (p) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${p.actif ? "bg-emerald-100 text-emerald-900 ring-emerald-300" : "bg-slate-100 text-slate-700 ring-slate-300"}`}>{p.actif ? "Actif" : "Inactif"}</span> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (p) => (
      <span className="inline-flex gap-1">
        <BoutonIcone icone={Pencil} titre="Modifier le pressing" couleur="bleu" onClick={() => setEdition(p)} />
        <BoutonIcone icone={UserCog} titre="Rattacher un agent" couleur="violet" onClick={() => setAgents(p)} />
      </span>) },
  ];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-600">Chaque pressing a ses tickets, ses tarifs et ses agents.</p>
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Pressings" onActualiser={recharger} resultat={(n) => `Pressings actualisés : ${n} pressing(s).`} />
          <BoutonPrincipal icone={Plus} onClick={() => setEdition({})}>Nouveau pressing</BoutonPrincipal>
        </div>
      </div>
      <DataTable colonnes={colonnes} lignes={pressings} vide="Aucun pressing : créez le premier." />
      {edition && <FormPressing pressing={edition} onFermer={() => setEdition(null)} onEnregistre={() => { setEdition(null); recharger(); }} />}
      {agents && <FormAgent pressing={agents} onFermer={() => setAgents(null)} onEnregistre={() => setAgents(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ onglet « Résumé du jour »
function Resume({ pressing }) {
  const [jour, setJour] = useState(aujourdhui());
  const [r, setR] = useState(null);
  const charger = useCallback(async () => { const x = await get("/pressing/resume", { pressing_id: pressing?.id || "", jour }); setR(x); return x.deposes; }, [pressing, jour]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [charger]);
  return (
    <div id="resume-pressing">
      <div className="mb-3 flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-44"><Champ label="Jour"><Entree type="date" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} /></Champ></div>
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Résumé" onActualiser={charger} resultat={(n) => `Résumé actualisé : ${n} ticket(s) déposé(s).`} />
          <BoutonPrincipal icone={Printer} couleur="clair" onClick={() => window.print()}>Imprimer</BoutonPrincipal>
        </div>
      </div>
      <h2 className="mb-2 hidden font-display text-lg font-bold text-nuit print:block">Pressing{pressing ? ` ${pressing.nom}` : ""} — résumé du {dateFr(jour)}</h2>
      {!r ? <Chargement /> : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Indicateur icone={Shirt} libelle="Tickets déposés" valeur={r.deposes} detail="Hors annulés" couleur="bleu" />
            <Indicateur icone={Wallet} libelle="Chiffre du jour" valeur={fcfa(r.chiffre)} couleur="vert" />
            <Indicateur icone={BedDouble} libelle="Imputé sur les chambres" valeur={fcfa(r.impute_chambre)} couleur="violet" />
            <Indicateur icone={HandCoins} libelle="Encaissé au comptoir" valeur={fcfa(r.encaisse_comptoir)} detail="Acomptes et soldes" couleur="vert" />
            <Indicateur icone={WashingMachine} libelle="En cours" valeur={r.en_cours} detail="Toutes dates confondues" couleur="orange" />
            <Indicateur icone={CalendarClock} libelle="En retard" valeur={r.en_retard} detail="Date prévue dépassée" couleur="rouge" />
          </div>
          <h3 className="mb-1 font-display text-sm font-semibold text-nuit">Par prestation</h3>
          <DataTable sansDefilement compact vide="Aucun dépôt ce jour." lignes={r.par_prestation} cleLigne="prestation" colonnes={[
            { cle: "prestation", titre: "Prestation", type: "texte" }, { cle: "pieces", titre: "Pièces", type: "nombre", total: true },
            { cle: "total", titre: "Total", type: "montant", total: true, rendu: (x) => fcfa(x.total) }]} />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ page
export default function Pressing() {
  const { peut, user } = useAuth();
  const peutEcrire = peut("blanchisserie", true);
  const estDirection = DIRECTION.includes(user?.role);
  const [onglet, setOnglet] = useState("tickets");
  const [pressings, setPressings] = useState(null);
  const [choix, setChoix] = useState("");          // identifiant du pressing choisi ("" = tous, direction seulement)
  const [tarifData, setTarifData] = useState(null);

  // Le serveur ne renvoie que les pressings accessibles : un agent rattaché n'en reçoit qu'un
  const chargerPressings = useCallback(async () => { const l = await get("/pressings"); setPressings(l); return l.length; }, []);
  useEffect(() => { chargerPressings().catch((e) => { toast.error(e.message); setPressings([]); }); }, [chargerPressings]);
  const unSeul = pressings?.length === 1;
  const pressing = useMemo(() => (unSeul ? pressings[0] : pressings?.find((p) => String(p.id) === String(choix)) || null), [pressings, unSeul, choix]);

  // Tarifs du pressing choisi (les tarifs communs sont inclus par le serveur)
  const chargerTarifs = useCallback(async () => { const t = await get("/pressing/tarifs", { pressing_id: pressing?.id || "" }); setTarifData(t); return t.tarifs.length; }, [pressing]);
  useEffect(() => { chargerTarifs().catch((e) => toast.error(e.message)); }, [chargerTarifs]);

  const Onglet = ({ cle, libelle, icone: Icone }) => (
    <button type="button" onClick={() => setOnglet(cle)} aria-pressed={onglet === cle}
      className={`inline-flex min-h-[40px] items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold ${onglet === cle ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
      <Icone className="h-4 w-4" />{libelle}
    </button>
  );

  if (!pressings || !tarifData) return <Chargement />;
  const prestations = tarifData.prestations;
  // Sans aucun pressing : la direction est invitée à en créer un, les autres sont informés
  const aucun = pressings.length === 0;

  return (
    <div>
      <PageEntete icone={WashingMachine} couleur="cyan" titre="Blanchisserie Et Pressing" description="Dépôt et suivi du linge, tarifs, pressings et résumé du jour">
        {!unSeul && !aucun && (
          <div className="w-56"><Liste icone={Store} aria-label="Pressing" vide={estDirection ? "Tous les pressings" : "Choisir un pressing"} value={choix} onChange={(e) => setChoix(e.target.value)}
            options={pressings.map((p) => ({ valeur: p.id, libelle: `${p.nom} (${p.code})` }))} /></div>
        )}
        {unSeul && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-sm font-semibold text-nuit ring-1 ring-slate-200"><Store className="h-4 w-4" />{pressings[0].nom}</span>}
      </PageEntete>
      <div className="mb-3 flex flex-wrap border-b border-slate-200 print:hidden">
        <Onglet cle="tickets" libelle="Tickets" icone={Shirt} />
        <Onglet cle="tarifs" libelle="Tarifs" icone={Tags} />
        {estDirection && <Onglet cle="pressings" libelle="Pressings" icone={Building2} />}
        <Onglet cle="resume" libelle="Résumé du jour" icone={BarChart3} />
      </div>
      {aucun && onglet !== "pressings" ? (
        <Vide icone={Store} titre="Aucun pressing" texte={estDirection ? "Créez d'abord un pressing dans l'onglet « Pressings »." : "Aucun pressing ne vous est rattaché : demandez à la direction de vous en attribuer un."} />
      ) : (
        <>
          {onglet === "tickets" && <Tickets peutEcrire={peutEcrire} pressing={pressing} pressings={pressings} tarifs={tarifData.tarifs} prestations={prestations} />}
          {onglet === "tarifs" && <Tarifs peutEcrire={peutEcrire} estDirection={estDirection} pressing={pressing} pressings={pressings} tarifs={tarifData.tarifs} prestations={prestations} recharger={chargerTarifs} />}
          {onglet === "pressings" && estDirection && <Pressings pressings={pressings} recharger={chargerPressings} />}
          {onglet === "resume" && <Resume pressing={pressing} />}
        </>
      )}
    </div>
  );
}
