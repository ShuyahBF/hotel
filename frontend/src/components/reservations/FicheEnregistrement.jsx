// Fiche de police (modèle officiel) : préremplie depuis la fiche client et le séjour, complétée à l'arrivée,
// avec scans / photos de la pièce d'identité (stockage privé) et impression A4 fidèle au modèle.
// Contient des données personnelles : le serveur la réserve à la direction (403 sinon).
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, CreditCard, Eye, FileText, Hotel, IdCard, MapPin, Paperclip, PenLine, Printer, Save, ShieldCheck, Trash2, User, Plane } from "lucide-react";
import Modal from "../Modal";
import Chargement from "../Chargement";
import { Champ, Entree, Grille, Interrupteur, Liste, Section } from "../Champs";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { api, del, envoyerFichier, get, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { dateFr } from "../../lib/format";
import { NATIONALITES } from "../../lib/constantes";

// Listes fermées du modèle (mêmes valeurs que le serveur : routes/police.py)
const SITUATIONS = [{ valeur: "celibataire", libelle: "Célibataire" }, { valeur: "marie", libelle: "Marié(e)" }, { valeur: "autre", libelle: "Autre" }];
const PIECES = [{ valeur: "cnib", libelle: "CNIB" }, { valeur: "passeport", libelle: "Passeport" }, { valeur: "carte_consulaire", libelle: "Carte consulaire" }, { valeur: "autre", libelle: "Autre" }];
const TRANSPORTS = [{ valeur: "avion", libelle: "Avion" }, { valeur: "vehicule", libelle: "Véhicule personnel" }, { valeur: "commun", libelle: "Transport en commun" }];
const MOTIFS = [{ valeur: "tourisme", libelle: "Tourisme" }, { valeur: "affaires", libelle: "Affaires" }, { valeur: "mission", libelle: "Mission" }, { valeur: "conference", libelle: "Conférence / séminaire" },
  { valeur: "famille", libelle: "Famille / privé" }, { valeur: "transit", libelle: "Transit" }, { valeur: "autre", libelle: "Autre" }];
const REGLEMENTS = [{ valeur: "especes", libelle: "Espèces" }, { valeur: "mobile_money", libelle: "Mobile money" }, { valeur: "carte", libelle: "Carte bancaire" }, { valeur: "virement", libelle: "Virement" }];

// Libellé d'une valeur de liste fermée (pour l'impression)
const lib = (liste, v) => liste.find((o) => o.valeur === v)?.libelle || "";
// Case cochée ou vide dans le document imprimé
const Case = ({ coche, children }) => <span className="mr-3 inline-flex items-center gap-1"><span className="inline-block h-3 w-3 border border-slate-700 text-center text-[10px] leading-3">{coche ? "✕" : ""}</span>{children}</span>;
// Ligne « libellé : valeur » du document (pointillés si vide, à compléter à la main)
const L = ({ l, v }) => <p className="py-0.5"><span className="text-slate-600">{l} : </span><b>{v || "………………………"}</b></p>;
// Intitulé de section numérotée du modèle
const T = ({ children }) => <p className="mb-1 mt-2 border-b border-slate-700 font-bold uppercase">{children}</p>;

// Document imprimable A4 (aperçu ET copie d'impression), calqué sur le modèle officiel
function Document({ d }) {
  const f = d.fiche, h = d.hotel || {};
  return (
    <div className="bg-white text-[12px] text-slate-900">
      {/* Établissement et numéros */}
      <div className="border-b-2 border-slate-800 pb-2 text-center">
        <p className="text-sm font-bold uppercase">Fiche de renseignements — Police</p>
        <p className="text-base font-bold">{h.hotel_nom}{h.hotel_categorie ? ` · ${h.hotel_categorie}` : ""}</p>
        <p>{[h.hotel_adresse, h.hotel_telephone].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="mt-2 flex justify-between"><L l="N° d'enregistrement" v={d.numero_enregistrement} /><L l="N° de chambre" v={d.chambre} /></div>

      <T>1. Identité</T>
      <div className="grid grid-cols-2 gap-x-4">
        <L l="Nom" v={f.nom} /><L l="Prénoms" v={f.prenoms} />
        <L l="Né(e) le" v={f.date_naissance ? dateFr(f.date_naissance) : ""} /><L l="Lieu de naissance" v={f.lieu_naissance} />
        <L l="Nationalité" v={f.nationalite} /><L l="Profession" v={f.profession} />
        <L l="Père" v={f.pere} /><L l="Mère" v={f.mere} />
      </div>
      <p className="py-0.5"><span className="text-slate-600">Situation matrimoniale : </span>{SITUATIONS.map((s) => <Case key={s.valeur} coche={f.situation_matrimoniale === s.valeur}>{s.libelle}</Case>)}</p>

      <T>2. Pièce d'identité</T>
      <p className="py-0.5"><span className="text-slate-600">Nature : </span>{PIECES.map((s) => <Case key={s.valeur} coche={f.nature_piece === s.valeur}>{s.valeur === "autre" && f.nature_piece_autre ? `Autre (${f.nature_piece_autre})` : s.libelle}</Case>)}</p>
      <div className="grid grid-cols-2 gap-x-4">
        <L l="N°" v={f.numero_piece} /><L l="Délivrée le" v={f.piece_delivree_le ? dateFr(f.piece_delivree_le) : ""} />
        <L l="Délivrée à" v={f.piece_delivree_a} /><L l="Valable jusqu'au" v={f.piece_valable_jusqu ? dateFr(f.piece_valable_jusqu) : ""} />
      </div>

      <T>3. Coordonnées et résidence</T>
      <div className="grid grid-cols-2 gap-x-4">
        <L l="Domicile habituel" v={f.domicile} /><L l="Adresse" v={f.adresse} /><L l="Téléphone" v={f.telephone} /><L l="E-mail" v={f.email} />
      </div>

      <T>4. Séjour</T>
      <div className="grid grid-cols-2 gap-x-4">
        <L l="Venant de" v={f.venant_de} /><L l="Allant à" v={f.allant_a} />
        <L l="Date d'arrivée" v={f.date_arrivee ? dateFr(f.date_arrivee) : ""} /><L l="Heure" v={f.heure_arrivee} />
        <L l="Date de départ prévue" v={f.date_depart ? dateFr(f.date_depart) : ""} /><L l="Adultes / enfants" v={`${f.nb_adultes} / ${f.nb_enfants}`} />
      </div>
      <p className="py-0.5"><span className="text-slate-600">Moyen de transport : </span>{TRANSPORTS.map((s) => <Case key={s.valeur} coche={f.transport === s.valeur}>{s.libelle}</Case>)}{f.immatriculation && <b>Immat. {f.immatriculation}</b>}</p>
      <p className="py-0.5"><span className="text-slate-600">Motif : </span>{MOTIFS.map((s) => <Case key={s.valeur} coche={f.motif === s.valeur}>{s.valeur === "autre" && f.motif_autre ? `Autre (${f.motif_autre})` : s.libelle}</Case>)}</p>

      <T>5. Règlement et engagement</T>
      <p className="py-0.5"><span className="text-slate-600">Mode de règlement : </span>{REGLEMENTS.map((s) => <Case key={s.valeur} coche={f.mode_reglement === s.valeur}>{s.libelle}</Case>)}</p>
      <L l="Organisme payeur" v={f.organisme_payeur} />
      <p className="mt-1 text-[11px]">Je certifie l'exactitude des renseignements ci-dessus et m'engage à respecter le règlement intérieur de l'établissement et à régler mon séjour. Ces informations peuvent être communiquées aux autorités de police sur réquisition.</p>

      {/* Signatures */}
      <p className="mt-3">Fait à <b>{f.fait_a || "……………………"}</b>, le <b>{f.fait_le ? dateFr(f.fait_le) : "……………………"}</b></p>
      <div className="mt-2 grid grid-cols-2 gap-8">
        <div><p className="font-semibold">Signature du client</p><div className="mt-1 h-16 border-b border-slate-600" /></div>
        <div><p className="font-semibold">Cachet et signature de l'établissement</p><div className="mt-1 h-16 border-b border-slate-600" /></div>
      </div>
    </div>
  );
}

export default function FicheEnregistrement({ id, onFermer }) {
  const [d, setD] = useState(null);          // réponse du serveur (hôtel, numéro, scans…)
  const [fiche, setFiche] = useState(null);  // fiche en cours de saisie
  const [erreur, setErreur] = useState("");
  const [modifie, setModifie] = useState(false);
  const [majClient, setMajClient] = useState(false);
  const fichierRef = useRef(null);
  const photoRef = useRef(null);

  // Charge la fiche préremplie (403 si le rôle ne voit pas les identités)
  const charger = () => get(`/reservations/${id}/fiche-police`).then((x) => { setD(x); setFiche(x.fiche); setModifie(false); }).catch((e) => setErreur(e.message));
  useEffect(() => { charger(); /* eslint-disable-next-line */ }, [id]);

  // Modifie un champ de la fiche
  const maj = (k, v) => { setFiche((f) => ({ ...f, [k]: v })); setModifie(true); };
  // Raccourcis de champs : texte, date, liste
  const txt = (k, label, extra = {}) => <Champ label={label}><Entree value={fiche[k] ?? ""} onChange={(e) => maj(k, e.target.value)} {...extra} /></Champ>;
  const dat = (k, label) => <Champ label={label}><Entree type="date" value={fiche[k] || ""} onChange={(e) => maj(k, e.target.value)} /></Champ>;
  const lst = (k, label, options) => <Champ label={label}><Liste value={fiche[k] || ""} vide="—" options={options} onChange={(e) => maj(k, e.target.value)} /></Champ>;

  // Enregistre la fiche (toast « en cours » puis résultat)
  const enregistrer = () => avecAvis("Enregistrement de la fiche de police en cours…",
    () => put(`/reservations/${id}/fiche-police`, { fiche, maj_client: majClient }).then((x) => { setD(x); setFiche(x.fiche); setModifie(false); setMajClient(false); return x; }),
    (x) => `Fiche enregistrée (n° ${x.numero_enregistrement}).`).catch(() => {});

  // Joint un scan ou une photo (image ou PDF)
  const joindre = (e) => {
    const fichier = e.target.files?.[0];
    e.target.value = "";
    if (!fichier) return;
    avecAvis("Envoi de la pièce d'identité en cours…", () => envoyerFichier(`/reservations/${id}/fiche-police/pieces`, fichier).then((x) => setD((o) => ({ ...o, pieces: x.pieces }))), "Pièce d'identité jointe.").catch(() => {});
  };
  // Affiche un scan : récupération authentifiée puis ouverture dans un nouvel onglet
  const voir = (p) => avecAvis("Ouverture de la pièce en cours…", async () => {
    const b = await api(`/pieces-identite/${p.id}`, { blob: true });
    const url = URL.createObjectURL(b);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, "Pièce ouverte.").catch(() => {});
  // Supprime un scan après confirmation
  const retirer = (p) => {
    if (!window.confirm(`Supprimer le scan « ${p.nom} » ?`)) return;
    avecAvis("Suppression en cours…", () => del(`/pieces-identite/${p.id}`).then((x) => setD((o) => ({ ...o, pieces: x.pieces }))), "Scan supprimé.").catch(() => {});
  };

  return (
    <Modal titre="Fiche de police" sousTitre={d ? `Réservation ${d.reservation} · chambre ${d.chambre}` : undefined} icone={IdCard} couleur="violet" taille="apercu" onFermer={onFermer} modifie={fiche ? modifie : undefined}
      pied={fiche && <>
        <BoutonPrincipal couleur="clair" icone={Save} disabled={!modifie} onClick={enregistrer}>Enregistrer</BoutonPrincipal>
        <BoutonPrincipal icone={Printer} disabled={modifie} onClick={() => window.print()}>Imprimer</BoutonPrincipal></>}>
      {erreur ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p> : !fiche ? <Chargement /> : (
        <div className="space-y-4">
          {/* Établissement et numéros */}
          <Section titre="Établissement" icone={Hotel} couleur="violet">
            <p className="text-sm"><b>{d.hotel.hotel_nom}</b>{d.hotel.hotel_categorie ? ` · ${d.hotel.hotel_categorie}` : ""}</p>
            <p className="text-xs text-slate-600">N° d'enregistrement : <b>{d.numero_enregistrement || "attribué à l'enregistrement"}</b> · Chambre <b>{d.chambre}</b></p>
          </Section>

          {/* 1. Identité */}
          <Section titre="1. Identité" icone={User} couleur="violet">
            <Grille>
              {txt("nom", "Nom")}{txt("prenoms", "Prénoms")}
              {dat("date_naissance", "Date de naissance")}{txt("lieu_naissance", "Lieu de naissance")}
              <Champ label="Nationalité"><Entree list="nationalites-police" value={fiche.nationalite} onChange={(e) => maj("nationalite", e.target.value)} /><datalist id="nationalites-police">{NATIONALITES.map((n) => <option key={n} value={n} />)}</datalist></Champ>
              {txt("profession", "Profession")}{txt("pere", "Nom du père")}{txt("mere", "Nom de la mère")}
              {lst("situation_matrimoniale", "Situation matrimoniale", SITUATIONS)}
            </Grille>
          </Section>

          {/* 2. Pièce d'identité + scans */}
          <Section titre="2. Pièce d'identité" icone={CreditCard} couleur="violet">
            <Grille>
              {lst("nature_piece", "Nature de la pièce", PIECES)}
              {fiche.nature_piece === "autre" && txt("nature_piece_autre", "Précisez la nature")}
              {txt("numero_piece", "Numéro")}{dat("piece_delivree_le", "Délivrée le")}
              {txt("piece_delivree_a", "Délivrée à")}{dat("piece_valable_jusqu", "Valable jusqu'au")}
            </Grille>
            {/* Scans et photos de la pièce (stockage privé) */}
            <div className="mt-3 rounded-lg border bg-white p-2">
              <p className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700"><ShieldCheck className="h-4 w-4 text-emerald-600" />Copie de la pièce (stockage privé, 4 fichiers au plus)</p>
              {d.pieces.length === 0 && <p className="text-xs text-slate-500">Aucun scan joint.</p>}
              <ul className="space-y-1">
                {d.pieces.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-sm">
                    <FileText className="h-4 w-4 text-slate-400" /><span className="min-w-0 flex-1 truncate">{p.nom}</span><span className="text-xs text-slate-400">{Math.round(p.taille / 1024)} Ko</span>
                    <BoutonIcone icone={Eye} titre="Voir le scan" couleur="bleu" onClick={() => voir(p)} />
                    <BoutonIcone icone={Trash2} titre="Supprimer le scan" couleur="rouge" onClick={() => retirer(p)} />
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                <input ref={fichierRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={joindre} />
                {/* capture : ouvre l'appareil photo du téléphone ou de la tablette */}
                <input ref={photoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={joindre} />
                <BoutonPrincipal couleur="clair" icone={Paperclip} disabled={d.pieces.length >= 4} onClick={() => fichierRef.current?.click()}>Joindre un scan</BoutonPrincipal>
                <BoutonPrincipal couleur="clair" icone={Camera} disabled={d.pieces.length >= 4} onClick={() => photoRef.current?.click()}>Prendre une photo</BoutonPrincipal>
              </div>
            </div>
          </Section>

          {/* 3. Coordonnées et résidence */}
          <Section titre="3. Coordonnées et résidence" icone={MapPin} couleur="violet">
            <Grille>{txt("domicile", "Domicile habituel (ville, pays)")}{txt("adresse", "Adresse")}{txt("telephone", "Téléphone", { type: "tel" })}{txt("email", "E-mail", { type: "email" })}</Grille>
          </Section>

          {/* 4. Séjour */}
          <Section titre="4. Séjour" icone={Plane} couleur="violet">
            <Grille>
              {txt("venant_de", "Venant de")}{txt("allant_a", "Allant à")}
              {dat("date_arrivee", "Date d'arrivée")}{txt("heure_arrivee", "Heure d'arrivée", { type: "time" })}
              {dat("date_depart", "Date de départ prévue")}
              <Champ label="Adultes"><Entree type="number" min="0" max="20" value={fiche.nb_adultes} onChange={(e) => maj("nb_adultes", Number(e.target.value) || 0)} /></Champ>
              <Champ label="Enfants"><Entree type="number" min="0" max="20" value={fiche.nb_enfants} onChange={(e) => maj("nb_enfants", Number(e.target.value) || 0)} /></Champ>
              {lst("transport", "Moyen de transport", TRANSPORTS)}{txt("immatriculation", "Immatriculation du véhicule")}
              {lst("motif", "Motif du séjour", MOTIFS)}{fiche.motif === "autre" && txt("motif_autre", "Précisez le motif")}
            </Grille>
          </Section>

          {/* 5. Règlement, engagement, signature */}
          <Section titre="5. Règlement et engagement" icone={PenLine} couleur="violet">
            <Grille>{lst("mode_reglement", "Mode de règlement", REGLEMENTS)}{txt("organisme_payeur", "Organisme payeur")}{txt("fait_a", "Fait à")}{dat("fait_le", "Fait le")}</Grille>
            <div className="mt-3"><Interrupteur checked={majClient} onChange={(v) => { setMajClient(v); setModifie(true); }} label="Mettre à jour la fiche client" aide="Recopie l'identité saisie ici dans la fiche du client (les champs vides n'effacent rien)." /></div>
          </Section>

          {/* Aperçu du document officiel */}
          <p className="text-xs text-slate-500">Aperçu (enregistrez avant d'imprimer) :</p>
          <div className="mx-auto overflow-x-auto rounded border p-3 shadow-sm" style={{ maxWidth: "210mm" }}><Document d={{ ...d, fiche }} /></div>
          {/* Copie d'impression hors de #root : seule la fiche est imprimée, en A4 */}
          {createPortal(
            <div id="zone-impression" className="print-only">
              <style>{"@media print { #root { display: none !important; } #zone-impression { display: block !important; } @page { size: A4; margin: 12mm; } }"}</style>
              <Document d={{ ...d, fiche }} />
            </div>, document.body)}
        </div>
      )}
    </Modal>
  );
}
