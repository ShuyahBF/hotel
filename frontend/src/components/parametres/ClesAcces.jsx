// Clés d'accès des appareils (connexion biométrique de l'application Hôtel Management Ressources).
// `toutes` = vue de l'administrateur (Paramètres : tous les agents) ; sinon, mes propres appareils (Mon compte).
// Retirer une clé déconnecte définitivement cet appareil du mode « clé d'accès » ; chaque retrait est tracé dans le journal d'audit.
import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { del, get } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { BoutonActualiser, BoutonIcone } from "../Boutons";
import Chargement from "../Chargement";
import DataTable from "../DataTable";
import { Section } from "../Champs";

const quand = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "Jamais");

export default function ClesAcces({ toutes = false }) {
  const [lignes, setLignes] = useState(null);
  const chemin = toutes ? "/admin/cles-acces" : "/moi/cles-acces";
  const charger = useCallback(() => get(chemin).then((r) => { setLignes(r); return r.length; }), [chemin]);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  const retirer = async (c) => {
    if (!window.confirm(`Retirer l'appareil « ${c.appareil} »${toutes ? ` de ${c.agent}` : ""} ? Il ne pourra plus se connecter par clé d'accès.`)) return;
    try {
      await avecAvis("Retrait de la clé d'accès en cours…", () => del(`${toutes ? "/admin" : "/moi"}/cles-acces/${c.id}`), "Clé d'accès retirée.");
      await charger();
    } catch { /* signalé */ }
  };

  const colonnes = [
    ...(toutes ? [{ cle: "agent", titre: "Agent", type: "texte" }, { cle: "email", titre: "E-mail", type: "texte" }] : []),
    { cle: "appareil", titre: "Appareil", type: "texte" },
    { cle: "cree_le", titre: "Enregistré le", type: "date", rendu: (c) => quand(c.cree_le) },
    { cle: "derniere_utilisation", titre: "Dernière connexion", type: "date", rendu: (c) => quand(c.derniere_utilisation) },
    { cle: "act", titre: "", actions: true, rendu: (c) => <BoutonIcone icone={Trash2} titre="Retirer cet appareil" couleur="rouge" onClick={() => retirer(c)} /> },
  ];
  return (
    <Section titre={toutes ? "Clés d'accès de tous les agents" : "Mes appareils (clé d'accès)"} icone={KeyRound} couleur="violet">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-xs text-slate-600">{toutes ? "Retirez l'appareil d'un agent qui a perdu son téléphone." : "Appareils autorisés à vous connecter par biométrie (5 au plus)."}</p>
        <BoutonActualiser onActualiser={charger} libelle="Clés d'accès" />
      </div>
      {lignes ? <DataTable colonnes={colonnes} lignes={lignes} vide="Aucune clé d'accès enregistrée." /> : <Chargement />}
    </Section>
  );
}
