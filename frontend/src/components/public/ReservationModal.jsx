// Réservation en ligne en 4 étapes : séjour → coordonnées → paiement de l'acompte → confirmation avec le code de réservation.
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Check, CalendarCheck, CalendarDays, Clock, Globe, Mail, MessageSquare, Phone, User, Users } from "lucide-react";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste, ZoneTexte } from "../Champs";
import PaiementEnLigne from "./PaiementEnLigne";
import { post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { NATIONALITES, EXEMPLE_EMAIL, EXEMPLE_NOM } from "../../lib/constantes";
import { dateFr, fcfa } from "../../lib/format";
import { LIBELLE_DUREE, MAX_DUREE, aujourdhui, departPour } from "./sejour";

const ETAPES = ["Séjour", "Coordonnées", "Paiement", "Confirmation"];

// Indicateur d'étapes (numéro + texte, l'étape en cours est colorée)
function Etapes({ n }) {
  return (
    <ol className="mb-4 flex items-center gap-1 text-[11px] font-semibold" aria-label="Étapes de la réservation">
      {ETAPES.map((t, i) => (
        <li key={t} className="flex flex-1 items-center gap-1" aria-current={i === n ? "step" : undefined}>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${i < n ? "bg-emerald-500 text-white" : i === n ? "bg-brand text-white" : "bg-slate-200 text-slate-500"}`}>{i < n ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
          <span className={`hidden truncate sm:block ${i === n ? "text-nuit" : "text-slate-400"}`}>{t}</span>
          {i < ETAPES.length - 1 && <span className="h-px flex-1 bg-slate-200" />}
        </li>
      ))}
    </ol>
  );
}

export default function ReservationModal({ chambre: c, sejour, hotel, onFermer }) {
  const [etape, setEtape] = useState(0);
  const [s, setS] = useState({ arrivee: sejour.arrivee || "", type_sejour: sejour.type_sejour || "nuit", nombre: sejour.nombre || "1", adultes: Number(sejour.personnes) || 1, enfants: 0, demandes: "" });
  const [cl, setCl] = useState({ nom: "", prenom: "", email: "", telephone: "", nationalite: "Burkinabè" });
  const [res, setRes] = useState(null); // réponse du serveur à la création
  const [paye, setPaye] = useState(null); // dernier paiement réussi
  const [enCours, setEnCours] = useState(false);

  const depart = departPour(s.type_sejour, s.arrivee, Number(s.nombre));
  const tarif = { nuit: c.tarif_nuit, semaine: c.tarif_semaine, mois: c.tarif_mois }[s.type_sejour];
  const total = tarif * Number(s.nombre);
  const unite = { nuit: "nuit(s)", semaine: "semaine(s)", mois: "mois" }[s.type_sejour];
  const verification = cl.email;

  // Étape 1 valide : dates et nombre de personnes cohérents avec la capacité
  const etape1Ok = s.arrivee && s.arrivee >= aujourdhui() && Number(s.adultes) + Number(s.enfants) <= c.capacite && Number(s.adultes) >= 1;

  // Étape 2 : crée la réservation « en attente » sur le serveur
  const creer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const r = await avecAvis("Patientez… création de la réservation", () => post("/public/reservations", {
        chambre_id: c.id, type_sejour: s.type_sejour, arrivee: s.arrivee, nombre: Number(s.nombre), adultes: Number(s.adultes), enfants: Number(s.enfants),
        demandes: s.demandes, client: { ...cl },
      }), (x) => `Réservation ${x.code} enregistrée.`);
      setRes(r);
      setEtape(2);
    } catch { /* erreur affichée (ex. chambre prise entre-temps) */ } finally { setEnCours(false); }
  };

  const confirmee = paye?.statut === "confirmee";
  return (
    <Modal titre="Réserver en ligne" sousTitre={`${c.nom} · n° ${c.numero}`} icone={CalendarCheck} couleur="vert" taille="xl" onFermer={onFermer}>
      <Etapes n={etape} />

      {etape === 0 && (
        <div className="space-y-3">
          <Grille>
            <Champ label="Date d'arrivée" requis><Entree icone={CalendarDays} type="date" min={aujourdhui()} value={s.arrivee} onChange={(e) => setS({ ...s, arrivee: e.target.value })} /></Champ>
            <Champ label="Type de séjour" requis>
              <Liste icone={Clock} value={s.type_sejour} onChange={(e) => setS({ ...s, type_sejour: e.target.value, nombre: "1" })} options={[{ valeur: "nuit", libelle: "À la nuit" }, { valeur: "semaine", libelle: "À la semaine" }, { valeur: "mois", libelle: "Au mois" }]} />
            </Champ>
            <Champ label={LIBELLE_DUREE[s.type_sejour]} requis>
              <Liste icone={Clock} value={s.nombre} onChange={(e) => setS({ ...s, nombre: e.target.value })} options={Array.from({ length: MAX_DUREE[s.type_sejour] }, (_, i) => String(i + 1))} />
            </Champ>
            <Champ label="Adultes" requis><Entree icone={Users} type="number" min="1" max={c.capacite} value={s.adultes} onChange={(e) => setS({ ...s, adultes: e.target.value })} /></Champ>
            <Champ label="Enfants" aide={`Capacité : ${c.capacite} personne(s) au plus.`}><Entree icone={Users} type="number" min="0" max={c.capacite} value={s.enfants} onChange={(e) => setS({ ...s, enfants: e.target.value })} /></Champ>
          </Grille>
          <Champ label="Demandes particulières"><ZoneTexte maxLength={500} value={s.demandes} onChange={(e) => setS({ ...s, demandes: e.target.value })} placeholder="Arrivée tardive, lit bébé…" /></Champ>
          <div className="rounded-xl border-l-4 border-brand bg-sky-50 p-3 text-sm text-slate-800">
            {s.arrivee ? <>Du <b>{dateFr(s.arrivee)}</b> au <b>{dateFr(depart)}</b> ({s.nombre} {unite}) — estimation : <b className="font-display text-brand-dark">{fcfa(total)}</b></> : "Choisissez la date d'arrivée pour voir le prix."}
            <p className="mt-1 text-xs text-slate-500">Arrivée à partir de {hotel?.heure_arrivee} · départ avant {hotel?.heure_depart}. Acompte : {hotel?.acompte_pourcentage} %.</p>
          </div>
          <button disabled={!etape1Ok} onClick={() => setEtape(1)} className="min-h-[44px] w-full rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark disabled:opacity-40">Continuer</button>
        </div>
      )}

      {etape === 1 && (
        <form onSubmit={creer} className="space-y-3">
          <Grille>
            <Champ label="Nom" requis><Entree icone={User} required minLength={2} value={cl.nom} onChange={(e) => setCl({ ...cl, nom: e.target.value })} placeholder={EXEMPLE_NOM.split(" ")[0]} autoComplete="family-name" /></Champ>
            <Champ label="Prénom"><Entree icone={User} value={cl.prenom} onChange={(e) => setCl({ ...cl, prenom: e.target.value })} placeholder={EXEMPLE_NOM.split(" ")[1]} autoComplete="given-name" /></Champ>
            <Champ label="Adresse e-mail" requis><Entree icone={Mail} type="email" required value={cl.email} onChange={(e) => setCl({ ...cl, email: e.target.value })} placeholder={EXEMPLE_EMAIL} autoComplete="email" /></Champ>
            <Champ label="Téléphone" requis><Entree icone={Phone} type="tel" required minLength={8} value={cl.telephone} onChange={(e) => setCl({ ...cl, telephone: e.target.value })} placeholder="+226 70 12 34 56" autoComplete="tel" /></Champ>
          </Grille>
          <Champ label="Nationalité"><Liste icone={Globe} value={cl.nationalite} onChange={(e) => setCl({ ...cl, nationalite: e.target.value })} options={NATIONALITES} /></Champ>
          <p className="text-xs text-slate-500">Votre e-mail ou téléphone avec le code de réservation vous permettra de retrouver et payer votre réservation.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEtape(0)} className="min-h-[44px] flex-1 rounded-lg bg-white font-semibold text-slate-700 ring-1 ring-slate-300">Retour</button>
            <button disabled={enCours} className="min-h-[44px] flex-1 rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark disabled:opacity-60">Réserver</button>
          </div>
        </form>
      )}

      {etape === 2 && res && (
        <div className="space-y-3">
          <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><b>Réservation {res.code}</b> enregistrée : du {dateFr(res.date_arrivee)} au {dateFr(res.date_depart)} — total {fcfa(res.montant_total)}.<br />Acompte à régler pour la confirmer : <b>{fcfa(res.acompte_demande)}</b>.</div>
          <PaiementEnLigne code={res.code} verification={verification} hotel={hotel} montant={res.acompte_demande} telephone={cl.telephone} onPaye={(r) => { setPaye(r); setEtape(3); }} />
          <button onClick={() => setEtape(3)} className="min-h-[44px] w-full rounded-lg bg-white text-sm font-semibold text-slate-700 ring-1 ring-slate-300">Payer plus tard</button>
          <p className="text-xs text-slate-500">Sans paiement, la réservation reste en attente et est libérée au bout de {hotel?.delai_option_heures || 24} h.</p>
        </div>
      )}

      {etape === 3 && res && (
        <div className="space-y-3 text-center">
          <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full text-white ${confirmee ? "bg-emerald-500" : "bg-amber-500"}`}>{confirmee ? <Check className="h-8 w-8" /> : <Clock className="h-8 w-8" />}</span>
          <h3 className="font-display text-lg font-bold text-nuit">{confirmee ? "Réservation confirmée" : "Réservation en attente de paiement"}</h3>
          <p className="text-sm text-slate-600">Conservez votre code de réservation :</p>
          <p className="select-all rounded-xl bg-nuit px-4 py-3 font-display text-2xl font-bold tracking-wider text-white" data-testid="code-reservation">{res.code}</p>
          <div className="rounded-xl border bg-slate-50 p-3 text-left text-sm">
            <p>{res.chambre}</p><p>Du {dateFr(res.date_arrivee)} au {dateFr(res.date_depart)}</p>
            <p>Total : {fcfa(res.montant_total)}</p>
            {paye && <p>Payé : {fcfa(paye.paye)} (réf. {paye.reference}) · Reste : {fcfa(paye.solde)}</p>}
          </div>
          <Link to={`/ma-reservation/${res.code}`} state={{ verification }} className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark"><MessageSquare className="h-4 w-4" />Suivre ma réservation</Link>
        </div>
      )}
    </Modal>
  );
}
