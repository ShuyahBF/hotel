// Véhicules (mode Business) : onglet « Parc » (véhicules, tarif, caution, statut) et onglet « Locations » (réservation, départ, retour, annulation).
// Une seule fenêtre pour créer ET modifier un véhicule ; toute actualisation affiche un toast « en cours » puis le résultat (règle 17).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Car, CarFront, CheckCircle2, KeyRound, LogOut, Pencil, Plus, Save, Undo2, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui, ajouterJours, dateFr, fcfa, nuitsEntre } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import Modal from "../../components/Modal";
import Chargement from "../../components/Chargement";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import ChampClient from "../../components/reservations/ChampClient";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../../components/Champs";

// Statuts d'un véhicule et d'une location (texte + pictogramme + couleur, jamais la couleur seule)
const STATUT_VEHICULE = {
  disponible: { libelle: "Disponible", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  loue: { libelle: "Loué", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "LogOut" },
  maintenance: { libelle: "En maintenance", classe: "bg-amber-100 text-amber-900 ring-amber-300", icone: "Wrench" },
  hors_service: { libelle: "Hors service", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "Ban" },
};
const STATUT_LOCATION = {
  reservee: { libelle: "Réservée", classe: "bg-violet-100 text-violet-900 ring-violet-300", icone: "CalendarCheck" },
  en_cours: { libelle: "En cours", classe: "bg-sky-100 text-sky-900 ring-sky-300", icone: "Loader" },
  terminee: { libelle: "Terminée", classe: "bg-emerald-100 text-emerald-900 ring-emerald-300", icone: "CheckCircle2" },
  annulee: { libelle: "Annulée", classe: "bg-rose-100 text-rose-800 ring-rose-300", icone: "XCircle" },
};
const CARBURANTS = ["essence", "diesel", "hybride", "électrique"];

// ------------------------------------------------------------------ fenêtre véhicule (création et modification)
function FormVehicule({ vehicule, onFermer, onEnregistre }) {
  const edition = !!vehicule?.id;
  const [f, setF] = useState({
    immatriculation: vehicule?.immatriculation ?? "", marque: vehicule?.marque ?? "", modele: vehicule?.modele ?? "", places: vehicule?.places ?? 5,
    carburant: vehicule?.carburant ?? "essence", tarif_jour: vehicule?.tarif_jour ?? 0, caution: vehicule?.caution ?? 0,
    avec_chauffeur: vehicule?.avec_chauffeur ?? false, statut: vehicule?.statut ?? "disponible",
  });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const nb = (k) => (e) => maj(k, e.target.value === "" ? 0 : Number(e.target.value));
  const valide = f.immatriculation.trim().length >= 3 && f.marque.trim() && f.modele.trim();

  // Enregistre (création ou modification) avec toast « en cours » puis résultat
  const enregistrer = () => avecAvis(edition ? "Enregistrement du véhicule en cours…" : "Création du véhicule en cours…",
    () => (edition ? put(`/vehicules/${vehicule.id}`, f) : post("/vehicules", f)), "Véhicule enregistré.").then(onEnregistre).catch(() => {});

  return (
    <Modal titre={edition ? "Modifier le véhicule" : "Nouveau véhicule"} sousTitre={edition ? vehicule.immatriculation : "Parc automobile"} icone={Car} couleur="bleu" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={!valide || (edition && !modifie)}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Identification" icone={CarFront} couleur="brand">
        <Grille>
          <Champ label="Immatriculation" requis><Entree icone={KeyRound} value={f.immatriculation} onChange={(e) => maj("immatriculation", e.target.value.toUpperCase())} placeholder="BF-1234-A" /></Champ>
          <Champ label="Carburant"><Liste options={CARBURANTS} value={f.carburant} onChange={(e) => maj("carburant", e.target.value)} /></Champ>
          <Champ label="Marque" requis><Entree value={f.marque} onChange={(e) => maj("marque", e.target.value)} placeholder="Toyota" /></Champ>
          <Champ label="Modèle" requis><Entree value={f.modele} onChange={(e) => maj("modele", e.target.value)} placeholder="Hilux" /></Champ>
          <Champ label="Places"><Entree icone={Users} type="number" min={1} max={60} value={f.places} onChange={nb("places")} /></Champ>
          <Champ label="Statut"><Liste options={Object.entries(STATUT_VEHICULE).map(([valeur, s]) => ({ valeur, libelle: s.libelle }))} value={f.statut} onChange={(e) => maj("statut", e.target.value)} /></Champ>
        </Grille>
      </Section>
      <Section titre="Tarif" icone={Wallet} couleur="vert">
        <Grille>
          <Champ label="Tarif par jour (FCFA)"><Entree icone={Wallet} type="number" min={0} value={f.tarif_jour} onChange={nb("tarif_jour")} /></Champ>
          <Champ label="Caution (FCFA)"><Entree icone={Wallet} type="number" min={0} value={f.caution} onChange={nb("caution")} /></Champ>
        </Grille>
        <div className="mt-3"><Interrupteur checked={f.avec_chauffeur} onChange={(v) => maj("avec_chauffeur", v)} label="Loué avec chauffeur" /></div>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ fenêtre nouvelle location
function FormLocation({ vehicules, onFermer, onEnregistre }) {
  const dispo = vehicules.filter((v) => !["maintenance", "hors_service"].includes(v.statut));
  const [f, setF] = useState({ vehicule_id: dispo[0]?.id ?? "", date_debut: aujourdhui(), date_fin: aujourdhui(1), reservation_id: "", chauffeur: "", km_depart: 0, notes: "" });
  const [client, setClient] = useState(null); // { id, label } ou null
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const v = vehicules.find((x) => x.id === Number(f.vehicule_id));
  // Montant calculé comme le serveur : nombre de jours (minimum 1) × tarif journalier
  const jours = Math.max(1, nuitsEntre(f.date_debut, f.date_fin) || 0);
  const montant = v ? jours * v.tarif_jour : 0;
  const valide = v && f.date_fin >= f.date_debut;

  const creer = () => avecAvis("Création de la location en cours…", () => post("/locations", {
    vehicule_id: Number(f.vehicule_id), client_id: client?.id ?? null, reservation_id: f.reservation_id ? Number(f.reservation_id) : null,
    date_debut: f.date_debut, date_fin: f.date_fin, chauffeur: f.chauffeur, km_depart: Number(f.km_depart) || 0, notes: f.notes,
  }), "Location enregistrée.").then(onEnregistre).catch(() => {});

  return (
    <Modal titre="Nouvelle location" sousTitre="Véhicule, dates et client" icone={KeyRound} couleur="vert" onFermer={onFermer} modifie
      pied={<BoutonPrincipal icone={Save} onClick={creer} disabled={!valide}>Enregistrer la location</BoutonPrincipal>}>
      <Section titre="Véhicule et période" icone={Car} couleur="brand">
        <Champ label="Véhicule" requis>
          <Liste icone={Car} vide="Choisir un véhicule…" value={f.vehicule_id} onChange={(e) => maj("vehicule_id", e.target.value)}
            options={dispo.map((x) => ({ valeur: x.id, libelle: `${x.marque} ${x.modele} — ${x.immatriculation} (${fcfa(x.tarif_jour)}/jour)` }))} />
        </Champ>
        <div className="mt-3"><Grille>
          <Champ label="Départ" requis><Entree type="date" value={f.date_debut} onChange={(e) => { maj("date_debut", e.target.value); if (f.date_fin < e.target.value) maj("date_fin", ajouterJours(e.target.value, 1)); }} /></Champ>
          <Champ label="Retour prévu" requis erreur={f.date_fin < f.date_debut ? "Le retour précède le départ." : ""}><Entree type="date" min={f.date_debut} value={f.date_fin} onChange={(e) => maj("date_fin", e.target.value)} /></Champ>
        </Grille></div>
        <p className="mt-3 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
          {jours} jour(s) × {v ? fcfa(v.tarif_jour) : "—"} = <b className="text-nuit">{fcfa(montant)}</b>{v?.caution ? <span className="text-slate-500"> · caution {fcfa(v.caution)}</span> : null}
        </p>
      </Section>
      <Section titre="Client et séjour (facultatifs)" icone={Users} couleur="violet">
        <Champ label="Client" aide="Laisser vide pour une location sans fiche client."><ChampClient valeur={client} onChange={setClient} /></Champ>
        <div className="mt-3"><Grille>
          <Champ label="N° de réservation" aide="Rattache la location à la facture du séjour."><Entree type="number" min={1} value={f.reservation_id} onChange={(e) => maj("reservation_id", e.target.value)} /></Champ>
          <Champ label="Chauffeur"><Entree value={f.chauffeur} onChange={(e) => maj("chauffeur", e.target.value)} /></Champ>
          <Champ label="Kilométrage au départ"><Entree type="number" min={0} value={f.km_depart} onChange={(e) => maj("km_depart", e.target.value)} /></Champ>
        </Grille></div>
        <div className="mt-3"><Champ label="Notes"><ZoneTexte rows={2} value={f.notes} onChange={(e) => maj("notes", e.target.value)} /></Champ></div>
      </Section>
    </Modal>
  );
}

// ------------------------------------------------------------------ fenêtre de retour (kilométrage et supplément)
function FormRetour({ location, onFermer, onFait }) {
  const [km, setKm] = useState(location.km_depart || 0);
  const [supp, setSupp] = useState(0);
  const retour = () => avecAvis("Enregistrement du retour en cours…", () => post(`/locations/${location.id}/retour`, { km_retour: Number(km) || 0, supplement: Number(supp) || 0 }),
    "Retour enregistré : le véhicule est de nouveau disponible.").then(onFait).catch(() => {});
  return (
    <Modal titre="Retour du véhicule" sousTitre={location.vehicule} icone={Undo2} couleur="orange" onFermer={onFermer} modifie
      pied={<BoutonPrincipal icone={CheckCircle2} couleur="vert" onClick={retour}>Valider le retour</BoutonPrincipal>}>
      <Grille>
        <Champ label="Kilométrage au retour" requis aide={`Départ : ${location.km_depart || 0} km`}><Entree type="number" min={location.km_depart || 0} value={km} onChange={(e) => setKm(e.target.value)} /></Champ>
        <Champ label="Supplément (FCFA)" aide="Dégâts, carburant, retard…"><Entree icone={Wallet} type="number" min={0} value={supp} onChange={(e) => setSupp(e.target.value)} /></Champ>
      </Grille>
      <p className="mt-3 text-sm text-slate-600">Montant final : <b className="text-nuit">{fcfa((location.montant || 0) + (Number(supp) || 0))}</b></p>
    </Modal>
  );
}

// ------------------------------------------------------------------ page
export default function Vehicules() {
  const { peut } = useAuth();
  const peutEcrire = peut("vehicules", true);
  const [onglet, setOnglet] = useState("parc");
  const [vehicules, setVehicules] = useState(null);
  const [locations, setLocations] = useState(null);
  const [form, setForm] = useState(null);          // null | {} (création) | véhicule (modification)
  const [location, setLocation] = useState(false); // fenêtre « nouvelle location »
  const [retour, setRetour] = useState(null);      // location dont on enregistre le retour

  // Charge parc et locations ; retourne le nombre d'éléments de l'onglet courant (pour le toast de résultat)
  const charger = useCallback(async () => {
    const [v, l] = await Promise.all([get("/vehicules"), get("/locations")]);
    setVehicules(v); setLocations(l);
    return onglet === "parc" ? v.length : l.length;
  }, [onglet]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Action d'une location (départ, annulation) : toast « en cours » puis résultat, puis rechargement
  const action = (l, chemin, enCours, ok) => avecAvis(enCours, () => post(`/locations/${l.id}/${chemin}`), ok).then(() => charger()).catch(() => {});

  const colParc = useMemo(() => [
    { cle: "immatriculation", titre: "Immatriculation", type: "texte", rendu: (v) => <b className="text-brand">{v.immatriculation}</b> },
    { cle: "marque", titre: "Véhicule", type: "texte", valeur: (v) => `${v.marque} ${v.modele}`, rendu: (v) => `${v.marque} ${v.modele}` },
    { cle: "places", titre: "Places", type: "nombre" },
    { cle: "carburant", titre: "Carburant", type: "texte" },
    { cle: "tarif_jour", titre: "Tarif / jour", type: "montant", rendu: (v) => fcfa(v.tarif_jour) },
    { cle: "caution", titre: "Caution", type: "montant", rendu: (v) => fcfa(v.caution) },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (v) => STATUT_VEHICULE[v.statut]?.libelle || v.statut, rendu: (v) => <Etat table={STATUT_VEHICULE} valeur={v.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (v) => peutEcrire && <BoutonIcone icone={Pencil} titre="Modifier le véhicule" couleur="bleu" onClick={() => setForm(v)} /> },
  ], [peutEcrire]);

  const colLoc = useMemo(() => [
    { cle: "vehicule", titre: "Véhicule", type: "texte" },
    { cle: "client", titre: "Client", type: "texte" },
    { cle: "date_debut", titre: "Départ", type: "date", rendu: (l) => dateFr(l.date_debut) },
    { cle: "date_fin", titre: "Retour prévu", type: "date", rendu: (l) => dateFr(l.date_fin) },
    { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (l) => fcfa(l.montant) },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (l) => STATUT_LOCATION[l.statut]?.libelle || l.statut, rendu: (l) => <Etat table={STATUT_LOCATION} valeur={l.statut} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (l) => peutEcrire && (
      <span className="inline-flex gap-1">
        {l.statut === "reservee" && <BoutonIcone icone={LogOut} titre="Départ du véhicule" couleur="bleu" onClick={() => action(l, "depart", "Départ en cours…", "Départ enregistré : le véhicule est loué.")} />}
        {l.statut === "en_cours" && <BoutonIcone icone={Undo2} titre="Retour du véhicule" couleur="vert" onClick={() => setRetour(l)} />}
        {["reservee", "en_cours"].includes(l.statut) && <BoutonIcone icone={Ban} titre="Annuler la location" couleur="rouge" onClick={() => window.confirm("Annuler cette location ?") && action(l, "annuler", "Annulation en cours…", "Location annulée.")} />}
      </span>
    ) },
  ], [peutEcrire]); // eslint-disable-line react-hooks/exhaustive-deps

  const Onglet = ({ cle, libelle, icone: Icone }) => (
    <button type="button" onClick={() => setOnglet(cle)} aria-pressed={onglet === cle}
      className={`inline-flex min-h-[40px] items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold ${onglet === cle ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
      <Icone className="h-4 w-4" />{libelle}
    </button>
  );

  return (
    <div>
      <PageEntete icone={Car} couleur="bleu" titre="Véhicules" description="Parc automobile et locations de véhicules (mode Business)">
        <BoutonActualiser libelle="Véhicules" onActualiser={charger} resultat={(n) => `Véhicules actualisés : ${n} ${onglet === "parc" ? "véhicule(s)" : "location(s)"}.`} />
        {peutEcrire && onglet === "parc" && <BoutonPrincipal icone={Plus} onClick={() => setForm({})}>Nouveau véhicule</BoutonPrincipal>}
        {peutEcrire && onglet === "locations" && <BoutonPrincipal icone={Plus} onClick={() => setLocation(true)} disabled={!vehicules?.length}>Nouvelle location</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 flex border-b border-slate-200">
        <Onglet cle="parc" libelle="Parc" icone={Car} />
        <Onglet cle="locations" libelle="Locations" icone={KeyRound} />
      </div>
      {!vehicules || !locations ? <Chargement /> : onglet === "parc"
        ? <DataTable colonnes={colParc} lignes={vehicules} vide="Aucun véhicule dans le parc." />
        : <DataTable colonnes={colLoc} lignes={locations} vide="Aucune location." />}
      {form && <FormVehicule key={form.id || "nouveau"} vehicule={form.id ? form : null} onFermer={() => setForm(null)} onEnregistre={() => { setForm(null); charger().catch(() => {}); }} />}
      {location && <FormLocation vehicules={vehicules || []} onFermer={() => setLocation(false)} onEnregistre={() => { setLocation(false); charger().catch(() => {}); }} />}
      {retour && <FormRetour location={retour} onFermer={() => setRetour(null)} onFait={() => { setRetour(null); charger().catch(() => {}); }} />}
    </div>
  );
}
