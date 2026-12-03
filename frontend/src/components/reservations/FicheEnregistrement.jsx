// Fiche d'enregistrement (GRC) : aperçu imprimable A4 / A5 (le ticket de caisse est remplacé par l'A5) + éditeur des accompagnants (10 au plus).
// Contient des données personnelles : le serveur la réserve à la direction (403 sinon).
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardSignature, Plus, Printer, Save, Trash2 } from "lucide-react";
import Modal from "../Modal";
import Chargement from "../Chargement";
import { Champ, Entree, Grille, Liste, Section } from "../Champs";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { get, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { dateFr, dateHeureFr } from "../../lib/format";
import { NATIONALITES, PIECES } from "../../lib/constantes";

const VIDE = { nom: "", prenom: "", date_naissance: "", nationalite: "", type_piece: "", numero_piece: "", lien: "" };

// Une ligne « libellé : valeur » de la fiche
const L = ({ l, v }) => <p className="py-0.5"><span className="text-slate-500">{l} : </span><b>{v || "—"}</b></p>;

// Document imprimable de la fiche (aperçu ET copie d'impression)
function Document({ f, acc, a5 }) {
  const c = f.client, r = f.reservation, h = f.hotel || {};
  const legal = [h.hotel_ifu && `IFU : ${h.hotel_ifu}`, h.hotel_rccm && `RCCM : ${h.hotel_rccm}`].filter(Boolean).join(" · ");
  return (
    <div className={`bg-white text-slate-900 ${a5 ? "text-[11px]" : "text-[13px]"}`}>
      <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2">
        <div><p className="text-lg font-bold">{h.hotel_nom}</p><p>{h.hotel_adresse}</p><p>{[h.hotel_telephone, h.hotel_email].filter(Boolean).join(" · ")}</p>{legal && <p className="text-slate-600">{legal}</p>}</div>
        <div className="text-right"><p className="text-base font-bold uppercase">Fiche d'enregistrement</p><p>Réservation {r.code}</p></div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <div className="rounded border border-slate-400 p-2">
          <p className="mb-1 font-bold uppercase text-slate-700">Client</p>
          <L l="Nom et prénom" v={`${(c.nom || "").toUpperCase()} ${c.prenom || ""}`.trim()} /><L l="Sexe" v={c.sexe} />
          <L l="Né(e) le" v={c.date_naissance ? dateFr(c.date_naissance) : ""} /><L l="Lieu de naissance" v={c.lieu_naissance} />
          <L l="Nationalité" v={c.nationalite} /><L l="Profession" v={c.profession} />
          <L l="Pièce d'identité" v={[c.type_piece, c.numero_piece].filter(Boolean).join(" n° ")} />
          <L l="Adresse" v={[c.adresse, c.ville, c.pays].filter(Boolean).join(", ")} />
          <L l="Téléphone" v={c.telephone} /><L l="E-mail" v={c.email} /><L l="Immatriculation" v={c.immatriculation} />
        </div>
        <div className="rounded border border-slate-400 p-2">
          <p className="mb-1 font-bold uppercase text-slate-700">Séjour</p>
          <L l="Chambre" v={`${f.chambre.numero} · ${f.chambre.nom}`} /><L l="Arrivée" v={dateFr(r.date_arrivee)} /><L l="Départ" v={dateFr(r.date_depart)} />
          <L l="Nuits" v={r.nuits} /><L l="Adultes / enfants" v={`${r.nb_adultes} / ${r.nb_enfants}`} /><L l="Motif du séjour" v={c.motif_sejour} />
          {f.entreprise && <L l="Facturé à" v={`${f.entreprise.nom} (${f.entreprise.code})`} />}
          <L l="Arrivée réelle" v={r.checkin_at ? dateHeureFr(r.checkin_at) : ""} />
        </div>
      </div>
      <div className="mt-2 rounded border border-slate-400 p-2">
        <p className="mb-1 font-bold uppercase text-slate-700">Accompagnants</p>
        {acc.length === 0 ? <p className="text-slate-500">Aucun accompagnant déclaré.</p> : (
          <table className="w-full border-collapse"><thead><tr>{["Nom et prénom", "Naissance", "Nationalité", "Pièce d'identité", "Lien"].map((t) => <th key={t} className="border border-slate-300 bg-slate-100 p-1 text-left">{t}</th>)}</tr></thead>
            <tbody>{acc.map((a, i) => <tr key={i}><td className="border border-slate-300 p-1">{`${a.nom.toUpperCase()} ${a.prenom || ""}`.trim()}</td><td className="border border-slate-300 p-1">{a.date_naissance ? dateFr(a.date_naissance) : ""}</td><td className="border border-slate-300 p-1">{a.nationalite}</td><td className="border border-slate-300 p-1">{[a.type_piece, a.numero_piece].filter(Boolean).join(" ")}</td><td className="border border-slate-300 p-1">{a.lien}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-6">
        <div><p className="font-semibold">Signature du client</p><div className="mt-1 h-16 border-b border-slate-500" /></div>
        <div><p className="font-semibold">Agent d'accueil : {f.agent_accueil || "—"}</p><div className="mt-1 h-16 border-b border-slate-500" /></div>
      </div>
      <p className="mt-3 text-[10px] text-slate-600">Les informations de cette fiche sont conservées par l'établissement et peuvent être communiquées aux autorités de police sur réquisition, conformément à la réglementation. Imprimée le {dateHeureFr(f.imprime_le)}.</p>
    </div>
  );
}

export default function FicheEnregistrement({ id, onFermer }) {
  const [f, setF] = useState(null);
  const [erreur, setErreur] = useState("");
  const [acc, setAcc] = useState([]);
  const [modifie, setModifie] = useState(false);

  // Charge la fiche (403 si le rôle ne voit pas les identités)
  useEffect(() => { get(`/reservations/${id}/fiche-enregistrement`).then((x) => { setF(x); setAcc(x.accompagnants || []); }).catch((e) => setErreur(e.message)); }, [id]);

  const maj = (i, k, v) => { setAcc((l) => l.map((a, j) => (j === i ? { ...a, [k]: v } : a))); setModifie(true); };
  const enregistrer = () => avecAvis("Enregistrement des accompagnants en cours…",
    () => put(`/reservations/${id}/accompagnants`, { accompagnants: acc.map((a) => ({ ...a, date_naissance: a.date_naissance || null })) }).then((r) => { setAcc(r.accompagnants); setModifie(false); }),
    "Accompagnants enregistrés.").catch(() => {});

  const a5 = f?.format_impression !== "A4"; // A5 pour A5 et tickets ; A4 seulement si choisi
  return (
    <Modal titre="Fiche d'enregistrement" sousTitre={f?.reservation.code} icone={ClipboardSignature} couleur="violet" taille="apercu" onFermer={onFermer} modifie={f ? modifie : undefined}
      pied={f && <>
        <BoutonPrincipal couleur="clair" icone={Save} disabled={!modifie} onClick={enregistrer}>Enregistrer les accompagnants</BoutonPrincipal>
        <BoutonPrincipal icone={Printer} disabled={modifie} onClick={() => window.print()}>Imprimer</BoutonPrincipal></>}>
      {erreur ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{erreur}</p> : !f ? <Chargement /> : (
        <div className="space-y-4">
          <Section titre="Accompagnants (10 au plus)" icone={Plus} couleur="violet">
            {acc.map((a, i) => (
              <div key={i} className="mb-3 rounded-lg border bg-slate-50 p-2">
                <Grille colonnes={3}>
                  <Champ label="Nom" requis><Entree value={a.nom} onChange={(e) => maj(i, "nom", e.target.value)} /></Champ>
                  <Champ label="Prénom"><Entree value={a.prenom} onChange={(e) => maj(i, "prenom", e.target.value)} /></Champ>
                  <Champ label="Date de naissance"><Entree type="date" value={a.date_naissance || ""} onChange={(e) => maj(i, "date_naissance", e.target.value)} /></Champ>
                  <Champ label="Nationalité"><Liste value={a.nationalite} vide="—" options={NATIONALITES} onChange={(e) => maj(i, "nationalite", e.target.value)} /></Champ>
                  <Champ label="Type de pièce"><Liste value={a.type_piece} vide="—" options={PIECES} onChange={(e) => maj(i, "type_piece", e.target.value)} /></Champ>
                  <Champ label="N° de pièce"><Entree value={a.numero_piece} onChange={(e) => maj(i, "numero_piece", e.target.value)} /></Champ>
                  <Champ label="Lien avec le client"><Entree value={a.lien} placeholder="Conjoint, enfant, collègue…" onChange={(e) => maj(i, "lien", e.target.value)} /></Champ>
                </Grille>
                <div className="mt-1 text-right"><BoutonIcone icone={Trash2} couleur="rouge" titre="Retirer cet accompagnant" onClick={() => { setAcc((l) => l.filter((_, j) => j !== i)); setModifie(true); }} /></div>
              </div>
            ))}
            <BoutonPrincipal couleur="clair" icone={Plus} disabled={acc.length >= 10} onClick={() => { setAcc((l) => [...l, { ...VIDE }]); setModifie(true); }}>Ajouter un accompagnant</BoutonPrincipal>
          </Section>
          <div className="mx-auto overflow-x-auto rounded border p-3 shadow-sm" style={{ maxWidth: a5 ? "148mm" : "210mm" }}><Document f={f} acc={acc.filter((a) => a.nom)} a5={a5} /></div>
          {/* Copie d'impression hors de #root : seule la fiche est imprimée */}
          {createPortal(
            <div id="zone-impression" className="print-only">
              <style>{`@media print { #root { display: none !important; } #zone-impression { display: block !important; } @page { size: ${a5 ? "A5" : "A4"}; margin: ${a5 ? "8mm" : "12mm"}; } }`}</style>
              <Document f={f} acc={acc.filter((a) => a.nom)} a5={a5} />
            </div>, document.body)}
        </div>
      )}
    </Modal>
  );
}
