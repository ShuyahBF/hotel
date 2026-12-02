// Création / modification d'un compte du personnel (fenêtre modale). Réservé à utilisateurs.ecriture.
import React, { useState } from "react";
import { AtSign, Briefcase, CalendarDays, Phone, Save, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { EXEMPLE_EMAIL, EXEMPLE_NOM, ROLES } from "../../lib/constantes";
import Modal from "../Modal";
import ChampMotDePasse from "../ChampMotDePasse";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section } from "../Champs";

export default function FichePersonnel({ personne, onFermer, onEnregistre }) {
  const { user } = useAuth();
  const creation = !personne;
  const [f, setF] = useState({
    nom: personne?.nom || "", prenom: personne?.prenom || "", email: personne?.email || "", telephone: personne?.telephone || "",
    role: personne?.role || "receptionniste", poste: personne?.poste || "", date_embauche: personne?.date_embauche || "", actif: personne?.actif ?? true, mot_de_passe: "",
  });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  // Seul le super-administrateur peut proposer le rôle « super_admin »
  const roles = Object.entries(ROLES).filter(([k]) => k !== "super_admin" || user.role === "super_admin").map(([valeur, libelle]) => ({ valeur, libelle }));
  const valide = f.nom.trim() && f.email.trim() && (!creation || f.mot_de_passe);

  const enregistrer = async () => {
    const corps = { ...f, date_embauche: f.date_embauche || null, mot_de_passe: f.mot_de_passe || null };
    try {
      await avecAvis("Enregistrement du compte en cours…", () => (creation ? post("/personnel", corps) : put(`/personnel/${personne.id}`, corps)), creation ? "Compte créé." : "Compte modifié.");
      onEnregistre();
    } catch { /* signalé */ }
  };
  return (
    <Modal titre={creation ? "Nouveau membre du personnel" : `Modifier ${personne.nom_affiche}`} icone={UsersRound} couleur="violet" taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<BoutonPrincipal icone={Save} disabled={!valide || !modifie} onClick={enregistrer}>Enregistrer</BoutonPrincipal>}>
      <Section titre="Identité" icone={UserRound} couleur="violet">
        <Grille>
          <Champ label="Nom" requis><Entree icone={UserRound} value={f.nom} onChange={(e) => maj("nom", e.target.value)} placeholder={EXEMPLE_NOM.split(" ")[0]} /></Champ>
          <Champ label="Prénom"><Entree icone={UserRound} value={f.prenom} onChange={(e) => maj("prenom", e.target.value)} placeholder={EXEMPLE_NOM.split(" ")[1]} /></Champ>
          <Champ label="Adresse e-mail" requis><Entree icone={AtSign} type="email" value={f.email} onChange={(e) => maj("email", e.target.value)} placeholder={EXEMPLE_EMAIL} /></Champ>
          <Champ label="Téléphone"><Entree icone={Phone} value={f.telephone} onChange={(e) => maj("telephone", e.target.value)} placeholder="+226 70 00 00 00" /></Champ>
        </Grille>
      </Section>
      <Section titre="Fonction" icone={Briefcase} couleur="orange">
        <Grille>
          <Champ label="Rôle" requis><Liste icone={ShieldCheck} value={f.role} onChange={(e) => maj("role", e.target.value)} options={roles} /></Champ>
          <Champ label="Poste"><Entree icone={Briefcase} value={f.poste} onChange={(e) => maj("poste", e.target.value)} placeholder="Réceptionniste de nuit" /></Champ>
          <Champ label="Date d'embauche"><Entree icone={CalendarDays} type="date" value={f.date_embauche} onChange={(e) => maj("date_embauche", e.target.value)} /></Champ>
          <div className="flex items-end pb-2"><Interrupteur checked={f.actif} onChange={(v) => maj("actif", v)} label="Compte actif" /></div>
        </Grille>
      </Section>
      <Section titre="Accès" icone={ShieldCheck} couleur="vert">
        <Champ label={creation ? "Mot de passe" : "Nouveau mot de passe"} requis={creation} aide="8 caractères au moins, avec majuscules, minuscules et chiffres.">
          <ChampMotDePasse value={f.mot_de_passe} onChange={(e) => maj("mot_de_passe", e.target.value)} autoComplete="new-password" placeholder={creation ? "Mot de passe" : "Laisser vide pour ne pas le changer"} />
        </Champ>
      </Section>
    </Modal>
  );
}
