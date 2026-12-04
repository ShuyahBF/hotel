// Mon compte : profil, pointage, changement de mot de passe (trois champs avec œil), identités visibles ou anonymisées.
import React, { useState } from "react";
import { KeyRound, Save, ShieldCheck, UserCircle } from "lucide-react";
import { post } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import PageEntete from "../../components/PageEntete";
import ChampMotDePasse from "../../components/ChampMotDePasse";
import InstallerApp from "../../components/InstallerApp";
import ClesAcces from "../../components/parametres/ClesAcces";
import MonPointage from "../../components/personnel/MonPointage";
import { BoutonPrincipal } from "../../components/Boutons";
import { Champ, Section } from "../../components/Champs";

export default function MonCompte() {
  const { user } = useAuth();
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirm, setConfirm] = useState("");
  // Mêmes règles que le serveur : 8 caractères, majuscules + minuscules + chiffre
  const faible = nouveau && (nouveau.length < 8 || nouveau === nouveau.toLowerCase() || nouveau === nouveau.toUpperCase() || !/\d/.test(nouveau));
  const diff = confirm && nouveau !== confirm;
  const ok = actuel && nouveau && !faible && nouveau === confirm;
  const changer = async () => {
    try {
      await avecAvis("Changement du mot de passe en cours…", () => post("/moi/mot-de-passe", { actuel, nouveau }), "Mot de passe modifié.");
      setActuel(""); setNouveau(""); setConfirm("");
    } catch { /* signalé */ }
  };
  return (
    <div className="max-w-2xl space-y-4">
      <PageEntete icone={UserCircle} couleur="bleu" titre="Mon compte" description="Profil, pointage et sécurité." />
      <Section titre="Mon profil" icone={UserCircle}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-slate-500">Nom</dt><dd className="font-semibold">{user.prenom} {user.nom}</dd></div>
          <div><dt className="text-xs text-slate-500">Rôle</dt><dd className="font-semibold">{user.role_libelle}</dd></div>
          <div><dt className="text-xs text-slate-500">E-mail</dt><dd className="font-semibold">{user.email}</dd></div>
          <div><dt className="text-xs text-slate-500">Poste</dt><dd className="font-semibold">{user.poste || "—"}</dd></div>
        </dl>
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-white p-2 text-xs text-slate-600 ring-1 ring-slate-200"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          {user.voit_identites ? "Votre rôle permet de voir les vraies identités des clients et du personnel." : "Pour votre rôle, les identités des clients (« Client C0042 ») et du personnel (« Agent 7F3A ») sont anonymisées par le serveur."}</p>
      </Section>
      <MonPointage />
      <InstallerApp />
      <ClesAcces />
      <Section titre="Changer mon mot de passe" icone={KeyRound} couleur="vert">
        <div className="space-y-3">
          <Champ label="Mot de passe actuel" requis><ChampMotDePasse value={actuel} onChange={(e) => setActuel(e.target.value)} /></Champ>
          <Champ label="Nouveau mot de passe" requis aide="8 caractères au moins, avec majuscules, minuscules et chiffres." erreur={faible ? "Mot de passe trop faible." : null}>
            <ChampMotDePasse value={nouveau} onChange={(e) => setNouveau(e.target.value)} autoComplete="new-password" placeholder="Nouveau mot de passe" /></Champ>
          <Champ label="Confirmer le nouveau mot de passe" requis erreur={diff ? "Les deux saisies sont différentes." : null}>
            <ChampMotDePasse value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Confirmation" /></Champ>
          <BoutonPrincipal icone={Save} disabled={!ok} onClick={changer}>Changer le mot de passe</BoutonPrincipal>
        </div>
      </Section>
    </div>
  );
}
