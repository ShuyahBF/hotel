// Paramètres : liste déroulante de rubriques (choisir puis configurer). Lien profond : ?rubrique=minibar
import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Settings } from "lucide-react";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { titreMenu } from "../../lib/titreMenu";
import PageEntete from "../../components/PageEntete";
import Chargement from "../../components/Chargement";
import { Champ, Liste } from "../../components/Champs";
import Etablissement from "../../components/parametres/Etablissement";
import Facturation from "../../components/parametres/Facturation";
import { Identites, PaiementEnLigne } from "../../components/parametres/Identites";
import MiniBar from "../../components/parametres/MiniBar";
import Commodites from "../../components/parametres/Commodites";
import DonneesTest from "../../components/parametres/DonneesTest";
import ModeFonctionnement from "../../components/parametres/ModeFonctionnement";
import ClesAcces from "../../components/parametres/ClesAcces";
import WhatsApp from "../../components/parametres/WhatsApp";
import { APropos, Audit, Modeles, Nouveautes } from "../../components/parametres/Lectures";

export default function Parametres() {
  const { user, peut } = useAuth();
  const ecriture = peut("parametres", true);
  const [sp, setSp] = useSearchParams();
  const [params, setParams] = useState(null);
  const [sale, setSale] = useState(false); // rubrique avec modifications non enregistrées

  // Rubriques disponibles (Données de test : super-administrateur seulement ; Journal : droit « utilisateurs »)
  const rubriques = [
    { cle: "etablissement", libelle: "Établissement" },
    ...(user.role === "super_admin" ? [{ cle: "mode", libelle: "Mode De Fonctionnement" }] : []),
    { cle: "facturation", libelle: "Facturation et impression" },
    { cle: "identites", libelle: "Identités visibles" },
    { cle: "paiement", libelle: "Paiement en ligne" },
    { cle: "whatsapp", libelle: "WhatsApp" },
    ...(ecriture ? [{ cle: "cles", libelle: "Clés d'accès" }] : []),
    { cle: "minibar", libelle: "Mini-bar" },
    { cle: "commodites", libelle: "Commodités" },
    { cle: "modeles", libelle: "Modèles de messages" },
    ...(peut("utilisateurs") ? [{ cle: "audit", libelle: "Journal d'audit" }] : []),
    { cle: "nouveautes", libelle: "Nouveautés" },
    { cle: "apropos", libelle: "À propos / Version" },
    ...(user.role === "super_admin" ? [{ cle: "donnees_test", libelle: "Données de test" }] : []),
  ];
  const demande = sp.get("rubrique");
  const cle = rubriques.some((r) => r.cle === demande) ? demande : "etablissement";
  const choisir = (c) => {
    if (sale && !window.confirm("Des modifications ne sont pas enregistrées. Changer de rubrique quand même ?")) return;
    setSale(false); setSp({ rubrique: c });
  };

  const charger = useCallback(() => get("/parametres").then(setParams), []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!params) return <Chargement />;
  const commun = { params, ecriture, onEnregistre: setParams, onModifie: setSale };
  return (
    <div>
      <PageEntete icone={Settings} couleur="violet" titre="Paramètres" description={ecriture ? "Choisissez une rubrique, puis configurez-la." : "Lecture seule : réservé à l'administrateur."} />
      <div className="mb-4 max-w-sm">
        <Champ label="Rubrique"><Liste icone={Settings} value={cle} onChange={(e) => choisir(e.target.value)} options={rubriques.map((r) => ({ valeur: r.cle, libelle: titreMenu(r.libelle) }))} /></Champ>
      </div>
      <div className="max-w-4xl" key={cle}>
        {cle === "etablissement" && <Etablissement {...commun} />}
        {cle === "mode" && user.role === "super_admin" && <ModeFonctionnement {...commun} />}
        {cle === "facturation" && <Facturation {...commun} />}
        {cle === "identites" && <Identites {...commun} />}
        {cle === "paiement" && <PaiementEnLigne {...commun} />}
        {cle === "whatsapp" && <WhatsApp />}
        {cle === "cles" && ecriture && <ClesAcces toutes />}
        {cle === "minibar" && <MiniBar ecriture={ecriture} />}
        {cle === "commodites" && <Commodites ecriture={ecriture} />}
        {cle === "modeles" && <Modeles />}
        {cle === "audit" && <Audit />}
        {cle === "nouveautes" && <Nouveautes onOuvrir={choisir} />}
        {cle === "apropos" && <APropos />}
        {cle === "donnees_test" && user.role === "super_admin" && <DonneesTest />}
      </div>
    </div>
  );
}
