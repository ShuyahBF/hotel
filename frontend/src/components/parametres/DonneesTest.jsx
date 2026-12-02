// Rubrique « Données de test » : visible et active UNIQUEMENT pour le super-administrateur.
// Génération et suppression des données de démonstration (seules les lignes marquées « test » sont touchées).
import React, { useCallback, useEffect, useState } from "react";
import { Copy, DatabaseZap, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { get, post } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { nombre } from "../../lib/format";
import Modal from "../Modal";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import { BoutonActualiser, BoutonPrincipal } from "../Boutons";
import { Champ, Entree } from "../Champs";

const LIBELLES = { chambres: "Chambres", clients: "Clients", reservations: "Réservations", factures: "Factures", paiements: "Paiements", services: "Prestations", conversations: "Conversations", messages: "Messages", personnel: "Personnel", pointages: "Pointages", plannings: "Plannings" };

export default function DonneesTest() {
  const [etat, setEtat] = useState(null);
  const [mdp, setMdp] = useState(null);       // mot de passe des comptes de test, affiché une seule fois
  const [confirmer, setConfirmer] = useState(false);
  const [saisie, setSaisie] = useState("");
  const [resultat, setResultat] = useState(null);
  const charger = useCallback(() => get("/admin/donnees-test").then((e) => { setEtat(e); return Object.values(e.compteurs).reduce((a, b) => a + b, 0); }), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!etat) return <Chargement />;

  const generer = async () => {
    try {
      const r = await avecAvis("Patientez… génération des données de test en cours (quelques secondes)", () => post("/admin/donnees-test/generer"), "Données de test générées.");
      setMdp(r.mot_de_passe_comptes_test); setResultat(null); await charger();
    } catch { /* signalé */ }
  };
  const supprimer = async () => {
    try {
      const r = await avecAvis("Patientez… suppression des données de test en cours", () => post("/admin/donnees-test/supprimer", { confirmation: saisie }), "Données de test supprimées.");
      setResultat(r); setConfirmer(false); setSaisie(""); await charger();
    } catch { /* signalé */ }
  };
  const lignes = Object.entries(etat.compteurs).map(([k, v]) => ({ id: k, table: LIBELLES[k] || k, nombre: v }));
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300">Seul le super-administrateur peut générer ou supprimer les données de test. La suppression ne touche jamais les données réelles saisies par l'hôtel.</div>
      <div className="flex flex-wrap items-center gap-2 boutons-distincts">
        <BoutonActualiser onActualiser={charger} libelle="Données de test" />
        <BoutonPrincipal icone={DatabaseZap} couleur="vert" disabled={etat.presentes} onClick={generer}>Générer les données de test</BoutonPrincipal>
        <BoutonPrincipal icone={Trash2} couleur="rouge" disabled={!etat.presentes} onClick={() => setConfirmer(true)}>Supprimer les données de test</BoutonPrincipal>
      </div>
      {etat.presentes && <p className="text-xs text-slate-500">Des données de test sont présentes : supprimez-les avant d'en générer de nouvelles.</p>}
      <DataTable colonnes={[{ cle: "table", titre: "Table", type: "texte" }, { cle: "nombre", titre: "Lignes de test", type: "nombre", total: true, rendu: (l) => nombre(l.nombre) }]} lignes={lignes} sansDefilement />
      {resultat && (
        <div className="rounded-xl bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200"><h4 className="font-semibold text-nuit">Résultat de la suppression</h4>
          <p>Supprimées : {Object.entries(resultat.supprimees).filter(([, v]) => v).map(([k, v]) => `${LIBELLES[k] || k} ${v}`).join(", ") || "rien"}.</p>
          <p className="text-slate-600">Conservées (liées à des données réelles) : {Object.keys(resultat.conservees).length ? Object.entries(resultat.conservees).map(([k, v]) => `${LIBELLES[k] || k} ${v}`).join(", ") : "aucune"}.</p></div>)}

      {mdp && (
        <Modal titre="Mot de passe des comptes de test" icone={DatabaseZap} couleur="orange" onFermer={() => setMdp(null)}>
          <p className="mb-2 rounded-lg bg-rose-50 p-2 text-sm font-medium text-rose-800">Notez-le maintenant : il ne sera plus affiché.</p>
          <p className="mb-2 text-sm text-slate-600">À utiliser avec les comptes se terminant par @hotel-demo.test.</p>
          <div className="flex items-center gap-2"><code className="flex-1 rounded-lg bg-slate-100 px-3 py-2 font-mono text-base">{mdp}</code>
            <BoutonPrincipal icone={Copy} couleur="clair" onClick={() => navigator.clipboard?.writeText(mdp).then(() => toast.success("Mot de passe copié.")).catch(() => toast.error("Copie impossible : recopiez-le à la main."))}>Copier</BoutonPrincipal></div>
        </Modal>)}
      {confirmer && (
        <Modal titre="Supprimer les données de test" icone={Trash2} couleur="rouge" onFermer={() => setConfirmer(false)}
          pied={<BoutonPrincipal icone={Trash2} couleur="rouge" disabled={saisie !== "SUPPRIMER"} onClick={supprimer}>Supprimer définitivement</BoutonPrincipal>}>
          <p className="mb-3 text-sm">Cette action supprime toutes les données de test (chambres, clients, séjours, factures, messages, comptes @hotel-demo.test…). Tapez <b>SUPPRIMER</b> pour confirmer.</p>
          <Champ label="Confirmation" requis><Entree value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="SUPPRIMER" autoFocus /></Champ>
        </Modal>)}
    </div>
  );
}
