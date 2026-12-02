// Onglet « Équipe » : tableau du personnel (noms ou alias selon le rôle) + création / modification des comptes.
import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { dateFr } from "../../lib/format";
import { ROLES } from "../../lib/constantes";
import DataTable from "../DataTable";
import Chargement from "../Chargement";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../Boutons";
import FichePersonnel from "./FichePersonnel";

// Ancienneté en années / mois à partir de la date d'embauche
function anciennete(iso) {
  if (!iso) return "—";
  const mois = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / (30.44 * 86400000)));
  return mois >= 12 ? `${Math.floor(mois / 12)} an(s) ${mois % 12} mois` : `${mois} mois`;
}

export default function Equipe() {
  const { peut } = useAuth();
  const gerer = peut("utilisateurs", true);
  const [lignes, setLignes] = useState(null);
  const [fiche, setFiche] = useState(undefined); // undefined = fermée, null = création, objet = modification
  const charger = useCallback(() => get("/personnel").then((l) => { setLignes(l); return l.length; }), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!lignes) return <Chargement />;
  const colonnes = [
    { cle: "nom_affiche", titre: "Nom", type: "texte" },
    { cle: "role", titre: "Rôle", type: "texte", valeur: (p) => ROLES[p.role] || p.role, rendu: (p) => ROLES[p.role] || p.role },
    { cle: "poste", titre: "Poste", type: "texte" },
    { cle: "email", titre: "E-mail", type: "texte", rendu: (p) => p.email || "••••••" },
    { cle: "telephone", titre: "Téléphone", type: "texte", rendu: (p) => p.telephone || "••••••" },
    { cle: "date_embauche", titre: "Ancienneté", type: "date", rendu: (p) => anciennete(p.date_embauche) },
    { cle: "actif", titre: "Compte", type: "texte", valeur: (p) => (p.actif ? "Actif" : "Désactivé"), rendu: (p) => (p.actif
      ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">✓ Actif</span>
      : <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">⏸ Désactivé</span>) },
    ...(gerer ? [{ cle: "a", titre: "Actions", actions: true, rendu: (p) => <BoutonIcone icone={Pencil} titre="Modifier le compte" couleur="bleu" onClick={() => setFiche(p)} /> }] : []),
  ];
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <BoutonActualiser onActualiser={charger} libelle="Équipe" />
        {gerer && <BoutonPrincipal icone={Plus} onClick={() => setFiche(null)}>Nouveau membre</BoutonPrincipal>}
        <p className="ml-auto text-xs text-slate-500">{lignes.some((p) => p.anonymise) ? "Identités anonymisées pour votre rôle." : `${lignes.length} membre(s)`}</p>
      </div>
      <DataTable colonnes={colonnes} lignes={lignes} />
      {fiche !== undefined && <FichePersonnel personne={fiche} onFermer={() => setFiche(undefined)} onEnregistre={() => { setFiche(undefined); charger(); }} />}
    </div>
  );
}
