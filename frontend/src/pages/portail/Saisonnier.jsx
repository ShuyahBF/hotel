// Tarifs saisonniers (lot 14) : règles de saison (majoration, remise ou prix fixe), calendrier des prix d'une chambre et simulateur de séjour.
// Les réservations déjà faites gardent leur prix : seules les NOUVELLES réservations utilisent ces règles.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarRange, Calculator, Pencil, Plus, Save, Trash2, AlertTriangle, Info } from "lucide-react";
import { get, post, put, del } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, ajouterJours, dateFr, fcfa, nuitsEntre, pourcent } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import Modal from "../../components/Modal";
import DataTable from "../../components/DataTable";
import { Champ, Entree, Grille, Interrupteur, Liste } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";

const NOMS_JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

// Formulaire vide d'une règle
const REGLE_VIDE = { nom: "", couleur: "#F59E0B", annuel: true, debut: "", fin: "", mode: "pourcentage", valeur: 20, jours_semaine: [], types: [], categories: [], chambre_ids: [], sejour_min: 0, priorite: 0, actif: true };

// Bascule la présence d'une valeur dans une liste (cases à cocher)
const basculer = (liste, v) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v]);

export default function Saisonnier() {
  const { peut } = useAuth();
  const ecriture = peut("saisonnier", true);
  const [onglet, setOnglet] = useState("saisons");
  const [regles, setRegles] = useState(null);
  const [categories, setCategories] = useState([]);
  const [chambres, setChambres] = useState([]);
  const [form, setForm] = useState(null);
  const [idEdit, setIdEdit] = useState(null);
  const [enCours, setEnCours] = useState(false);

  // Charge les règles et les chambres
  const charger = useCallback(async () => {
    const [r, c] = await Promise.all([get("/tarifs/regles"), get("/chambres")]);
    setRegles(r.regles || []);
    setCategories(r.categories || []);
    setChambres(Array.isArray(c) ? c : c.items || []);
    return (r.regles || []).length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const ouvrir = (r) => { setIdEdit(r?.id || null); setForm(r ? { ...REGLE_VIDE, ...r } : { ...REGLE_VIDE }); };
  const champ = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Enregistre (création ou modification) la règle
  const enregistrer = async () => {
    setEnCours(true);
    const corps = { ...form, valeur: Number(form.valeur) || 0, sejour_min: Number(form.sejour_min) || 0, priorite: Number(form.priorite) || 0 };
    delete corps.id; delete corps.cree_le; delete corps.cree_par_id;
    try {
      await avecAvis("Enregistrement de la règle en cours…", () => (idEdit ? put(`/tarifs/regles/${idEdit}`, corps) : post("/tarifs/regles", corps)), "Règle enregistrée.");
      setForm(null);
      await charger();
    } catch { /* déjà signalé */ } finally { setEnCours(false); }
  };

  // Active / désactive une règle depuis la ligne
  const activer = (r) => avecAvis("Mise à jour en cours…", () => put(`/tarifs/regles/${r.id}`, { ...r, actif: !r.actif }), r.actif ? "Règle désactivée." : "Règle activée.").then(charger).catch(() => {});
  // Suppression après confirmation
  const supprimer = (r) => {
    if (!window.confirm(`Supprimer la règle « ${r.nom} » ? Les réservations existantes ne changent pas.`)) return;
    avecAvis("Suppression en cours…", () => del(`/tarifs/regles/${r.id}`), "Règle supprimée.").then(charger).catch(() => {});
  };

  const colonnes = [
    { cle: "nom", titre: "Saison", rendu: (r) => <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: r.couleur }} />{r.nom}</span> },
    { cle: "debut", titre: "Période", valeur: (r) => r.debut, rendu: (r) => (r.annuel ? `${r.debut.split("-").reverse().join("/")} → ${r.fin.split("-").reverse().join("/")} (chaque année)` : `${dateFr(r.debut)} → ${dateFr(r.fin)}`) },
    { cle: "valeur", titre: "Effet", type: "nombre", rendu: (r) => (r.mode === "fixe" ? `${fcfa(r.valeur)} / nuit` : `${r.valeur > 0 ? "+" : ""}${pourcent(r.valeur)}`) },
    { cle: "sejour_min", titre: "Séjour min.", type: "nombre", rendu: (r) => (r.sejour_min ? `${r.sejour_min} nuit(s)` : "—") },
    { cle: "priorite", titre: "Priorité", type: "nombre" },
    { cle: "actif", titre: "Active", valeur: (r) => (r.actif ? "Oui" : "Non"), rendu: (r) => (
      <span onClick={(e) => e.stopPropagation()}><Interrupteur checked={r.actif} onChange={() => ecriture && activer(r)} label={r.actif ? "Oui" : "Non"} /></span>
    ) },
    { cle: "actions", titre: "Actions", actions: true, rendu: (r) => ecriture && (
      <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
        <BoutonIcone icone={Pencil} couleur="bleu" titre="Modifier" onClick={() => ouvrir(r)} />
        <BoutonIcone icone={Trash2} couleur="rouge" titre="Supprimer" onClick={() => supprimer(r)} />
      </span>
    ) },
  ];

  return (
    <div>
      <PageEntete icone={CalendarRange} couleur="orange" titre="Tarifs Saisonniers" description="Majorations, remises et prix fixes selon la période, le jour, le type ou la chambre.">
        <BoutonActualiser onActualiser={charger} libelle="Saisons" resultat={(n) => `Saisons relues : ${n} règle(s).`} />
        {ecriture && onglet === "saisons" && <BoutonPrincipal icone={Plus} onClick={() => ouvrir(null)}>Nouvelle saison</BoutonPrincipal>}
      </PageEntete>

      <div className="mb-3 flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Les réservations existantes ne changent jamais de prix. Une seule règle s'applique par nuit : la plus prioritaire.</span>
      </div>

      {/* Onglets */}
      <div className="mb-4 flex gap-1 border-b">
        {[["saisons", "Saisons"], ["calendrier", "Calendrier"], ["simulateur", "Simulateur"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setOnglet(k)} className={`px-4 py-2 text-sm font-semibold ${onglet === k ? "border-b-2 border-brand text-brand" : "text-slate-500 hover:text-slate-800"}`}>{l}</button>
        ))}
      </div>

      {onglet === "saisons" && <DataTable colonnes={colonnes} lignes={regles || []} vide={regles ? "Aucune saison définie : le prix de base s'applique toute l'année." : "Chargement…"} onLigne={ecriture ? ouvrir : undefined} />}
      {onglet === "calendrier" && <Calendrier chambres={chambres} />}
      {onglet === "simulateur" && <Simulateur chambres={chambres} />}

      {form && (
        <Modal titre={idEdit ? "Modifier la saison" : "Nouvelle saison"} sousTitre="Tarifs saisonniers" icone={CalendarRange} couleur="orange" taille="xl" onFermer={() => setForm(null)} modifie
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || form.nom.trim().length < 2 || !form.debut || !form.fin}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Grille>
              <Champ label="Nom" requis><Entree maxLength={80} value={form.nom} onChange={champ("nom")} /></Champ>
              <Champ label="Couleur"><Entree type="color" value={form.couleur} onChange={champ("couleur")} /></Champ>
            </Grille>
            <Interrupteur checked={form.annuel} onChange={(v) => setForm((f) => ({ ...f, annuel: v, debut: "", fin: "" }))} label="Se répète chaque année" aide="Dates au format jour/mois ; peut chevaucher le nouvel an." />
            <Grille>
              <Champ label="Début" requis aide={form.annuel ? "Format MM-JJ, ex. 12-20" : "Format AAAA-MM-JJ"}>
                {form.annuel ? <Entree maxLength={5} placeholder="MM-JJ" value={form.debut} onChange={champ("debut")} /> : <Entree type="date" value={form.debut} onChange={champ("debut")} />}
              </Champ>
              <Champ label="Fin" requis aide={form.annuel ? "Format MM-JJ, ex. 01-05" : "Format AAAA-MM-JJ"}>
                {form.annuel ? <Entree maxLength={5} placeholder="MM-JJ" value={form.fin} onChange={champ("fin")} /> : <Entree type="date" value={form.fin} onChange={champ("fin")} />}
              </Champ>
              <Champ label="Effet" requis><Liste value={form.mode} onChange={champ("mode")} options={[{ valeur: "pourcentage", libelle: "Pourcentage (+ majoration, − remise)" }, { valeur: "fixe", libelle: "Prix fixe par nuit (FCFA)" }]} /></Champ>
              <Champ label={form.mode === "fixe" ? "Prix de la nuit (FCFA)" : "Pourcentage"} requis><Entree type="number" value={form.valeur} onChange={champ("valeur")} /></Champ>
              <Champ label="Séjour minimum (nuits)" aide="0 = aucun"><Entree type="number" min={0} max={60} value={form.sejour_min} onChange={champ("sejour_min")} /></Champ>
              <Champ label="Priorité" aide="La plus haute l'emporte en cas de chevauchement"><Entree type="number" min={0} max={100} value={form.priorite} onChange={champ("priorite")} /></Champ>
            </Grille>
            <Champ label="Jours de la semaine" aide="Aucun coché = tous les jours">
              <div className="flex flex-wrap gap-2">{NOMS_JOURS.map((j, i) => (
                <label key={j} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.jours_semaine.includes(i)} onChange={() => setForm((f) => ({ ...f, jours_semaine: basculer(f.jours_semaine, i) }))} />{j}</label>
              ))}</div>
            </Champ>
            <Champ label="Types" aide="Aucun coché = tous">
              <div className="flex gap-3">{["chambre", "appartement"].map((t) => (
                <label key={t} className="flex items-center gap-1 text-sm capitalize"><input type="checkbox" checked={form.types.includes(t)} onChange={() => setForm((f) => ({ ...f, types: basculer(f.types, t) }))} />{t}</label>
              ))}</div>
            </Champ>
            {categories.length > 0 && (
              <Champ label="Catégories" aide="Aucune cochée = toutes">
                <div className="flex flex-wrap gap-3">{categories.map((c) => (
                  <label key={c} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.categories.includes(c)} onChange={() => setForm((f) => ({ ...f, categories: basculer(f.categories, c) }))} />{c}</label>
                ))}</div>
              </Champ>
            )}
            <Champ label="Chambres précises" aide="Aucune cochée = toutes">
              <div className="flex max-h-32 flex-wrap gap-3 overflow-y-auto">{chambres.map((c) => (
                <label key={c.id} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.chambre_ids.includes(c.id)} onChange={() => setForm((f) => ({ ...f, chambre_ids: basculer(f.chambre_ids, c.id) }))} />{c.numero}</label>
              ))}</div>
            </Champ>
            <Interrupteur checked={form.actif} onChange={(v) => setForm((f) => ({ ...f, actif: v }))} label="Règle active" />
          </div>
        </Modal>
      )}
    </div>
  );
}

// Calendrier des prix : une chambre, 60 jours à partir d'une date, avec le nom de la règle appliquée
function Calendrier({ chambres }) {
  const [cid, setCid] = useState("");
  const [du, setDu] = useState(aujourdhui());
  const [rep, setRep] = useState(null);
  const au = ajouterJours(du, 59);
  const lire = useCallback(async () => {
    const r = await get("/tarifs/calendrier", { chambre_id: cid, du, au });
    setRep(r);
    return r.jours.length;
  }, [cid, du, au]);
  // Légende : règles distinctes présentes dans la période
  const legende = useMemo(() => {
    const m = new Map();
    (rep?.jours || []).forEach((j) => j.regle && m.set(j.regle, j.couleur));
    return [...m.entries()];
  }, [rep]);
  return (
    <div>
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Champ label="Chambre"><Liste vide="Choisir…" value={cid} onChange={(e) => { setCid(e.target.value); setRep(null); }} options={chambres.map((c) => ({ valeur: c.id, libelle: `${c.numero} — ${fcfa(c.tarif_nuit)}` }))} /></Champ>
        <Champ label="À partir du"><Entree type="date" value={du} onChange={(e) => { setDu(e.target.value); setRep(null); }} /></Champ>
        <div className="flex items-end gap-2">
          <BoutonPrincipal icone={CalendarRange} disabled={!cid} onClick={() => avecAvis("Calcul du calendrier en cours…", lire, (n) => `Calendrier calculé : ${n} jours.`).catch(() => {})}>Afficher</BoutonPrincipal>
          <BoutonActualiser onActualiser={lire} libelle="Calendrier" resultat={(n) => `Calendrier relu : ${n} jours.`} />
        </div>
      </div>
      {rep && (
        <>
          <p className="mb-2 text-sm text-slate-600">Chambre {rep.chambre} — prix de base {fcfa(rep.tarif_base)}</p>
          <div className="mb-3 flex flex-wrap gap-3 text-xs">{legende.map(([n, c]) => <span key={n} className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-full" style={{ background: c }} />{n}</span>)}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {rep.jours.map((j) => (
              <div key={j.date} className="rounded-lg border p-2 text-xs" style={j.couleur ? { borderColor: j.couleur, background: `${j.couleur}1A` } : undefined}>
                <div className="font-semibold">{j.jour.slice(0, 3)} {dateFr(j.date)}</div>
                <div className="text-sm font-bold">{fcfa(j.prix)}</div>
                <div className="truncate text-slate-600">{j.regle || "Prix de base"}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Simulateur : total d'un séjour avec les saisons, comparé au prix de base
function Simulateur({ chambres }) {
  const [f, setF] = useState({ cid: "", arrivee: aujourdhui(), depart: ajouterJours(aujourdhui(), 3), type: "nuit" });
  const [rep, setRep] = useState(null);
  const lancer = async () => {
    const r = await get("/tarifs/simuler", { chambre_id: f.cid, arrivee: f.arrivee, depart: f.depart, type_sejour: f.type });
    setRep(r);
    return r;
  };
  return (
    <div>
      <div className="mb-3 grid gap-2 sm:grid-cols-4">
        <Champ label="Chambre" requis><Liste vide="Choisir…" value={f.cid} onChange={(e) => setF({ ...f, cid: e.target.value })} options={chambres.map((c) => ({ valeur: c.id, libelle: c.numero }))} /></Champ>
        <Champ label="Arrivée" requis><Entree type="date" value={f.arrivee} onChange={(e) => setF({ ...f, arrivee: e.target.value })} /></Champ>
        <Champ label="Départ" requis><Entree type="date" value={f.depart} onChange={(e) => setF({ ...f, depart: e.target.value })} /></Champ>
        <Champ label="Type de séjour"><Liste value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={[{ valeur: "nuit", libelle: "À la nuit" }, { valeur: "semaine", libelle: "À la semaine" }, { valeur: "mois", libelle: "Au mois" }]} /></Champ>
      </div>
      <div className="mb-3 flex gap-2">
        <BoutonPrincipal icone={Calculator} disabled={!f.cid} onClick={() => avecAvis("Simulation en cours…", lancer, (r) => `Simulation : ${fcfa(r.total)}.`).catch(() => {})}>Simuler</BoutonPrincipal>
        <BoutonActualiser onActualiser={lancer} libelle="Simulation" resultat={() => "Simulation relue."} />
      </div>
      {rep && (
        <div className="space-y-3">
          {!rep.sejour_min_respecte && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Séjour minimum non respecté : {rep.sejour_min} nuits pour la période « {rep.periode_min} » (ici {nuitsEntre(f.arrivee, f.depart)}).</span>
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-3"><div className="text-xs text-slate-500">Total saisonnier</div><div className="text-lg font-bold">{fcfa(rep.total)}</div></div>
            <div className="rounded-xl border bg-white p-3"><div className="text-xs text-slate-500">Au prix de base</div><div className="text-lg font-bold">{fcfa(rep.total_base)}</div></div>
            <div className="rounded-xl border bg-white p-3"><div className="text-xs text-slate-500">Écart</div><div className={`text-lg font-bold ${rep.ecart > 0 ? "text-rose-600" : rep.ecart < 0 ? "text-emerald-600" : ""}`}>{rep.ecart > 0 ? "+" : ""}{fcfa(rep.ecart)}</div></div>
          </div>
          <DataTable colonnes={[
            { cle: "date", titre: "Nuit", type: "date", rendu: (n) => dateFr(n.date) },
            { cle: "prix", titre: "Prix", type: "montant", total: true, rendu: (n) => fcfa(n.prix) },
            { cle: "regle", titre: "Règle", rendu: (n) => n.regle || "Prix de base" },
          ]} lignes={rep.nuits} cleLigne="date" />
        </div>
      )}
    </div>
  );
}
