// Détail d'une réservation (Modal apercu) : récapitulatif, montants, prestations, factures, paiements et actions en pictogrammes.
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, ClipboardCheck, ClipboardSignature, CreditCard, FileText, LogIn, LogOut, Pencil, Printer, Receipt, Star, Tv, UserX, XCircle } from "lucide-react";
import Modal from "../Modal";
import { BoutonIcone } from "../Boutons";
import Etat from "../Etat";
import Chargement from "../Chargement";
import DataTable from "../DataTable";
import { ZoneTexte, Champ } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import EncaisserModal from "../paiements/EncaisserModal";
import NouvelleReservation from "./NouvelleReservation";
import FicheEnregistrement from "./FicheEnregistrement";
import EncartCodeTv from "./EncartCodeTv";
import { useFlux } from "./FluxArriveeDepart";
import { get, post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { aujourdhui, dateFr, dateHeureLocale, fcfa } from "../../lib/format";
import { MODES_PAIEMENT, SOURCES, STATUT_FACTURE, STATUT_RESA, STATUT_SERVICE, TYPES_SEJOUR, TYPES_SERVICE } from "../../lib/constantes";
import { useAuth } from "../../lib/auth";

// Ligne « libellé : valeur »
const Info = ({ l, children }) => <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{l}</p><div className="text-sm text-slate-900">{children || "—"}</div></div>;

export default function DetailReservation({ id, onFermer, onChange }) {
  const { peut, user } = useAuth();
  const [grc, setGrc] = useState(false); // fiche d'enregistrement ouverte
  const [codeTv, setCodeTv] = useState(null); // résultat d'un « Nouveau code TV »
  const navigate = useNavigate();
  const [r, setR] = useState(null);
  const [erreur, setErreur] = useState("");
  const [encaisser, setEncaisser] = useState(false);
  const [modifier, setModifier] = useState(false);
  const [annuler, setAnnuler] = useState(false);
  const [motif, setMotif] = useState("");
  const ecriture = peut("reservations", true);

  const charger = useCallback(() => get(`/reservations/${id}`).then(setR).catch((e) => setErreur(e.message)), [id]);
  useEffect(() => { charger(); }, [charger]);
  const rafraichir = () => { charger(); onChange?.(); };
  const flux = useFlux(rafraichir);

  // Action simple sur la réservation (confirmer, absent…) avec toasts
  const action = (chemin, enCours, ok) => avecAvis(enCours, () => post(`/reservations/${id}/${chemin}`), ok).then(rafraichir).catch(() => {});
  // Crée un proforma ou une facture pour le séjour puis ouvre son aperçu dans la page Factures
  const facturer = async (type) => {
    try {
      const f = await avecAvis(type === "facture" ? "Création de la facture en cours…" : "Création du proforma en cours…", () => post("/factures", { reservation_id: id, type }), (x) => `${x.numero} créé(e).`);
      navigate(`/portail/factures?ouvrir=${f.id}`);
    } catch { /* déjà signalé */ }
  };
  // Nouveau code TV : annule l'ancien code, l'envoie par WhatsApp (ou le montre à la réception si l'envoi échoue)
  // Envoie au client le lien de l'enquête de satisfaction (WhatsApp via Liluvine), avec toast en cours puis résultat
  const envoyerEnquete = () => avecAvis("Envoi de l'enquête en cours…", () => post(`/reservations/${id}/enquete`), (x) => (x.envoye ? "Enquête envoyée par WhatsApp." : `Lien créé (non envoyé) : ${x.lien}`)).catch(() => {});
  const nouveauCodeTv = () => avecAvis("Génération du code TV en cours…", () => post(`/reservations/${id}/code-tv`), (x) => (x.envoye ? "Code TV envoyé par WhatsApp." : "Code TV généré."))
    .then((tv) => setCodeTv(tv)).catch(() => {});
  const confirmerAnnulation = () => avecAvis("Annulation en cours…", () => post(`/reservations/${id}/annuler`, { motif }), "Réservation annulée.").then(() => { setAnnuler(false); rafraichir(); }).catch(() => {});

  if (erreur) return <Modal titre="Réservation" icone={ClipboardCheck} onFermer={onFermer}><p className="text-rose-700">{erreur}</p></Modal>;
  if (!r) return <Modal titre="Réservation" icone={ClipboardCheck} taille="apercu" onFermer={onFermer}><Chargement /></Modal>;

  const st = r.statut;
  const arriveeOk = ["confirmee", "en_attente"].includes(st) && r.date_arrivee <= aujourdhui();
  const facture = r.factures.find((f) => f.statut !== "annulee");
  const actions = ecriture && (
    <div className="flex flex-wrap gap-2 boutons-distincts">
      {st === "en_attente" && <BoutonIcone icone={CalendarCheck} couleur="vert" titre="Confirmer la réservation" onClick={() => action("confirmer", "Confirmation en cours…", "Réservation confirmée.")} />}
      {["en_attente", "confirmee", "arrivee"].includes(st) && <BoutonIcone icone={Pencil} couleur="bleu" titre="Modifier / prolonger / raccourcir" onClick={() => setModifier(true)} />}
      {arriveeOk && <BoutonIcone icone={LogIn} couleur="vert" titre="Enregistrer l'arrivée" onClick={() => flux.arrivee(r)} />}
      {st === "arrivee" && <BoutonIcone icone={LogOut} couleur="orange" titre="Enregistrer le départ" onClick={() => flux.depart(r)} />}
      {["en_attente", "confirmee"].includes(st) && r.date_arrivee <= aujourdhui() && <BoutonIcone icone={UserX} couleur="orange" titre="Client absent (no-show)" onClick={() => action("no-show", "Marquage en cours…", "Client marqué absent.")} />}
      {["en_attente", "confirmee"].includes(st) && <BoutonIcone icone={XCircle} couleur="rouge" titre="Annuler la réservation" onClick={() => setAnnuler(true)} />}
      {(st === "arrivee" || st === "depart") && ecriture && <BoutonIcone icone={Star} couleur="bleu" titre="Envoyer l'enquête de satisfaction" onClick={envoyerEnquete} />}
      {st === "arrivee" && ecriture && <BoutonIcone icone={Tv} couleur="bleu" titre="Nouveau code TV" onClick={nouveauCodeTv} />}
      {user?.voit_identites && <BoutonIcone icone={ClipboardSignature} couleur="violet" titre="Fiche d'enregistrement" onClick={() => setGrc(true)} />}
      <BoutonIcone icone={FileText} couleur="violet" titre="Créer un proforma" onClick={() => facturer("proforma")} />
      <BoutonIcone icone={Receipt} couleur="bleu" titre="Créer la facture" onClick={() => facturer("facture")} />
      {r.solde > 0 && !["annulee", "no_show"].includes(st) && <BoutonIcone icone={CreditCard} couleur="vert" titre="Encaisser" onClick={() => setEncaisser(true)} />}
      {facture && <BoutonIcone icone={Printer} couleur="gris" titre={`Imprimer ${facture.numero}`} onClick={() => navigate(`/portail/factures?ouvrir=${facture.id}`)} />}
    </div>
  );

  return (
    <Modal titre={`Réservation ${r.code}`} sousTitre={`${r.client} · ${r.chambre}`} icone={ClipboardCheck} taille="apercu" onFermer={onFermer}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><Etat table={STATUT_RESA} valeur={st} />{actions}</div>
      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-4">
        <Info l="Client">{r.client}</Info><Info l="Facturé à">{r.entreprise ? `${r.entreprise} (facturation différée)` : null}</Info><Info l="Chambre">{r.chambre}</Info><Info l="Type de séjour">{TYPES_SEJOUR[r.type_sejour]}</Info><Info l="Source">{SOURCES[r.source]}</Info>
        <Info l="Arrivée">{dateFr(r.date_arrivee)}</Info><Info l="Départ">{dateFr(r.date_depart)}</Info><Info l="Nuits">{r.nuits}</Info><Info l="Personnes">{r.nb_adultes} adulte(s), {r.nb_enfants} enfant(s)</Info>
        <Info l="Arrivée enregistrée">{r.checkin_at ? `${dateHeureLocale(r.checkin_at)} — ${r.checkin_par || ""}` : null}</Info>
        <Info l="Départ enregistré">{r.checkout_at ? `${dateHeureLocale(r.checkout_at)} — ${r.checkout_par || ""}` : null}</Info>
        <Info l="Demandes">{r.demandes}</Info><Info l="Créée le">{dateHeureLocale(r.cree_le)}</Info>
      </div>
      <div className="my-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Hébergement", r.montant_total, "border-sky-500"], ["Prestations", r.montant_services, "border-violet-500"], ["Payé", r.paye, "border-emerald-500"], ["Solde dû", r.solde, r.solde > 0 ? "border-rose-500" : "border-emerald-500"]].map(([l, v, c]) => (
          <div key={l} className={`rounded-xl border border-l-4 ${c} bg-white p-3`}><p className="text-xs text-slate-500">{l}</p><p className="font-display text-lg font-bold tabular-nums text-nuit">{fcfa(v)}</p></div>
        ))}
      </div>
      <h3 className="mb-1 mt-4 font-display text-sm font-semibold text-nuit">Prestations liées</h3>
      <DataTable sansDefilement compact vide="Aucune prestation pour ce séjour." lignes={r.services} colonnes={[
        { cle: "type", titre: "Prestation", valeur: (s) => TYPES_SERVICE[s.type] || s.type },
        { cle: "date_prevue", titre: "Date", type: "date", rendu: (s) => dateFr(s.date_prevue) },
        { cle: "agent", titre: "Agent" },
        { cle: "statut", titre: "État", rendu: (s) => <Etat table={STATUT_SERVICE} valeur={s.statut} /> },
        { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (s) => fcfa(s.montant) },
      ]} />
      <h3 className="mb-1 mt-4 font-display text-sm font-semibold text-nuit">Factures</h3>
      <DataTable sansDefilement compact vide="Aucune facture." lignes={r.factures} onLigne={(f) => navigate(`/portail/factures?ouvrir=${f.id}`)} colonnes={[
        { cle: "numero", titre: "Numéro" },
        { cle: "statut", titre: "État", rendu: (f) => <Etat table={STATUT_FACTURE} valeur={f.statut} /> },
        { cle: "total_ttc", titre: "Total TTC", type: "montant", total: true, rendu: (f) => fcfa(f.total_ttc) },
        { cle: "solde", titre: "Solde", type: "montant", total: true, rendu: (f) => fcfa(f.solde) },
      ]} />
      <h3 className="mb-1 mt-4 font-display text-sm font-semibold text-nuit">Paiements</h3>
      <DataTable sansDefilement compact vide="Aucun paiement." lignes={r.paiements} colonnes={[
        { cle: "cree_le", titre: "Date", type: "date", rendu: (p) => dateHeureLocale(p.cree_le) },
        { cle: "mode", titre: "Mode", valeur: (p) => MODES_PAIEMENT[p.mode] || p.mode },
        { cle: "encaisse_par", titre: "Encaissé par", rendu: (p) => p.encaisse_par || "En ligne" },
        { cle: "statut", titre: "Statut" },
        { cle: "montant", titre: "Montant", type: "montant", total: true, rendu: (p) => fcfa(p.montant) },
      ]} />
      {flux.element}
      {encaisser && <EncaisserModal reservation={{ id: r.id, code: r.code, solde: r.solde }} onFermer={() => setEncaisser(false)} onFait={() => { setEncaisser(false); rafraichir(); }} />}
      {grc && <FicheEnregistrement id={id} onFermer={() => setGrc(false)} />}
      {modifier && <NouvelleReservation reservation={r} onFermer={() => setModifier(false)} onFait={() => { setModifier(false); rafraichir(); }} />}
      {codeTv && <EncartCodeTv tv={codeTv} chambre={r.chambre_numero} onFermer={() => setCodeTv(null)} />}
      {annuler && (
        <Modal titre="Annuler la réservation" sousTitre={r.code} icone={XCircle} couleur="rouge" onFermer={() => setAnnuler(false)}
          pied={<><BoutonPrincipal couleur="clair" onClick={() => setAnnuler(false)}>Retour</BoutonPrincipal><BoutonPrincipal couleur="rouge" onClick={confirmerAnnulation}>Annuler la réservation</BoutonPrincipal></>}>
          <Champ label="Motif de l'annulation (tracé dans le journal)"><ZoneTexte value={motif} onChange={(e) => setMotif(e.target.value)} /></Champ>
        </Modal>
      )}
    </Modal>
  );
}
