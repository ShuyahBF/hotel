// Fenêtre unique de création ET de modification d'une entreprise cliente (règle 16 : bandeau, sections, pictogrammes, astérisque).
import React, { useState } from "react";
import { Building2, CalendarClock, FileText, Mail, MapPin, Percent, Phone, Save, User, Wallet } from "lucide-react";
import { toast } from "sonner";
import Modal from "../Modal";
import { Champ, Entree, Grille, Interrupteur, Section, ZoneTexte } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import { post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { EXEMPLE_EMAIL, EXEMPLE_NOM } from "../../lib/constantes";

const MASQUE = "••••••";
const CHAMPS = ["nom", "ifu", "rccm", "adresse", "telephone", "email", "contact_nom", "contact_telephone", "notes"];

export default function FormEntreprise({ entreprise, onFermer, onEnregistre }) {
  const edition = !!entreprise?.id;
  // Valeurs initiales ; les coordonnées masquées par le serveur restent vides et ne sont pas renvoyées
  const [f, setF] = useState({
    ...Object.fromEntries(CHAMPS.map((k) => [k, entreprise?.[k] ?? ""])),
    plafond: entreprise?.plafond ?? 0, delai_jours: entreprise?.delai_jours ?? 30, remise_pct: entreprise?.remise_pct ?? 0, actif: entreprise?.actif ?? true,
  });
  const [modifie, setModifie] = useState(false);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const masque = (k) => entreprise?.[k] === MASQUE;
  const champ = (k, label, props = {}) => (
    <Champ label={label} requis={props.requis}>
      <Entree {...props} requis={undefined} disabled={masque(k)} value={masque(k) ? "Masqué" : f[k] ?? ""} onChange={(e) => maj(k, e.target.value)} />
    </Champ>
  );

  // Enregistrement : seuls les champs non masqués partent ; nombres convertis
  const enregistrer = async () => {
    if (String(f.nom).trim().length < 2) return toast.error("Le nom de l'entreprise est obligatoire.");
    const corps = { ...f, plafond: Number(f.plafond) || 0, delai_jours: Number(f.delai_jours) || 0, remise_pct: Number(f.remise_pct) || 0 };
    CHAMPS.forEach((k) => { if (masque(k)) corps[k] = MASQUE; });
    try {
      const r = await avecAvis("Enregistrement de l'entreprise en cours…", () => (edition ? put(`/entreprises/${entreprise.id}`, corps) : post("/entreprises", corps)), "Entreprise enregistrée.");
      onEnregistre(r);
    } catch { /* le message d'erreur est déjà affiché par avecAvis */ }
  };

  return (
    <Modal titre={edition ? entreprise.nom : "Nouvelle entreprise"} sousTitre={edition ? `Code ${entreprise.code}` : "Compte entreprise (facturation différée)"} icone={Building2} couleur="bleu" taille="xl"
      onFermer={onFermer} modifie={modifie}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer} disabled={edition && !modifie}>Enregistrer</BoutonPrincipal></>}>
      <Section titre="Entreprise" icone={Building2} couleur="brand">
        <Grille>
          {champ("nom", "Nom de l'entreprise", { requis: true, icone: Building2, placeholder: "Faso Énergie SA" })}
          {champ("ifu", "IFU", { icone: FileText })}
          {champ("rccm", "RCCM", { icone: FileText })}
          {champ("adresse", "Adresse", { icone: MapPin })}
          {champ("telephone", "Téléphone", { icone: Phone, placeholder: "+226 25 30 00 00" })}
          {champ("email", "E-mail de facturation", { icone: Mail, type: "email", placeholder: EXEMPLE_EMAIL })}
        </Grille>
      </Section>
      <Section titre="Personne à contacter" icone={User} couleur="violet">
        <Grille>
          {champ("contact_nom", "Nom du contact", { icone: User, placeholder: EXEMPLE_NOM })}
          {champ("contact_telephone", "Téléphone du contact", { icone: Phone })}
        </Grille>
      </Section>
      <Section titre="Conditions de crédit" icone={Wallet} couleur="orange">
        <Grille colonnes={3}>
          <Champ label="Plafond de crédit (FCFA)" aide="0 = illimité"><Entree icone={Wallet} type="number" min="0" value={f.plafond} onChange={(e) => maj("plafond", e.target.value)} /></Champ>
          <Champ label="Délai de paiement (jours)"><Entree icone={CalendarClock} type="number" min="0" max="365" value={f.delai_jours} onChange={(e) => maj("delai_jours", e.target.value)} /></Champ>
          <Champ label="Remise négociée (%)" aide="Information pour l'accueil"><Entree icone={Percent} type="number" min="0" max="100" value={f.remise_pct} onChange={(e) => maj("remise_pct", e.target.value)} /></Champ>
        </Grille>
        <div className="mt-3"><Interrupteur checked={f.actif} onChange={(v) => maj("actif", v)} label="Compte actif" aide="Un compte inactif n'est plus proposé pour de nouvelles réservations." /></div>
      </Section>
      <Champ label="Notes"><ZoneTexte value={f.notes} onChange={(e) => maj("notes", e.target.value)} /></Champ>
    </Modal>
  );
}
