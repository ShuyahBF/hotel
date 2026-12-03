// Création ET modification d'une réservation (Modal xl). Création : durée en nombre de nuits / semaines / mois → départ calculé,
// chambres DISPONIBLES proposées avec le prix du séjour, acompte facultatif. Modification : dates libres, toutes les chambres listées
// (le serveur contrôle chevauchement et capacité). Séjour déjà commencé : seule la date de départ change.
import React, { useEffect, useMemo, useState } from "react";
import { BedDouble, Banknote, Building2, CalendarDays, ClipboardCheck, CreditCard, Hash, MessageSquare, Save, Users } from "lucide-react";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste, Section, ZoneTexte } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import ChampClient from "./ChampClient";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { aujourdhui, dateFr, fcfa } from "../../lib/format";
import { MODES_PAIEMENT, SOURCES, TYPES_SEJOUR, UNITES_SEJOUR } from "../../lib/constantes";
import { LIBELLE_DUREE, departPour } from "./outils";

export default function NouvelleReservation({ initial = {}, reservation, onFermer, onFait }) {
  const edition = !!reservation;
  const encours = reservation?.statut === "arrivee"; // séjour commencé : champs limités
  const [f, setF] = useState(() => edition ? {
    client: { id: reservation.client_id, label: `${reservation.client} (${reservation.client_code})`, fixe: true },
    type_sejour: reservation.type_sejour, arrivee: reservation.date_arrivee, depart: reservation.date_depart, nombre: 1,
    adultes: reservation.nb_adultes, enfants: reservation.nb_enfants, chambre_id: String(reservation.chambre_id),
    source: reservation.source, statut: reservation.statut, entreprise_id: reservation.entreprise_id ? String(reservation.entreprise_id) : "", demandes: reservation.demandes || "", acompte: "", mode: "especes", typeChambre: "",
  } : {
    client: null, type_sejour: "nuit", arrivee: initial.arrivee || aujourdhui(), nombre: initial.nombre || 1, adultes: 1, enfants: 0, chambre_id: initial.chambre_id ? String(initial.chambre_id) : "",
    source: "reception", statut: "confirmee", entreprise_id: "", demandes: "", acompte: "", mode: "especes", typeChambre: "",
  });
  const [chambres, setChambres] = useState([]);
  // Entreprises actives proposées pour la facturation différée (liste vide si le rôle n'a pas accès)
  const [entreprises, setEntreprises] = useState([]);
  useEffect(() => { get("/entreprises").then((l) => setEntreprises(l.filter((e) => e.actif !== false || String(e.id) === f.entreprise_id))).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [modifie, setModifie] = useState(false);
  const [erreur, setErreur] = useState("");
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };

  // Date de départ : calculée à la création, saisie à la modification
  const depart = edition ? f.depart : departPour(f.type_sejour, f.arrivee, Number(f.nombre));
  const personnes = Number(f.adultes) + Number(f.enfants);

  // Création : chambres libres sur la période ; modification : toutes les chambres
  useEffect(() => {
    if (edition) { get("/chambres").then(setChambres).catch((e) => setErreur(e.message)); return undefined; }
    if (!f.arrivee || !depart) return undefined;
    const t = setTimeout(() => get("/chambres/disponibilite", { arrivee: f.arrivee, depart, type_sejour: f.type_sejour, type: f.typeChambre, personnes })
      .then((l) => { setChambres(l); setErreur(""); }).catch((e) => { setChambres([]); setErreur(e.message); }), 300);
    return () => clearTimeout(t);
  }, [edition, f.arrivee, depart, f.type_sejour, f.typeChambre, personnes]);

  const choisie = useMemo(() => chambres.find((c) => String(c.id) === f.chambre_id), [chambres, f.chambre_id]);
  // Libellé d'une chambre dans la liste déroulante
  const libelle = (c) => `${c.numero} · ${c.nom} (${c.capacite} pers.)${c.prix_sejour !== undefined ? ` — ${fcfa(c.prix_sejour)}` : ""}`;

  const enregistrer = async () => {
    setErreur("");
    if (!f.client) return setErreur("Choisissez ou créez un client.");
    if (!f.chambre_id) return setErreur("Choisissez une chambre.");
    if (!depart) return setErreur("Indiquez la durée du séjour.");
    const corps = { client_id: f.client.id, chambre_id: Number(f.chambre_id), type_sejour: f.type_sejour, date_arrivee: f.arrivee, date_depart: depart,
      nb_adultes: Number(f.adultes), nb_enfants: Number(f.enfants), demandes: f.demandes, entreprise_id: f.entreprise_id ? Number(f.entreprise_id) : null };
    try {
      if (edition) {
        await avecAvis("Modification de la réservation en cours…", () => put(`/reservations/${reservation.id}`, corps), "Réservation modifiée.");
      } else {
        corps.source = f.source; corps.statut = f.statut;
        if (Number(f.acompte) > 0) corps.acompte = { montant: Number(f.acompte), mode: f.mode };
        await avecAvis("Création de la réservation en cours…", () => post("/reservations", corps), (r) => `Réservation ${r.code} créée.`);
      }
      onFait?.();
    } catch (e) { setErreur(e.message); }
  };

  return (
    <Modal titre={edition ? `Modifier la réservation ${reservation.code}` : "Nouvelle réservation"} icone={ClipboardCheck} taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer}>Enregistrer</BoutonPrincipal></>}>
      {erreur && <p className="mb-3 rounded-lg bg-rose-50 p-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p>}
      <Section titre="Client" icone={Users} couleur="brand">
        <ChampClient valeur={f.client} onChange={(c) => maj("client", c)} peutCreer={!edition} />
      </Section>
      <Section titre="Séjour" icone={CalendarDays} couleur="vert">
        <Grille>
          <Champ label="Type de séjour" requis><Liste icone={CalendarDays} disabled={encours} value={f.type_sejour} onChange={(e) => maj("type_sejour", e.target.value)} options={Object.entries(TYPES_SEJOUR).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
          <Champ label="Date d'arrivée" requis><Entree icone={CalendarDays} type="date" disabled={encours} value={f.arrivee} onChange={(e) => maj("arrivee", e.target.value)} /></Champ>
          {edition
            ? <Champ label="Date de départ" requis><Entree icone={CalendarDays} type="date" value={f.depart} min={f.arrivee} onChange={(e) => maj("depart", e.target.value)} /></Champ>
            : <Champ label={LIBELLE_DUREE[f.type_sejour]} requis aide={depart ? `Départ le ${dateFr(depart)}` : undefined}><Entree icone={Hash} type="number" min="1" max="60" value={f.nombre} onChange={(e) => maj("nombre", e.target.value)} /></Champ>}
          <div className="grid grid-cols-2 gap-3">
            <Champ label="Adultes" requis><Entree icone={Users} type="number" min="1" value={f.adultes} onChange={(e) => maj("adultes", e.target.value)} /></Champ>
            <Champ label="Enfants"><Entree icone={Users} type="number" min="0" value={f.enfants} onChange={(e) => maj("enfants", e.target.value)} /></Champ>
          </div>
        </Grille>
      </Section>
      <Section titre="Hébergement" icone={BedDouble} couleur="violet">
        <Grille>
          {!edition && <Champ label="Type d'hébergement"><Liste icone={BedDouble} value={f.typeChambre} onChange={(e) => maj("typeChambre", e.target.value)} vide="Chambres et appartements" options={[{ valeur: "chambre", libelle: "Chambres" }, { valeur: "appartement", libelle: "Appartements" }]} /></Champ>}
          <Champ label={edition ? "Chambre" : `Chambres disponibles (${chambres.length})`} requis className={edition ? "" : ""}>
            <Liste icone={BedDouble} disabled={encours} value={f.chambre_id} onChange={(e) => maj("chambre_id", e.target.value)} vide="— Choisir une chambre —" options={chambres.map((c) => ({ valeur: String(c.id), libelle: libelle(c) }))} />
          </Champ>
        </Grille>
        {choisie?.prix_sejour !== undefined && <p className="mt-2 rounded-lg bg-white p-2 text-sm ring-1 ring-violet-200">Montant du séjour : <b>{fcfa(choisie.prix_sejour)}</b> ({choisie.periodes} {UNITES_SEJOUR[f.type_sejour]})</p>}
      </Section>
      <Section titre="Réservation" icone={MessageSquare} couleur="orange">
        <Grille>
          {!edition && <Champ label="Source"><Liste icone={Hash} value={f.source} onChange={(e) => maj("source", e.target.value)} options={Object.entries(SOURCES).filter(([k]) => k !== "site").map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>}
          {!edition && <Champ label="Statut initial"><Liste icone={ClipboardCheck} value={f.statut} onChange={(e) => maj("statut", e.target.value)} options={[{ valeur: "confirmee", libelle: "Confirmée" }, { valeur: "en_attente", libelle: "En attente" }]} /></Champ>}
        </Grille>
        {entreprises.length > 0 && (
          <Champ label="Facturer à une entreprise (facturation différée)" aide="Au départ, la facture est émise au nom de l'entreprise : le client ne règle rien." className="mt-3">
            <Liste icone={Building2} vide="Aucune" value={f.entreprise_id} onChange={(e) => maj("entreprise_id", e.target.value)} options={entreprises.map((e) => ({ valeur: String(e.id), libelle: `${e.nom} (${e.code})` }))} />
          </Champ>
        )}
        <Champ label="Demandes particulières" className="mt-3"><ZoneTexte value={f.demandes} onChange={(e) => maj("demandes", e.target.value)} placeholder="Arrivée tardive, lit bébé…" /></Champ>
      </Section>
      {!edition && (
        <Section titre="Acompte (facultatif)" icone={Banknote} couleur="rose">
          <Grille>
            <Champ label="Montant versé (FCFA)"><Entree icone={Banknote} type="number" min="0" value={f.acompte} onChange={(e) => maj("acompte", e.target.value)} /></Champ>
            <Champ label="Mode de paiement"><Liste icone={CreditCard} value={f.mode} onChange={(e) => maj("mode", e.target.value)} options={Object.entries(MODES_PAIEMENT).map(([valeur, libelle]) => ({ valeur, libelle }))} /></Champ>
          </Grille>
        </Section>
      )}
    </Modal>
  );
}
