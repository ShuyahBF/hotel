// Rubrique « Mini-bar » : catalogue des articles (prix, dotation standard, actif), lignes modifiables et ajout.
import React, { useCallback, useEffect, useState } from "react";
import { Plus, Save } from "lucide-react";
import { get, post, put } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Grille, Section } from "../Champs";

export default function MiniBar({ ecriture }) {
  const [lignes, setLignes] = useState(null);
  const [edits, setEdits] = useState({}); // modifications non enregistrées par id d'article
  const [nouveau, setNouveau] = useState({ nom: "", categorie: "Boissons", prix: "", dotation: 2 });
  const charger = useCallback(() => get("/minibar/articles").then((l) => { setLignes(l); setEdits({}); return l.length; }), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!lignes) return <Chargement />;
  const val = (a, k) => (edits[a.id]?.[k] ?? a[k]);
  const maj = (a, k, v) => setEdits((e) => ({ ...e, [a.id]: { ...(e[a.id] || {}), [k]: v } }));
  const corps = (a) => ({ nom: val(a, "nom"), categorie: val(a, "categorie"), prix: parseInt(val(a, "prix"), 10) || 0, dotation: parseInt(val(a, "dotation"), 10) || 0, actif: val(a, "actif") });
  const sauver = (a) => avecAvis("Enregistrement de l'article en cours…", () => put(`/minibar/articles/${a.id}`, corps(a)), "Article enregistré.").then(charger).catch(() => {});
  const ajouter = () => avecAvis("Ajout de l'article en cours…", () => post("/minibar/articles", { ...nouveau, prix: parseInt(nouveau.prix, 10) || 0, dotation: parseInt(nouveau.dotation, 10) || 0 }), "Article ajouté.")
    .then(() => { setNouveau({ nom: "", categorie: "Boissons", prix: "", dotation: 2 }); return charger(); }).catch(() => {});
  const champ = (a, k, type = "text", w = "w-36") => (ecriture ? <input type={type} value={val(a, k)} onChange={(e) => maj(a, k, e.target.value)} className={`${w} rounded-md border px-2 py-1 ${type === "number" ? "text-right" : ""}`} aria-label={k} /> : val(a, k));
  const colonnes = [
    { cle: "nom", titre: "Article", type: "texte", rendu: (a) => champ(a, "nom", "text", "w-48") },
    { cle: "categorie", titre: "Catégorie", type: "texte", rendu: (a) => champ(a, "categorie") },
    { cle: "prix", titre: "Prix (FCFA)", type: "montant", rendu: (a) => champ(a, "prix", "number", "w-24") },
    { cle: "dotation", titre: "Dotation", type: "nombre", rendu: (a) => champ(a, "dotation", "number", "w-16") },
    { cle: "actif", titre: "Actif", type: "texte", valeur: (a) => (a.actif ? "Oui" : "Non"), rendu: (a) => <input type="checkbox" className="h-5 w-5" disabled={!ecriture} checked={val(a, "actif")} onChange={(e) => maj(a, "actif", e.target.checked)} aria-label="Article actif" /> },
    ...(ecriture ? [{ cle: "a", titre: "Actions", actions: true, rendu: (a) => <BoutonIcone icone={Save} titre="Enregistrer l'article" couleur="bleu" disabled={!edits[a.id]} onClick={() => sauver(a)} /> }] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><BoutonActualiser onActualiser={charger} libelle="Articles du mini-bar" /><p className="text-xs text-slate-500">La dotation est la quantité remise dans chaque mini-bar.</p></div>
      <DataTable colonnes={colonnes} lignes={lignes} />
      {ecriture && (
        <Section titre="Ajouter un article" icone={Plus} couleur="vert">
          <Grille colonnes={3}>
            <Champ label="Nom" requis><Entree value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} /></Champ>
            <Champ label="Prix (FCFA)" requis><Entree type="number" min="0" value={nouveau.prix} onChange={(e) => setNouveau({ ...nouveau, prix: e.target.value })} /></Champ>
            <Champ label="Dotation"><Entree type="number" min="0" value={nouveau.dotation} onChange={(e) => setNouveau({ ...nouveau, dotation: e.target.value })} /></Champ>
          </Grille>
          <div className="mt-3"><BoutonPrincipal icone={Plus} disabled={nouveau.nom.trim().length < 2 || nouveau.prix === ""} onClick={ajouter}>Ajouter</BoutonPrincipal></div>
        </Section>)}
    </div>
  );
}
