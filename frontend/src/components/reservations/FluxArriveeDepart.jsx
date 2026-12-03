// Enregistrement de l'arrivée (check-in) et du départ (check-out), partagé par « Arrivées et départs » et le détail d'une réservation.
//  - Arrivée : si la fiche client est incomplète (409), ouvre une fiche rapide à compléter puis réessaie ; chambre pas prête = message du serveur.
//  - Départ : si un solde est dû (409), propose l'encaissement immédiat puis le départ ; la direction peut forcer après confirmation.
//    Après le départ, affiche les fiches de ménage / mini-bar créées et leur agent.
import React, { useState } from "react";
import { CheckCircle2, ClipboardSignature, IdCard, Save, Sparkles, Wallet } from "lucide-react";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import EncaisserModal from "../paiements/EncaisserModal";
import Confirmer from "../paiements/Confirmer";
import FicheEnregistrement from "./FicheEnregistrement";
import EncartCodeTv from "./EncartCodeTv";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { fcfa } from "../../lib/format";
import { useAuth } from "../../lib/auth";
import { NATIONALITES, PIECES, TYPES_SERVICE } from "../../lib/constantes";

// Fiche rapide : seuls les champs exigés pour l'arrivée (les valeurs masquées par l'anonymisation ne sont jamais renvoyées)
function FicheRapide({ clientId, onFermer, onFait }) {
  const [c, setC] = useState(null);
  const [f, setF] = useState({});
  const [erreur, setErreur] = useState("");
  React.useEffect(() => { get(`/clients/${clientId}`).then((x) => { setC(x); setF({ nom: x.nom || "", prenom: x.prenom || "", nationalite: x.nationalite || "", type_piece: x.type_piece || "", numero_piece: x.numero_piece === "••••••" ? "" : x.numero_piece || "", telephone: x.telephone === "••••••" ? "" : x.telephone || "" }); }).catch((e) => setErreur(e.message)); }, [clientId]);
  const maj = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const enregistrer = async () => {
    const corps = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
    try { await avecAvis("Enregistrement de la fiche en cours…", () => put(`/clients/${clientId}`, corps), "Fiche client enregistrée."); onFait(); } catch (e) { setErreur(e.message); }
  };
  return (
    <Modal titre="Fiche de renseignements à compléter" sousTitre={c?.nom_affiche} icone={IdCard} couleur="orange" taille="xl" onFermer={onFermer}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer}>Enregistrer et continuer</BoutonPrincipal></>}>
      <p className="mb-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">L'arrivée exige une fiche complète : nom, pièce d'identité, nationalité et téléphone.</p>
      {erreur && <p className="mb-3 rounded-lg bg-rose-50 p-2 text-sm font-medium text-rose-700">{erreur}</p>}
      <Grille>
        {!c?.anonymise && <Champ label="Nom" requis><Entree value={f.nom || ""} onChange={(e) => maj("nom", e.target.value)} /></Champ>}
        {!c?.anonymise && <Champ label="Prénom"><Entree value={f.prenom || ""} onChange={(e) => maj("prenom", e.target.value)} /></Champ>}
        <Champ label="Nationalité" requis><Liste value={f.nationalite || ""} onChange={(e) => maj("nationalite", e.target.value)} vide="— Choisir —" options={NATIONALITES} /></Champ>
        <Champ label="Type de pièce" requis><Liste value={f.type_piece || ""} onChange={(e) => maj("type_piece", e.target.value)} vide="— Choisir —" options={PIECES} /></Champ>
        <Champ label="N° de pièce" requis><Entree value={f.numero_piece || ""} onChange={(e) => maj("numero_piece", e.target.value)} /></Champ>
        <Champ label="Téléphone" requis><Entree value={f.telephone || ""} onChange={(e) => maj("telephone", e.target.value)} /></Champ>
      </Grille>
    </Modal>
  );
}

export function useFlux(apres) {
  const { user } = useAuth();
  const direction = ["super_admin", "admin", "gerant"].includes(user.role);
  const [fiche, setFiche] = useState(null);   // réservation dont la fiche client est à compléter
  const [solde, setSolde] = useState(null);   // réservation à solder avant le départ
  const [encaisse, setEncaisse] = useState(null);
  const [forcer, setForcer] = useState(null);
  const [resultat, setResultat] = useState(null);
  const [grc, setGrc] = useState(null);       // réservation dont la fiche d'enregistrement est proposée après l'arrivée

  const [codeTv, setCodeTv] = useState(null);  // résultat du code TV généré à l'arrivée : {tv, chambre}

  const arrivee = async (r) => {
    try {
      const res = await avecAvis("Enregistrement de l'arrivée en cours…", () => post(`/reservations/${r.id}/arrivee`), `Arrivée enregistrée (${r.code}).`);
      setFiche(null); apres?.();
      if (res?.tv?.actif) setCodeTv({ tv: res.tv, chambre: res.chambre_numero }); // code TV : confirmation d'envoi ou code à communiquer
      if (direction) setGrc(r); // la fiche contient des données personnelles : proposée à la direction seulement
    } catch (e) { if (e.statut === 409 && /fiche/i.test(e.message)) setFiche(r); }
  };
  const depart = async (r, options) => {
    try {
      const res = await avecAvis("Enregistrement du départ en cours…", () => post(`/reservations/${r.id}/depart`, {}, options?.forcer ? { forcer: true } : undefined), `Départ enregistré (${r.code}).`);
      setSolde(null); setForcer(null); setEncaisse(null); setResultat(res); apres?.();
    } catch (e) { if (e.statut === 409 && /solde/i.test(e.message)) setSolde(r); }
  };

  const element = (
    <>
      {codeTv && <EncartCodeTv tv={codeTv.tv} chambre={codeTv.chambre} onFermer={() => setCodeTv(null)} />}
      {fiche && <FicheRapide clientId={fiche.client_id} onFermer={() => setFiche(null)} onFait={() => arrivee(fiche)} />}
      {solde && !encaisse && !forcer && (
        <Modal titre="Solde à régler avant le départ" sousTitre={`${solde.code} · ${solde.client}`} icone={Wallet} couleur="orange" onFermer={() => setSolde(null)}
          pied={<>
            <BoutonPrincipal couleur="clair" onClick={() => setSolde(null)}>Annuler</BoutonPrincipal>
            {direction && <BoutonPrincipal couleur="nuit" onClick={() => setForcer(solde)}>Forcer le départ</BoutonPrincipal>}
            <BoutonPrincipal couleur="vert" icone={Wallet} onClick={() => setEncaisse(solde)}>Encaisser puis partir</BoutonPrincipal></>}>
          <p className="text-sm text-slate-700">Le client doit encore <b>{fcfa(solde.solde)}</b>. Encaissez le solde maintenant : le départ sera enregistré ensuite.</p>
        </Modal>
      )}
      {encaisse && <EncaisserModal reservation={{ id: encaisse.id, code: encaisse.code, solde: encaisse.solde }} onFermer={() => setEncaisse(null)} onFait={() => depart(encaisse)} />}
      {forcer && <Confirmer titre="Forcer le départ ?" texte={`Le départ sera enregistré malgré un solde impayé de ${fcfa(forcer.solde)}. Cette action est tracée dans le journal.`} libelleOk="Forcer le départ" onOk={() => depart(forcer, { forcer: true })} onFermer={() => setForcer(null)} />}
      {grc && !grc.ouvrir && (
        <Modal titre="Arrivée enregistrée" sousTitre={grc.code} icone={CheckCircle2} couleur="vert" onFermer={() => setGrc(null)}
          pied={<><BoutonPrincipal couleur="clair" onClick={() => setGrc(null)}>Plus tard</BoutonPrincipal>
            <BoutonPrincipal icone={ClipboardSignature} onClick={() => setGrc({ ...grc, ouvrir: true })}>Imprimer la fiche d'enregistrement</BoutonPrincipal></>}>
          <p className="text-sm text-slate-700">Le client peut signer sa fiche d'enregistrement : imprimez-la maintenant.</p>
        </Modal>
      )}
      {grc?.ouvrir && <FicheEnregistrement id={grc.id} onFermer={() => setGrc(null)} />}
      {resultat && (
        <Modal titre="Départ enregistré" sousTitre={resultat.code} icone={CheckCircle2} couleur="vert" onFermer={() => setResultat(null)} pied={<BoutonPrincipal onClick={() => setResultat(null)}>Fermer</BoutonPrincipal>}>
          <p className="mb-2 text-sm">La chambre <b>{resultat.chambre}</b> passe en nettoyage. Fiches créées automatiquement :</p>
          <ul className="space-y-1">
            {(resultat.services_crees || []).map((s) => (
              <li key={s.id} className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm"><Sparkles className="h-4 w-4 text-emerald-700" />{TYPES_SERVICE[s.type] || s.type} <span className="ml-auto text-slate-600">{s.agent || "non affecté"}</span></li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
  return { arrivee, depart, element };
}
