// Comptes entreprises (City Ledger) : liste triable avec encours et plafond, recherche, création / modification, fiche détaillée.
import React, { useCallback, useEffect, useState } from "react";
import { Building2, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { get } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Entree } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import FormEntreprise from "../../components/entreprises/FormEntreprise";
import FicheEntreprise from "../../components/entreprises/FicheEntreprise";
import { fcfa } from "../../lib/format";

export default function Entreprises() {
  const { peut, user } = useAuth();
  const [liste, setListe] = useState(null);
  const [q, setQ] = useState("");
  const [fiche, setFiche] = useState(null); // identifiant de l'entreprise ouverte
  const [form, setForm] = useState(null); // null | {} (création) | entreprise (modification)
  const peutEcrire = peut("entreprises", true);

  // Charge la liste (retourne le nombre d'entreprises pour le toast de résultat)
  const charger = useCallback(async (texte = q) => { const r = await get("/entreprises", { q: texte }); setListe(r); return r.length; }, [q]);
  useEffect(() => { const t = setTimeout(() => charger(q).catch((e) => toast.error(e.message)), 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const colonnes = [
    { cle: "code", titre: "Code", type: "texte", rendu: (e) => <b className="text-brand">{e.code}</b> },
    { cle: "nom", titre: "Entreprise", type: "texte", rendu: (e) => <span className={e.actif === false ? "text-slate-400 line-through" : "font-medium"}>{e.nom}</span> },
    { cle: "contact_nom", titre: "Contact", type: "texte" },
    { cle: "encours", titre: "Encours", type: "montant", total: true, rendu: (e) => <span className={e.encours > 0 ? "font-semibold text-rose-700" : ""}>{fcfa(e.encours)}</span> },
    { cle: "plafond", titre: "Plafond", type: "montant", rendu: (e) => (e.plafond ? fcfa(e.plafond) : "Illimité") },
    { cle: "nb_impayees", titre: "Impayées", type: "nombre", total: true },
    { cle: "actions", titre: "Actions", actions: true, rendu: (e) => peutEcrire && <BoutonIcone icone={Pencil} titre="Modifier l'entreprise" couleur="bleu" onClick={(ev) => { ev.stopPropagation(); setForm(e); }} /> },
  ];

  return (
    <div>
      <PageEntete icone={Building2} couleur="bleu" titre="Comptes Entreprises" description="Facturation différée : séjours facturés aux entreprises, encours et règlements">
        <BoutonActualiser libelle="Entreprises" onActualiser={() => charger()} resultat={(n) => `Entreprises actualisées : ${n} compte(s).`} />
        {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setForm({})}>Nouvelle entreprise</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 max-w-md"><Entree icone={Search} aria-label="Rechercher une entreprise" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom de l'entreprise…" /></div>
      {!liste ? <Chargement /> : <DataTable colonnes={colonnes} lignes={liste} onLigne={(e) => setFiche(e.id)} vide="Aucune entreprise." />}
      {fiche && <FicheEntreprise id={fiche} role={user?.role} peutEcrire={peutEcrire} onFermer={() => setFiche(null)} onModifier={(e) => { setFiche(null); setForm(e); }} onChange={() => charger().catch(() => {})} />}
      {form && <FormEntreprise key={form.id || "nouvelle"} entreprise={form.id ? form : null} onFermer={() => setForm(null)} onEnregistre={(e) => { setForm(null); charger().catch(() => {}); if (e?.id) setFiche(e.id); }} />}
    </div>
  );
}
