// Restauration et room service (module « restauration ») : onglets « Commandes » (prise de commande et suivi), « Cuisine » (commandes en cours en cartes,
// rafraîchies toutes les 20 s), « Carte » (plats par catégorie) et « Résumé du jour ». Une seule fenêtre pour créer ET modifier un plat ; une seule
// fenêtre pour prendre une commande. Toute actualisation demandée par l'utilisateur affiche un toast « en cours » puis le résultat (règle 17).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, BedDouble, BookOpen, Ban, BellRing, CheckCircle2, ChefHat, Clock, Flame, Hash, Minus, Pencil, Plus, Printer, Save, StickyNote, Trash2, UtensilsCrossed, Wallet } from "lucide-react";
import { toast } from "sonner";
import { del, get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, depuis, dateFr, fcfa, heureLocale } from "../../lib/format";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import Modal from "../../components/Modal";
import Chargement from "../../components/Chargement";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Vide from "../../components/Vide";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../../components/Champs";

// États d'une commande (texte + pictogramme + couleur, jamais la couleur seule)
const STATUT_COMMANDE = {
  nouvelle: { libelle: "Nouvelle", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "Clock" },
  en_preparation: { libelle: "En préparation", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Loader" },
  prete: { libelle: "Prête", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "Sparkles" },
  servie: { libelle: "Servie", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annulee: { libelle: "Annulée", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};
const TYPES = [{ valeur: "room_service", libelle: "Room service" }, { valeur: "salle", libelle: "Sur place" }, { valeur: "emporter", libelle: "À emporter" }];
// Étape suivante de la cuisine selon l'état actuel : action serveur, pictogramme, infobulle
const AVANCE = {
  nouvelle: { action: "preparer", icone: Flame, titre: "Lancer la préparation", couleur: "orange", enCours: "Mise en préparation…", ok: "Commande en préparation." },
  en_preparation: { action: "prete", icone: BellRing, titre: "Marquer prête", couleur: "bleu", enCours: "Marquage « prête » en cours…", ok: "Commande prête à servir." },
  prete: { action: "servir", icone: CheckCircle2, titre: "Marquer servie", couleur: "vert", enCours: "Service en cours…", ok: "Commande servie." },
};

// ------------------------------------------------------------------ actions communes (avancer / annuler une commande)
function useActions(recharger) {
  const avancer = (c) => { const a = AVANCE[c.statut]; return a && avecAvis(a.enCours, () => post(`/restauration/commandes/${c.id}/${a.action}`), a.ok).then(recharger).catch(() => {}); };
  const annuler = (c) => window.confirm(`Annuler la commande n° ${c.numero} ?`) && avecAvis("Annulation en cours…", () => post(`/restauration/commandes/${c.id}/annuler`), "Commande annulée.").then(recharger).catch(() => {});
  return { avancer, annuler };
}

// Boutons d'une commande selon son état (pictogrammes avec infobulle)
function BoutonsCommande({ c, peutEcrire, actions }) {
  if (!peutEcrire) return null;
  const a = AVANCE[c.statut];
  return (
    <span className="inline-flex gap-1">
      {a && <BoutonIcone icone={a.icone} titre={a.titre} couleur={a.couleur} onClick={() => actions.avancer(c)} />}
      {["nouvelle", "en_preparation", "prete"].includes(c.statut) && <BoutonIcone icone={Ban} titre="Annuler la commande" couleur="rouge" onClick={() => actions.annuler(c)} />}
    </span>
  );
}

// Détail des lignes d'une commande en texte court
const detailLignes = (c) => (c.lignes || []).map((l) => `${l.quantite} × ${l.nom}`).join(", ");

// ------------------------------------------------------------------ fenêtre « Nouvelle commande »
function FormCommande({ plats, categories, onFermer, onEnregistre }) {
  const [sejours, setSejours] = useState(null);
  const [f, setF] = useState({ type: "room_service", reservation_id: "", table: "", mode_paiement: "chambre", heure_souhaitee: "", notes: "" });
  const [qte, setQte] = useState({});       // { plat_id: { q, remarque } }
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));

  // Séjours en cours (clients actuellement dans l'hôtel) : chambre + code client seulement
  useEffect(() => { get("/reservations", { statut: "arrivee" }).then(setSejours).catch((e) => { toast.error(e.message); setSejours([]); }); }, []);

  const disponibles = plats.filter((p) => p.disponible);
  const choisis = disponibles.filter((p) => (qte[p.id]?.q || 0) > 0);
  const total = choisis.reduce((s, p) => s + p.prix * qte[p.id].q, 0);
  const roomService = f.type === "room_service";
  const sansSejour = !f.reservation_id;
  // Le room service et l'imputation sur la chambre exigent un séjour en cours
  const valide = choisis.length > 0 && (!roomService || !sansSejour) && (f.mode_paiement !== "chambre" || !sansSejour);

  const pas = (p, d) => setQte((x) => ({ ...x, [p.id]: { q: Math.max(0, Math.min(50, (x[p.id]?.q || 0) + d)), remarque: x[p.id]?.remarque || "" } }));
  const remarque = (p, t) => setQte((x) => ({ ...x, [p.id]: { q: x[p.id]?.q || 0, remarque: t } }));

  const creer = () => avecAvis("Enregistrement de la commande en cours…", () => post("/restauration/commandes", {
    type: f.type, reservation_id: f.reservation_id ? Number(f.reservation_id) : null, table: f.table, mode_paiement: f.mode_paiement,
    heure_souhaitee: f.heure_souhaitee, notes: f.notes,
    lignes: choisis.map((p) => ({ plat_id: p.id, quantite: qte[p.id].q, remarque: qte[p.id].remarque || "" })),
  }), (c) => `Commande n° ${c?.numero ?? ""} enregistrée (${fcfa(total)}).`).then(onEnregistre).catch(() => {});

  const parCategorie = Object.keys(categories).map((k) => ({ cle: k, libelle: categories[k], plats: disponibles.filter((p) => p.categorie === k) })).filter((g) => g.plats.length);

  return (
    <Modal titre="Nouvelle commande" sousTitre="Room service, sur place ou à emporter" icone={UtensilsCrossed} couleur="orange" taille="xl" onFermer={onFermer} modifie
      pied={<div className="flex w-full items-center justify-between gap-3"><span className="text-sm text-slate-600">Total : <b className="text-lg text-nuit">{fcfa(total)}</b></span>
        <BoutonPrincipal icone={Save} onClick={creer} disabled={!valide}>Enregistrer la commande</BoutonPrincipal></div>}>
      <Section titre="Type et séjour" icone={BedDouble} couleur="brand">
        <Grille>
          <Champ label="Type de commande" requis><Liste options={TYPES} value={f.type} onChange={(e) => maj("type", e.target.value)} /></Champ>
          <Champ label="Séjour en cours" requis={roomService} aide={roomService ? "Obligatoire pour le room service." : "Facultatif (client de passage)."}>
            <Liste icone={BedDouble} vide={sejours ? "Aucun séjour sélectionné" : "Chargement…"} value={f.reservation_id}
              onChange={(e) => { maj("reservation_id", e.target.value); if (!e.target.value) maj("mode_paiement", "immediat"); }}
              options={(sejours || []).map((s) => ({ valeur: s.id, libelle: `Chambre ${s.chambre_numero} · ${s.client_code}` }))} />
          </Champ>
          {!roomService && <Champ label="Table"><Entree icone={Hash} value={f.table} onChange={(e) => maj("table", e.target.value)} placeholder="T4" maxLength={20} /></Champ>}
          <Champ label="Heure souhaitée" aide="Laisser vide pour « dès que possible »."><Entree icone={Clock} type="time" value={f.heure_souhaitee} onChange={(e) => maj("heure_souhaitee", e.target.value)} /></Champ>
        </Grille>
      </Section>
      <Section titre="Plats" icone={UtensilsCrossed} couleur="orange">
        {parCategorie.length === 0 ? <p className="text-sm text-slate-500">Aucun plat disponible : complétez d'abord la carte.</p> : parCategorie.map((g) => (
          <div key={g.cle} className="mb-3 last:mb-0">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.libelle}</h4>
            <ul className="divide-y rounded-lg bg-white ring-1 ring-slate-200">
              {g.plats.map((p) => {
                const q = qte[p.id]?.q || 0;
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1"><b className="text-sm text-nuit">{p.nom}</b><span className="ml-2 text-xs text-slate-500">{fcfa(p.prix)}</span></div>
                    {q > 0 && <input aria-label={`Remarque pour ${p.nom}`} placeholder="Remarque (sans piment…)" maxLength={120} value={qte[p.id]?.remarque || ""} onChange={(e) => remarque(p, e.target.value)}
                      className="h-9 w-48 rounded-lg border border-slate-300 px-2 text-xs" />}
                    <span className="inline-flex items-center gap-1">
                      <BoutonIcone icone={Minus} titre={`Retirer ${p.nom}`} onClick={() => pas(p, -1)} disabled={q === 0} />
                      <span className="w-7 text-center text-sm font-bold tabular-nums" aria-live="polite">{q}</span>
                      <BoutonIcone icone={Plus} titre={`Ajouter ${p.nom}`} couleur="vert" onClick={() => pas(p, 1)} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </Section>
      <Section titre="Règlement et notes" icone={Wallet} couleur="vert">
        <Grille>
          <Champ label="Mode de paiement" requis aide={sansSejour ? "Sans séjour en cours, le règlement se fait à la caisse." : "« Sur la chambre » ajoute la commande à la facture du séjour."}>
            <Liste value={f.mode_paiement} onChange={(e) => maj("mode_paiement", e.target.value)}
              options={[{ valeur: "chambre", libelle: "Sur la chambre (facture du séjour)" }, { valeur: "immediat", libelle: "Réglé immédiatement à la caisse" }]} />
          </Champ>
        </Grille>
        <div className="mt-3"><Champ label="Notes"><ZoneTexte rows={2} value={f.notes} onChange={(e) => maj("notes", e.target.value)} maxLength={300} /></Champ></div>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ fenêtre plat (création et modification)
function FormPlat({ plat, categories, onFermer, onEnregistre }) {
  const edition = !!plat?.id;
  const [f, setF] = useState({ nom: plat?.nom ?? "", categorie: plat?.categorie ?? Object.keys(categories)[0], prix: plat?.prix ?? 0,
    description: plat?.description ?? "", temps_prep: plat?.temps_prep ?? 15, disponible: plat?.disponible ?? true });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const nb = (k) => (e) => maj(k, e.target.value === "" ? 0 : Number(e.target.value));
  const enregistrer = () => avecAvis(edition ? "Enregistrement du plat en cours…" : "Ajout du plat en cours…",
    () => (edition ? put(`/restauration/carte/${plat.id}`, f) : post("/restauration/carte", f)), "Plat enregistré.").then(onEnregistre).catch(() => {});
  return (
    <Modal titre={edition ? "Modifier le plat" : "Nouveau plat"} sousTitre={edition ? plat.nom : "Carte du restaurant"} icone={UtensilsCrossed} couleur="orange" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={f.nom.trim().length < 2 || (edition && !modifie)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Plat" icone={BookOpen} couleur="orange">
        <Grille>
          <Champ label="Nom" requis><Entree value={f.nom} onChange={(e) => maj("nom", e.target.value)} maxLength={120} placeholder="Riz gras au poulet" /></Champ>
          <Champ label="Catégorie" requis><Liste options={Object.entries(categories).map(([valeur, libelle]) => ({ valeur, libelle }))} value={f.categorie} onChange={(e) => maj("categorie", e.target.value)} /></Champ>
          <Champ label="Prix TTC (FCFA)" requis><Entree icone={Wallet} type="number" min={0} value={f.prix} onChange={nb("prix")} /></Champ>
          <Champ label="Temps de préparation (min)"><Entree icone={Clock} type="number" min={0} max={240} value={f.temps_prep} onChange={nb("temps_prep")} /></Champ>
        </Grille>
        <div className="mt-3"><Champ label="Description"><ZoneTexte rows={2} value={f.description} onChange={(e) => maj("description", e.target.value)} maxLength={300} /></Champ></div>
        <div className="mt-3"><Interrupteur checked={f.disponible} onChange={(v) => maj("disponible", v)} label="Disponible à la commande" /></div>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ onglet « Commandes »
function Commandes({ peutEcrire, plats, categories }) {
  const [filtre, setFiltre] = useState("en_cours");   // en_cours | servie | toutes
  const [jour, setJour] = useState("");               // vide = tous les jours
  const [lignes, setLignes] = useState(null);
  const [nouvelle, setNouvelle] = useState(false);

  const charger = useCallback(async () => {
    const l = await get("/restauration/commandes", { statut: filtre === "toutes" ? "" : filtre, jour });
    setLignes(l);
    return l.length;
  }, [filtre, jour]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [charger]);
  const actions = useActions(() => charger().catch(() => {}));

  const colonnes = useMemo(() => [
    { cle: "numero", titre: "N°", type: "nombre", rendu: (c) => <b className="text-brand">{c.numero}</b> },
    { cle: "cree_le", titre: "Heure", type: "date", rendu: (c) => heureLocale(c.cree_le) },
    { cle: "type_libelle", titre: "Type", type: "texte" },
    { cle: "chambre", titre: "Chambre / Table", type: "texte", valeur: (c) => c.chambre || c.table || "", rendu: (c) => c.chambre ? `Chambre ${c.chambre}` : (c.table ? `Table ${c.table}` : "—") },
    { cle: "client", titre: "Client", type: "texte" },
    { cle: "detail", titre: "Commande", type: "texte", valeur: detailLignes, rendu: (c) => <span className="block max-w-xs truncate" title={detailLignes(c)}>{detailLignes(c)}</span> },
    { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (c) => fcfa(c.montant) },
    { cle: "mode_paiement", titre: "Règlement", type: "texte", valeur: (c) => (c.mode_paiement === "chambre" ? "Sur la chambre" : "Caisse") },
    { cle: "statut", titre: "État", type: "texte", valeur: (c) => STATUT_COMMANDE[c.statut]?.libelle || c.statut, rendu: (c) => <Etat table={STATUT_COMMANDE} valeur={c.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (c) => <BoutonsCommande c={c} peutEcrire={peutEcrire} actions={actions} /> },
  ], [peutEcrire]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-44"><Champ label="Afficher"><Liste value={filtre} onChange={(e) => setFiltre(e.target.value)}
          options={[{ valeur: "en_cours", libelle: "En cours" }, { valeur: "servie", libelle: "Servies" }, { valeur: "toutes", libelle: "Toutes" }]} /></Champ></div>
        <div className="w-44"><Champ label="Jour"><Entree type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></Champ></div>
        {jour && <BoutonPrincipal couleur="clair" onClick={() => setJour("")}>Tous les jours</BoutonPrincipal>}
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Commandes" onActualiser={charger} resultat={(n) => `Commandes actualisées : ${n} commande(s).`} />
          {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setNouvelle(true)}>Nouvelle commande</BoutonPrincipal>}
        </div>
      </div>
      {!lignes ? <Chargement /> : <DataTable colonnes={colonnes} lignes={lignes} vide="Aucune commande pour ces critères." />}
      {nouvelle && <FormCommande plats={plats} categories={categories} onFermer={() => setNouvelle(false)} onEnregistre={() => { setNouvelle(false); charger().catch(() => {}); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ onglet « Cuisine » (commandes en cours en cartes)
function Cuisine({ peutEcrire }) {
  const [lignes, setLignes] = useState(null);
  const charger = useCallback(async () => {
    const l = await get("/restauration/commandes", { statut: "en_cours" });
    // La plus ancienne d'abord : c'est celle qu'il faut sortir en premier
    setLignes([...l].sort((a, b) => String(a.cree_le).localeCompare(String(b.cree_le))));
    return l.length;
  }, []);
  // Rafraîchissement automatique toutes les 20 s (silencieux : l'utilisateur ne l'a pas demandé) ; le bouton Actualiser affiche ses toasts
  const ref = useRef(charger);
  ref.current = charger;
  useEffect(() => {
    ref.current().catch((e) => toast.error(e.message));
    const t = setInterval(() => ref.current().catch(() => {}), 20000);
    return () => clearInterval(t);
  }, []);
  const actions = useActions(() => charger().catch(() => {}));

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{lignes ? `${lignes.length} commande(s) en cours` : "Chargement…"} · mise à jour automatique toutes les 20 secondes</p>
        <BoutonActualiser libelle="Cuisine" onActualiser={charger} resultat={(n) => `Cuisine actualisée : ${n} commande(s) en cours.`} />
      </div>
      {!lignes ? <Chargement /> : lignes.length === 0 ? <Vide icone={ChefHat} titre="Aucune commande en cours" texte="Les nouvelles commandes apparaîtront ici." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lignes.map((c) => (
            <article key={c.id} className="rounded-xl border-t-4 border-amber-500 bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <header className="mb-2 flex flex-wrap items-center gap-2">
                <b className="font-display text-lg text-nuit">N° {c.numero}</b>
                <Etat table={STATUT_COMMANDE} valeur={c.statut} />
                <span className="ml-auto text-xs text-slate-500" title="Ancienneté de la commande"><Clock className="mr-1 inline h-3 w-3" />{depuis(c.cree_le)}</span>
              </header>
              <p className="mb-2 text-sm font-semibold text-slate-700">
                {c.type_libelle}{c.chambre ? ` · Chambre ${c.chambre}` : ""}{c.table ? ` · Table ${c.table}` : ""}
                {c.heure_souhaitee && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">pour {c.heure_souhaitee}</span>}
              </p>
              <ul className="mb-2 space-y-1 text-sm">
                {c.lignes.map((l, i) => (
                  <li key={i}><b>{l.quantite} ×</b> {l.nom}{l.remarque && <span className="ml-1 text-xs italic text-rose-700">— {l.remarque}</span>}</li>
                ))}
              </ul>
              {c.notes && <p className="mb-2 rounded bg-slate-50 px-2 py-1 text-xs text-slate-600"><StickyNote className="mr-1 inline h-3 w-3" />{c.notes}</p>}
              <footer className="flex items-center justify-between"><span className="text-xs text-slate-500">{fcfa(c.montant)}</span><BoutonsCommande c={c} peutEcrire={peutEcrire} actions={actions} /></footer>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ onglet « Carte »
function Carte({ peutEcrire, plats, categories, recharger }) {
  const [form, setForm] = useState(null); // null | {} (création) | plat (modification)

  // Bascule la disponibilité d'un plat (même PUT que la fenêtre de modification)
  const basculer = (p, v) => avecAvis("Mise à jour du plat en cours…", () => put(`/restauration/carte/${p.id}`, {
    nom: p.nom, categorie: p.categorie, prix: p.prix, description: p.description || "", temps_prep: p.temps_prep ?? 15, disponible: v,
  }), v ? `« ${p.nom} » est de nouveau disponible.` : `« ${p.nom} » est indisponible.`).then(recharger).catch(() => {});

  const supprimer = (p) => window.confirm(`Supprimer « ${p.nom} » de la carte ?`) && avecAvis("Suppression en cours…", () => del(`/restauration/carte/${p.id}`),
    (r) => (r?.indisponible ? `« ${p.nom} » a déjà été commandé : il est rendu indisponible (l'historique est conservé).` : `« ${p.nom} » supprimé de la carte.`)).then(recharger).catch(() => {});

  const groupes = Object.keys(categories).map((k) => ({ cle: k, libelle: categories[k], plats: plats.filter((p) => p.categorie === k) })).filter((g) => g.plats.length);
  return (
    <div>
      <div className="mb-3 flex justify-end gap-2">
        <BoutonActualiser libelle="Carte" onActualiser={async () => { await recharger(); return plats.length; }} resultat={() => "Carte actualisée."} />
        {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setForm({})}>Nouveau plat</BoutonPrincipal>}
      </div>
      {groupes.length === 0 ? <Vide icone={BookOpen} titre="La carte est vide" texte="Ajoutez les premiers plats pour pouvoir prendre des commandes." /> : groupes.map((g) => (
        <section key={g.cle} className="mb-4">
          <h3 className="mb-1 font-display text-sm font-semibold uppercase tracking-wide text-nuit">{g.libelle}</h3>
          <ul className="divide-y rounded-xl border bg-white">
            {g.plats.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <b className={`text-sm ${p.disponible ? "text-nuit" : "text-slate-400 line-through"}`}>{p.nom}</b>
                  {p.description && <p className="truncate text-xs text-slate-500">{p.description}</p>}
                </div>
                <span className="text-xs text-slate-500"><Clock className="mr-1 inline h-3 w-3" />{p.temps_prep} min</span>
                <b className="w-28 text-right text-sm tabular-nums">{fcfa(p.prix)}</b>
                {peutEcrire ? (
                  <>
                    <Interrupteur checked={p.disponible} onChange={(v) => basculer(p, v)} label={p.disponible ? "Disponible" : "Indisponible"} />
                    <BoutonIcone icone={Pencil} titre="Modifier le plat" couleur="bleu" onClick={() => setForm(p)} />
                    <BoutonIcone icone={Trash2} titre="Supprimer le plat" couleur="rouge" onClick={() => supprimer(p)} />
                  </>
                ) : <span className="text-xs font-medium text-slate-600">{p.disponible ? "Disponible" : "Indisponible"}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {form && <FormPlat key={form.id || "nouveau"} plat={form.id ? form : null} categories={categories} onFermer={() => setForm(null)} onEnregistre={() => { setForm(null); recharger().catch(() => {}); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ onglet « Résumé du jour »
function Resume() {
  const [jour, setJour] = useState(aujourdhui());
  const [r, setR] = useState(null);
  const charger = useCallback(async () => { const x = await get("/restauration/resume", { jour }); setR(x); return x.commandes; }, [jour]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [charger]);

  return (
    <div id="resume-restauration">
      <div className="mb-3 flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-44"><Champ label="Jour"><Entree type="date" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} /></Champ></div>
        <div className="ml-auto flex gap-2">
          <BoutonActualiser libelle="Résumé" onActualiser={charger} resultat={(n) => `Résumé actualisé : ${n} commande(s) servie(s).`} />
          <BoutonPrincipal icone={Printer} couleur="clair" onClick={() => window.print()}>Imprimer</BoutonPrincipal>
        </div>
      </div>
      <h2 className="mb-2 hidden font-display text-lg font-bold text-nuit print:block">Restauration — résumé du {dateFr(jour)}</h2>
      {!r ? <Chargement /> : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Indicateur icone={Wallet} libelle="Ventes du jour" valeur={fcfa(r.total)} detail="Commandes servies" couleur="vert" />
            <Indicateur icone={UtensilsCrossed} libelle="Commandes servies" valeur={r.commandes} couleur="bleu" />
            <Indicateur icone={Flame} libelle="En cours" valeur={r.en_cours} detail="Toutes dates confondues" couleur="orange" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <div><h3 className="mb-1 font-display text-sm font-semibold text-nuit">Par catégorie</h3>
              <DataTable sansDefilement compact vide="Aucune vente ce jour." lignes={r.par_categorie} cleLigne="categorie" colonnes={[
                { cle: "categorie", titre: "Catégorie", type: "texte" }, { cle: "total", titre: "Total", type: "montant", total: true, rendu: (x) => fcfa(x.total) }]} /></div>
            <div><h3 className="mb-1 font-display text-sm font-semibold text-nuit">Par type de commande</h3>
              <DataTable sansDefilement compact vide="Aucune vente ce jour." lignes={r.par_type} cleLigne="type" colonnes={[
                { cle: "type", titre: "Type", type: "texte" }, { cle: "total", titre: "Total", type: "montant", total: true, rendu: (x) => fcfa(x.total) }]} /></div>
            <div><h3 className="mb-1 font-display text-sm font-semibold text-nuit">Plats les plus vendus</h3>
              <DataTable sansDefilement compact vide="Aucune vente ce jour." lignes={r.plats_populaires} cleLigne="plat" colonnes={[
                { cle: "plat", titre: "Plat", type: "texte" }, { cle: "quantite", titre: "Quantité", type: "nombre" }]} /></div>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ page
export default function Restauration() {
  const { peut } = useAuth();
  const peutEcrire = peut("restauration", true);
  const [onglet, setOnglet] = useState("commandes");
  const [carte, setCarte] = useState(null); // { categories, plats }

  // La carte sert à la prise de commande ET à l'onglet « Carte » : une seule lecture partagée
  const chargerCarte = useCallback(async () => { const c = await get("/restauration/carte"); setCarte(c); return c.plats.length; }, []);
  useEffect(() => { chargerCarte().catch((e) => toast.error(e.message)); }, [chargerCarte]);

  const Onglet = ({ cle, libelle, icone: Icone }) => (
    <button type="button" onClick={() => setOnglet(cle)} aria-pressed={onglet === cle}
      className={`inline-flex min-h-[40px] items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold ${onglet === cle ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
      <Icone className="h-4 w-4" />{libelle}
    </button>
  );

  return (
    <div>
      <PageEntete icone={UtensilsCrossed} couleur="orange" titre="Restauration" description="Carte, commandes, room service et ventes du jour" />
      <div className="mb-3 flex flex-wrap border-b border-slate-200 print:hidden">
        <Onglet cle="commandes" libelle="Commandes" icone={UtensilsCrossed} />
        <Onglet cle="cuisine" libelle="Cuisine" icone={ChefHat} />
        <Onglet cle="carte" libelle="Carte" icone={BookOpen} />
        <Onglet cle="resume" libelle="Résumé du jour" icone={BarChart3} />
      </div>
      {!carte ? <Chargement /> : (
        <>
          {onglet === "commandes" && <Commandes peutEcrire={peutEcrire} plats={carte.plats} categories={carte.categories} />}
          {onglet === "cuisine" && <Cuisine peutEcrire={peutEcrire} />}
          {onglet === "carte" && <Carte peutEcrire={peutEcrire} plats={carte.plats} categories={carte.categories} recharger={chargerCarte} />}
          {onglet === "resume" && <Resume />}
        </>
      )}
    </div>
  );
}
