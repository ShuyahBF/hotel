// Téléphone et communications (module « telephonie ») : réveils téléphoniques, messages laissés pour les clients, relevé des appels
// (saisie et import du standard), annuaire des postes et tarifs des appels. Le numéro composé arrive TOUJOURS masqué du serveur.
// Toute action affiche un toast « en cours » puis le résultat (règle 17) ; tous les tableaux sont triables (règle 19).
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlarmClock, BellRing, Ban, BedDouble, CalendarClock, CheckCircle2, Clock, FileUp, Hash, MessageSquareText, Pencil, Phone, PhoneCall, Plus, Save, Trash2, User, XCircle, Banknote, Timer,
} from "lucide-react";
import { get, post, put, del } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, dateFr, dateHeureFr, fcfa, nombre } from "../../lib/format";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import Modal from "../../components/Modal";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import { Champ, Entree, Grille, Interrupteur, Liste, ZoneTexte } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";

// États d'un réveil : texte + pictogramme + couleur (jamais la couleur seule)
const STATUTS_REVEIL = {
  programme: { libelle: "Programmé", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Clock" },
  fait: { libelle: "Fait", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  sans_reponse: { libelle: "Sans réponse", classe: "bg-rose-100 text-rose-900 ring-rose-300", icone: "Ban" },
  annule: { libelle: "Annulé", classe: "bg-slate-100 text-slate-600 ring-slate-300", icone: "XCircle" },
};
// Catégories d'appels (mêmes clés que le serveur)
const CATEGORIES = { interne: "Interne", local: "Local (fixe)", mobile: "Mobile", national: "National", international: "International" };
const ONGLETS = [
  { cle: "reveils", libelle: "Réveils", icone: AlarmClock },
  { cle: "messages", libelle: "Messages", icone: MessageSquareText },
  { cle: "appels", libelle: "Appels", icone: PhoneCall },
  { cle: "postes", libelle: "Postes", icone: Phone },
  { cle: "tarifs", libelle: "Tarifs", icone: Banknote },
];

// Durée en secondes → « mm:ss »
const mmss = (s) => `${String(Math.floor((s || 0) / 60)).padStart(2, "0")}:${String((s || 0) % 60).padStart(2, "0")}`;
// Minutes écoulées entre maintenant et l'heure d'un réveil (négatif = déjà passé)
const ecartMinutes = (r) => {
  const [h, m] = (r.heure || "00:00").split(":").map(Number);
  const cible = new Date(`${r.jour}T00:00:00`);
  cible.setHours(h, m, 0, 0);
  return Math.round((cible - new Date()) / 60000);
};
// Un réveil programmé est « à passer maintenant » dans l'heure qui vient (ou en retard de moins de 2 h)
const aPasserMaintenant = (r) => r.statut === "programme" && r.jour === aujourdhui() && ecartMinutes(r) <= 60 && ecartMinutes(r) >= -120;
const libelleSejour = (s) => `Chambre ${s.chambre_numero} · ${s.client_code}`;

// Transforme le CSV collé « poste;numéro;date-heure ISO;durée en secondes;référence » en lignes JSON ; retourne { appels, erreurs }
function lireCsv(texte) {
  const appels = [];
  const erreurs = [];
  texte.split(/\r?\n/).forEach((brut, i) => {
    const ligne = brut.trim();
    if (!ligne) return;
    const c = ligne.split(";").map((x) => x.trim());
    if (i === 0 && c[0].toLowerCase() === "poste") return;      // ligne d'en-tête facultative
    const duree = Number(c[3]);
    if (c.length < 4 || !c[0] || !c[1] || Number.isNaN(new Date(c[2]).getTime()) || !Number.isInteger(duree) || duree < 0) {
      erreurs.push(`Ligne ${i + 1} ignorée : « ${ligne.slice(0, 50)} »`);
      return;
    }
    appels.push({ poste: c[0], numero_compose: c[1], debut: c[2], duree_s: duree, reference: c[4] || "" });
  });
  return { appels, erreurs };
}

export default function Telephonie() {
  const { peut, user } = useAuth();
  const ecriture = peut("telephonie", true);
  const direction = ["super_admin", "admin", "gerant"].includes(user?.role);
  const [onglet, setOnglet] = useState("reveils");
  const [resume, setResume] = useState(null);
  const [sejours, setSejours] = useState([]);
  const [chambres, setChambres] = useState([]);

  // Résumé du jour (bandeau du haut)
  const chargerResume = useCallback(() => get("/telephonie/resume").then(setResume), []);
  useEffect(() => { chargerResume().catch(() => {}); }, [chargerResume]);
  // Séjours en cours et chambres : listes communes aux fenêtres de saisie (chambre + code client seulement)
  useEffect(() => {
    get("/reservations", { statut: "arrivee" }).then(setSejours).catch(() => setSejours([]));
    get("/chambres").then((r) => setChambres(Array.isArray(r) ? r : r?.chambres || [])).catch(() => setChambres([]));
  }, []);

  return (
    <div>
      <PageEntete icone={Phone} couleur="cyan" titre="Téléphone Et Communications" description="Réveils, messages pour les clients, appels des chambres, postes et tarifs.">
        <BoutonActualiser onActualiser={() => chargerResume().then(() => 1)} libelle="Résumé du jour" resultat="Résumé du jour relu." />
      </PageEntete>

      {/* Bandeau de résumé du jour */}
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4" aria-live="polite">
        <Indicateur icone={PhoneCall} libelle="Appels du jour" valeur={resume ? nombre(resume.appels) : "…"} couleur="bleu" />
        <Indicateur icone={Banknote} libelle="Montant des appels" valeur={resume ? fcfa(resume.montant) : "…"} couleur="vert" />
        <Indicateur icone={AlarmClock} libelle="Réveils à passer" valeur={resume ? nombre(resume.reveils_a_passer) : "…"} couleur="orange" onClick={() => setOnglet("reveils")} />
        <Indicateur icone={MessageSquareText} libelle="Messages non remis" valeur={resume ? nombre(resume.messages_non_remis) : "…"} couleur="violet" onClick={() => setOnglet("messages")} />
      </div>

      {/* Onglets */}
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b">
        {ONGLETS.map((o) => {
          const Pic = o.icone;
          const actif = onglet === o.cle;
          return (
            <button key={o.cle} type="button" role="tab" aria-selected={actif} onClick={() => setOnglet(o.cle)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${actif ? "border-brand text-brand" : "border-transparent text-slate-600 hover:text-nuit"}`}>
              <Pic className="h-4 w-4" />{o.libelle}
            </button>
          );
        })}
      </div>

      {onglet === "reveils" && <Reveils ecriture={ecriture} sejours={sejours} onChange={chargerResume} />}
      {onglet === "messages" && <Messages ecriture={ecriture} sejours={sejours} onChange={chargerResume} />}
      {onglet === "appels" && <Appels ecriture={ecriture} onChange={chargerResume} />}
      {onglet === "postes" && <Postes ecriture={ecriture} chambres={chambres} />}
      {onglet === "tarifs" && <Tarifs direction={direction && ecriture} />}
    </div>
  );
}

// ------------------------------------------------------------------ Réveils
function Reveils({ ecriture, sejours, onChange }) {
  const [lignes, setLignes] = useState(null);
  const [jour, setJour] = useState(aujourdhui());   // « » = tous les jours
  const [statut, setStatut] = useState("");
  const [form, setForm] = useState(null);
  const [sale, setSale] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const filtres = useRef({ jour, statut });
  filtres.current = { jour, statut };

  // Relit les réveils selon les filtres ; retourne leur nombre pour le toast d'actualisation
  const charger = useCallback(async () => {
    const r = await get("/telephonie/reveils", { jour: filtres.current.jour, statut: filtres.current.statut });
    setLignes(r);
    return r.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger, jour, statut]);
  // Rafraîchissement automatique toutes les 30 s (silencieux : l'utilisateur garde le bouton Actualiser avec toasts)
  useEffect(() => {
    const t = setInterval(() => { charger().catch(() => {}); onChange?.(); }, 30000);
    return () => clearInterval(t);
  }, [charger, onChange]);

  const ouvrir = () => { setForm({ reservation_id: "", jour: aujourdhui(), heure: "07:00", note: "" }); setSale(false); };
  const champ = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSale(true); };
  const enregistrer = async () => {
    setEnCours(true);
    try {
      await avecAvis("Programmation du réveil en cours…", () => post("/telephonie/reveils", { reservation_id: Number(form.reservation_id), jour: form.jour, heure: form.heure, note: form.note }), "Réveil programmé.");
      setForm(null);
      await charger();
      onChange?.();
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };
  const action = (r, act, libelle) => avecAvis(`${libelle} en cours…`, () => post(`/telephonie/reveils/${r.id}/${act}`), `Réveil ${libelle.toLowerCase()} : OK.`).then(() => { charger(); onChange?.(); }).catch(() => {});

  const colonnes = [
    { cle: "jour", titre: "Jour", type: "date", rendu: (r) => dateFr(r.jour) },
    { cle: "heure", titre: "Heure", rendu: (r) => (
      <span className="inline-flex items-center gap-1.5 font-semibold">{r.heure}
        {aPasserMaintenant(r) && <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white"><BellRing className="h-3 w-3" />À passer maintenant</span>}
      </span>) },
    { cle: "chambre", titre: "Chambre" },
    { cle: "note", titre: "Note" },
    { cle: "statut", titre: "État", valeur: (r) => STATUTS_REVEIL[r.statut]?.libelle || r.statut, rendu: (r) => <Etat table={STATUTS_REVEIL} valeur={r.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (r) => ecriture && r.statut === "programme" && (
      <span className="inline-flex gap-1">
        <BoutonIcone icone={CheckCircle2} couleur="vert" titre="Fait" onClick={() => action(r, "fait", "Réveil effectué")} />
        <BoutonIcone icone={Ban} couleur="orange" titre="Sans réponse" onClick={() => action(r, "sans-reponse", "Sans réponse")} />
        <BoutonIcone icone={XCircle} couleur="rouge" titre="Annuler" onClick={() => action(r, "annuler", "Annulation")} />
      </span>) },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="w-44"><Champ label="Jour"><Entree icone={CalendarClock} type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ></div>
        <div className="w-48"><Champ label="État"><Liste vide="Tous les états" value={statut} onChange={(e) => setStatut(e.target.value)} options={Object.entries(STATUTS_REVEIL).map(([valeur, s]) => ({ valeur, libelle: s.libelle }))} /></Champ></div>
        {jour && <button type="button" onClick={() => setJour("")} className="rounded-lg px-3 py-2 text-sm text-brand hover:underline">Voir tous les jours</button>}
        <span className="ml-auto inline-flex items-center gap-2">
          <BoutonActualiser onActualiser={charger} libelle="Réveils" resultat={(n) => `Réveils relus : ${n} réveil(s).`} />
          {ecriture && <BoutonPrincipal icone={Plus} onClick={ouvrir}>Programmer un réveil</BoutonPrincipal>}
        </span>
      </div>
      <DataTable colonnes={colonnes} lignes={lignes || []} vide={lignes ? "Aucun réveil pour ces filtres." : "Chargement…"} />

      {form && (
        <Modal titre="Programmer un réveil" sousTitre="Client en séjour" icone={AlarmClock} couleur="cyan" onFermer={() => setForm(null)} modifie={sale}
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || !form.reservation_id || !form.jour || !form.heure}>Programmer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Champ label="Séjour en cours" requis aide="Chambre et code client seulement">
              <Liste icone={BedDouble} vide={sejours.length ? "Choisir un séjour" : "Aucun séjour en cours"} value={form.reservation_id} onChange={champ("reservation_id")}
                options={sejours.map((s) => ({ valeur: s.id, libelle: libelleSejour(s) }))} />
            </Champ>
            <Grille>
              <Champ label="Date" requis><Entree icone={CalendarClock} type="date" min={aujourdhui()} value={form.jour} onChange={champ("jour")} /></Champ>
              <Champ label="Heure" requis><Entree icone={Clock} type="time" value={form.heure} onChange={champ("heure")} /></Champ>
            </Grille>
            <Champ label="Note" aide="Exemple : taxi à 6 h, appeler deux fois"><Entree icone={Pencil} maxLength={120} value={form.note} onChange={champ("note")} /></Champ>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Messages pour les clients
function Messages({ ecriture, sejours, onChange }) {
  const [lignes, setLignes] = useState(null);
  const [form, setForm] = useState(null);
  const [sale, setSale] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const r = await get("/telephonie/messages");
    setLignes(r);
    return r.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const nonRemis = (lignes || []).filter((m) => !m.remis).length;
  const ouvrir = () => { setForm({ reservation_id: "", de: "", texte: "", prevenir_whatsapp: true }); setSale(false); };
  const champ = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSale(true); };
  const enregistrer = async () => {
    setEnCours(true);
    try {
      const m = await avecAvis("Enregistrement du message en cours…", () => post("/telephonie/messages", { reservation_id: Number(form.reservation_id), de: form.de, texte: form.texte, prevenir_whatsapp: form.prevenir_whatsapp }),
        (x) => (x.prevenu_whatsapp ? "Message enregistré, client prévenu par WhatsApp." : "Message enregistré (client non prévenu par WhatsApp)."));
      setForm(null);
      await charger();
      onChange?.();
      return m;
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };
  const remettre = (m) => avecAvis("Remise du message en cours…", () => post(`/telephonie/messages/${m.id}/remettre`), "Message marqué comme remis.").then(() => { charger(); onChange?.(); }).catch(() => {});

  const colonnes = [
    { cle: "cree_le", titre: "Reçu le", type: "date", rendu: (m) => dateHeureFr(m.cree_le) },
    { cle: "chambre", titre: "Chambre" },
    { cle: "de", titre: "De la part de" },
    { cle: "texte", titre: "Message", rendu: (m) => <span className="block max-w-md whitespace-normal">{m.texte}</span> },
    { cle: "prevenu_whatsapp", titre: "WhatsApp", valeur: (m) => (m.prevenu_whatsapp ? "Envoyé" : "Non envoyé"), rendu: (m) => (m.prevenu_whatsapp ? "Envoyé" : "Non envoyé") },
    { cle: "remis", titre: "Remise", valeur: (m) => (m.remis ? "Remis" : "À remettre"),
      rendu: (m) => (m.remis
        ? <span className="inline-flex items-center gap-1 text-emerald-800"><CheckCircle2 className="h-4 w-4" />Remis</span>
        : <span className="inline-flex items-center gap-1 font-semibold text-amber-800"><Clock className="h-4 w-4" />À remettre</span>) },
    { cle: "actions", titre: "Actions", actions: true, rendu: (m) => ecriture && !m.remis && <BoutonIcone icone={CheckCircle2} couleur="vert" titre="Remis" onClick={() => remettre(m)} /> },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3 py-1 text-sm font-semibold text-violet-900 ring-1 ring-violet-300" aria-live="polite">
          <MessageSquareText className="h-4 w-4" />{nonRemis} message(s) non remis
        </span>
        <span className="ml-auto inline-flex items-center gap-2">
          <BoutonActualiser onActualiser={charger} libelle="Messages" resultat={(n) => `Messages relus : ${n} message(s).`} />
          {ecriture && <BoutonPrincipal icone={Plus} onClick={ouvrir}>Nouveau message</BoutonPrincipal>}
        </span>
      </div>
      <DataTable colonnes={colonnes} lignes={lignes || []} vide={lignes ? "Aucun message." : "Chargement…"} />

      {form && (
        <Modal titre="Nouveau message pour un client" sousTitre="Client en séjour" icone={MessageSquareText} couleur="violet" onFermer={() => setForm(null)} modifie={sale}
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || !form.reservation_id || !form.de.trim() || !form.texte.trim()}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Champ label="Séjour en cours" requis aide="Chambre et code client seulement">
              <Liste icone={BedDouble} vide={sejours.length ? "Choisir un séjour" : "Aucun séjour en cours"} value={form.reservation_id} onChange={champ("reservation_id")}
                options={sejours.map((s) => ({ valeur: s.id, libelle: libelleSejour(s) }))} />
            </Champ>
            <Champ label="De la part de" requis><Entree icone={User} maxLength={80} value={form.de} onChange={champ("de")} /></Champ>
            <Champ label="Message" requis><ZoneTexte maxLength={500} rows={4} value={form.texte} onChange={champ("texte")} /></Champ>
            <Interrupteur checked={form.prevenir_whatsapp} onChange={(v) => { setForm({ ...form, prevenir_whatsapp: v }); setSale(true); }} label="Prévenir le client par WhatsApp" aide="Si WhatsApp est actif ; l'enregistrement du message ne dépend pas de l'envoi." />
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Appels
function Appels({ ecriture, onChange }) {
  const [lignes, setLignes] = useState(null);
  const [jour, setJour] = useState(aujourdhui());   // « » = tous les jours
  const [categorie, setCategorie] = useState("");
  const [saisie, setSaisie] = useState(null);       // fenêtre de saisie manuelle
  const [import_, setImport] = useState(null);      // fenêtre d'import CSV : { texte, rapport }
  const [sale, setSale] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const r = await get("/telephonie/appels", { jour, categorie });
    setLignes(r);
    return r.length;
  }, [jour, categorie]);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const ouvrirSaisie = () => { setSaisie({ poste: "", numero_compose: "", debut: `${aujourdhui()}T${new Date().toTimeString().slice(0, 5)}`, minutes: 0, secondes: 0, reference: "" }); setSale(false); };
  const champ = (k) => (e) => { setSaisie({ ...saisie, [k]: e.target.value }); setSale(true); };
  const enregistrer = async () => {
    setEnCours(true);
    const duree = (Number(saisie.minutes) || 0) * 60 + (Number(saisie.secondes) || 0);
    try {
      await avecAvis("Enregistrement de l'appel en cours…", () => post("/telephonie/appels", { poste: saisie.poste.trim(), numero_compose: saisie.numero_compose.trim(), debut: saisie.debut, duree_s: duree, reference: saisie.reference.trim() }),
        (a) => (a.reservation_id ? `Appel enregistré et imputé sur le séjour : ${fcfa(a.montant)}.` : "Appel enregistré (aucun séjour en cours sur ce poste : non imputé)."));
      setSaisie(null);
      await charger();
      onChange?.();
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };

  // Import d'un lot : le CSV collé est transformé en JSON, puis le rapport du serveur est affiché
  const importer = async () => {
    const { appels, erreurs } = lireCsv(import_.texte);
    if (!appels.length) { erreur(new Error(erreurs[0] || "Collez au moins une ligne valide.")); return; }
    setEnCours(true);
    try {
      const r = await avecAvis("Import des appels en cours…", () => post("/telephonie/appels/import", { appels }),
        (x) => `Import terminé : ${x.enregistres} enregistré(s), ${x.doublons} doublon(s), ${x.imputes} imputé(s).`);
      setImport({ ...import_, rapport: { ...r, ignorees: erreurs } });
      await charger();
      onChange?.();
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };

  const colonnes = [
    { cle: "debut", titre: "Début", type: "date", rendu: (a) => dateHeureFr(a.debut) },
    { cle: "poste", titre: "Poste" },
    { cle: "chambre", titre: "Chambre" },
    { cle: "numero_masque", titre: "Numéro composé" },
    { cle: "categorie", titre: "Catégorie", valeur: (a) => a.categorie_libelle || CATEGORIES[a.categorie] || a.categorie, rendu: (a) => a.categorie_libelle || CATEGORIES[a.categorie] || a.categorie },
    { cle: "duree_s", titre: "Durée", type: "nombre", rendu: (a) => mmss(a.duree_s) },
    { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (a) => fcfa(a.montant) },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="w-44"><Champ label="Jour"><Entree icone={CalendarClock} type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ></div>
        <div className="w-48"><Champ label="Catégorie"><Liste vide="Toutes les catégories" value={categorie} onChange={(e) => setCategorie(e.target.value)} options={Object.entries(CATEGORIES).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ></div>
        {jour && <button type="button" onClick={() => setJour("")} className="rounded-lg px-3 py-2 text-sm text-brand hover:underline">Voir tous les jours</button>}
        <span className="ml-auto inline-flex flex-wrap items-center gap-2">
          <BoutonActualiser onActualiser={charger} libelle="Appels" resultat={(n) => `Appels relus : ${n} appel(s).`} />
          {ecriture && <BoutonPrincipal icone={FileUp} couleur="gris" onClick={() => setImport({ texte: "", rapport: null })}>Importer un lot</BoutonPrincipal>}
          {ecriture && <BoutonPrincipal icone={Plus} onClick={ouvrirSaisie}>Saisir un appel</BoutonPrincipal>}
        </span>
      </div>
      <DataTable colonnes={colonnes} lignes={lignes || []} vide={lignes ? "Aucun appel pour ces filtres." : "Chargement…"} />

      {saisie && (
        <Modal titre="Saisir un appel" sousTitre="Relevé du standard" icone={PhoneCall} couleur="cyan" onFermer={() => setSaisie(null)} modifie={sale}
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || !saisie.poste.trim() || !saisie.numero_compose.trim() || !saisie.debut}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Grille>
              <Champ label="Poste appelant" requis aide="Numéro du poste de la chambre"><Entree icone={Hash} maxLength={10} value={saisie.poste} onChange={champ("poste")} /></Champ>
              <Champ label="Numéro composé" requis aide="Gardé masqué : jamais le numéro complet"><Entree icone={Phone} maxLength={30} value={saisie.numero_compose} onChange={champ("numero_compose")} /></Champ>
              <Champ label="Début de l'appel" requis><Entree icone={CalendarClock} type="datetime-local" value={saisie.debut} onChange={champ("debut")} /></Champ>
              <Champ label="Référence du standard" aide="Évite les doublons"><Entree maxLength={60} value={saisie.reference} onChange={champ("reference")} /></Champ>
              <Champ label="Durée (minutes)"><Entree icone={Timer} type="number" min={0} max={1440} value={saisie.minutes} onChange={champ("minutes")} /></Champ>
              <Champ label="Durée (secondes)"><Entree type="number" min={0} max={59} value={saisie.secondes} onChange={champ("secondes")} /></Champ>
            </Grille>
          </div>
        </Modal>
      )}

      {import_ && (
        <Modal titre="Importer un lot d'appels" sousTitre="CSV du standard téléphonique" icone={FileUp} couleur="cyan" taille="xl" onFermer={() => setImport(null)} modifie={!!import_.texte && !import_.rapport}
          pied={<BoutonPrincipal icone={FileUp} onClick={importer} disabled={enCours || !import_.texte.trim()}>Importer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Champ label="Lignes à importer" requis aide="Une ligne par appel : poste;numéro;date-heure ISO;durée en secondes;référence (ex. 1301;+33123456789;2026-12-03T08:15:00;125;pbx-1)">
              <ZoneTexte rows={8} className="font-mono text-xs" value={import_.texte} onChange={(e) => setImport({ ...import_, texte: e.target.value, rapport: null })} placeholder="1301;+33123456789;2026-12-03T08:15:00;125;pbx-1" />
            </Champ>
            {import_.rapport && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm ring-1 ring-slate-200" role="status">
                <b className="font-display text-nuit">Rapport d'import</b>
                <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">
                  <li>Reçus : <b>{nombre(import_.rapport.recus)}</b></li>
                  <li>Enregistrés : <b>{nombre(import_.rapport.enregistres)}</b></li>
                  <li>Doublons ignorés : <b>{nombre(import_.rapport.doublons)}</b></li>
                  <li>Imputés sur un séjour : <b>{nombre(import_.rapport.imputes)}</b></li>
                  <li className="sm:col-span-2">Montant imputé : <b>{fcfa(import_.rapport.montant_impute)}</b></li>
                </ul>
                {import_.rapport.ignorees?.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-amber-800">{import_.rapport.ignorees.slice(0, 8).map((x) => <li key={x}>{x}</li>)}</ul>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Postes
function Postes({ ecriture, chambres }) {
  const [lignes, setLignes] = useState(null);
  const [form, setForm] = useState(null);
  const [idEdit, setIdEdit] = useState(null);
  const [sale, setSale] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const r = await get("/telephonie/postes");
    setLignes(r);
    return r.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const ouvrir = (p) => { setIdEdit(p?.id || null); setForm(p ? { numero: p.numero, libelle: p.libelle, chambre_id: p.chambre_id || "", actif: p.actif } : { numero: "", libelle: "", chambre_id: "", actif: true }); setSale(false); };
  const champ = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSale(true); };
  const enregistrer = async () => {
    setEnCours(true);
    const corps = { numero: form.numero.trim(), libelle: form.libelle.trim(), chambre_id: form.chambre_id ? Number(form.chambre_id) : null, actif: form.actif };
    try {
      await avecAvis("Enregistrement du poste en cours…", () => (idEdit ? put(`/telephonie/postes/${idEdit}`, corps) : post("/telephonie/postes", corps)), "Poste enregistré.");
      setForm(null);
      await charger();
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(false); }
  };
  const supprimer = (p) => {
    if (!window.confirm(`Supprimer le poste ${p.numero} (${p.libelle}) ? Les appels déjà enregistrés sont conservés.`)) return;
    avecAvis("Suppression du poste en cours…", () => del(`/telephonie/postes/${p.id}`), "Poste supprimé.").then(charger).catch(() => {});
  };

  const colonnes = [
    { cle: "numero", titre: "Poste" },
    { cle: "libelle", titre: "Libellé" },
    { cle: "chambre", titre: "Chambre" },
    { cle: "actif", titre: "Actif", valeur: (p) => (p.actif ? "Oui" : "Non"), rendu: (p) => (p.actif ? "Oui" : "Non") },
    { cle: "actions", titre: "Actions", actions: true, rendu: (p) => ecriture && (
      <span className="inline-flex gap-1">
        <BoutonIcone icone={Pencil} couleur="bleu" titre="Modifier" onClick={() => ouvrir(p)} />
        <BoutonIcone icone={Trash2} couleur="rouge" titre="Supprimer" onClick={() => supprimer(p)} />
      </span>) },
  ];

  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-2">
        <BoutonActualiser onActualiser={charger} libelle="Postes" resultat={(n) => `Postes relus : ${n} poste(s).`} />
        {ecriture && <BoutonPrincipal icone={Plus} onClick={() => ouvrir(null)}>Nouveau poste</BoutonPrincipal>}
      </div>
      <DataTable colonnes={colonnes} lignes={lignes || []} vide={lignes ? "Aucun poste dans l'annuaire." : "Chargement…"} />

      {form && (
        <Modal titre={idEdit ? "Modifier le poste" : "Nouveau poste"} sousTitre="Annuaire téléphonique" icone={Phone} couleur="cyan" onFermer={() => setForm(null)} modifie={sale}
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || !form.numero.trim() || form.libelle.trim().length < 2}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Grille>
              <Champ label="Numéro du poste" requis aide="Chiffres, * et # seulement"><Entree icone={Hash} maxLength={10} value={form.numero} onChange={champ("numero")} /></Champ>
              <Champ label="Libellé" requis aide="Exemple : Réception, Restaurant"><Entree icone={Pencil} maxLength={60} value={form.libelle} onChange={champ("libelle")} /></Champ>
            </Grille>
            <Champ label="Chambre" aide="Vide pour un poste de service : ses appels ne sont pas imputés">
              <Liste icone={BedDouble} vide="Aucune chambre (poste de service)" value={form.chambre_id} onChange={champ("chambre_id")}
                options={chambres.map((c) => ({ valeur: c.id, libelle: `Chambre ${c.numero}` }))} />
            </Champ>
            <Interrupteur checked={form.actif} onChange={(v) => { setForm({ ...form, actif: v }); setSale(true); }} label="Poste actif" />
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Tarifs des appels
function Tarifs({ direction }) {
  const [tarifs, setTarifs] = useState(null);   // { categorie: { prix_minute, franchise } } tel que saisi
  const [sale, setSale] = useState({});          // catégories modifiées, pas encore enregistrées
  const [enCours, setEnCours] = useState("");

  const charger = useCallback(async () => {
    const r = await get("/telephonie/tarifs");
    setTarifs(r.tarifs);
    setSale({});
    return Object.keys(r.tarifs).length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const champ = (cat, k) => (e) => { setTarifs({ ...tarifs, [cat]: { ...tarifs[cat], [k]: e.target.value } }); setSale({ ...sale, [cat]: true }); };
  const enregistrer = async (cat) => {
    setEnCours(cat);
    try {
      await avecAvis(`Enregistrement du tarif « ${CATEGORIES[cat]} » en cours…`, () => put(`/telephonie/tarifs/${cat}`, { prix_minute: Number(tarifs[cat].prix_minute) || 0, franchise: Number(tarifs[cat].franchise) || 0 }), `Tarif « ${CATEGORIES[cat]} » enregistré.`);
      setSale((s) => ({ ...s, [cat]: false }));
    } catch { /* déjà signalé par le toast */ } finally { setEnCours(""); }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">Prix de la minute entamée, avec une franchise (appel gratuit en dessous). {direction ? "Seule la direction modifie ces tarifs." : "Lecture seule : seule la direction modifie ces tarifs."}</p>
        <BoutonActualiser onActualiser={charger} libelle="Tarifs" resultat="Tarifs relus." />
      </div>
      {!tarifs ? <p className="text-sm text-slate-500">Chargement…</p> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Object.entries(CATEGORIES).map(([cat, libelle]) => (
            <div key={cat} className="rounded-xl border bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center gap-2"><PhoneCall className="h-4 w-4 text-sky-600" /><b className="font-display text-nuit">{libelle}</b>
                {sale[cat] && <span className="ml-auto text-[11px] font-medium text-amber-700">Modifié, non enregistré</span>}</div>
              <Grille>
                <Champ label="Prix par minute (FCFA)"><Entree type="number" min={0} step={5} value={tarifs[cat]?.prix_minute ?? 0} onChange={champ(cat, "prix_minute")} readOnly={!direction} disabled={!direction} /></Champ>
                <Champ label="Franchise (secondes)"><Entree icone={Timer} type="number" min={0} max={300} value={tarifs[cat]?.franchise ?? 0} onChange={champ(cat, "franchise")} readOnly={!direction} disabled={!direction} /></Champ>
              </Grille>
              {direction && <div className="mt-3 flex justify-end"><BoutonPrincipal icone={Save} onClick={() => enregistrer(cat)} disabled={!sale[cat] || enCours === cat}>Enregistrer</BoutonPrincipal></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
