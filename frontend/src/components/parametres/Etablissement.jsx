// Rubrique « Établissement » : identité de l'hôtel, taxes, horaires, acompte et délai d'option.
import React, { useState } from "react";
import { Building2, Clock, FileText, Globe, Mail, MapPin, Percent, Phone, Save, Wallet } from "lucide-react";
import { put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { BoutonPrincipal } from "../Boutons";
import { Champ, Entree, Grille, Section, ZoneTexte } from "../Champs";

const CHAMPS = ["hotel_nom", "hotel_slogan", "hotel_adresse", "hotel_telephone", "hotel_email", "hotel_description", "devise", "heure_arrivee", "heure_depart", "tva_taux", "taxe_sejour", "acompte_pourcentage", "delai_option_heures"];
const ENTIERS = ["tva_taux", "taxe_sejour", "acompte_pourcentage", "delai_option_heures"];

export default function Etablissement({ params, ecriture, onEnregistre, onModifie }) {
  const initial = Object.fromEntries(CHAMPS.map((k) => [k, params[k] ?? ""]));
  const [f, setF] = useState(initial);
  const modifie = CHAMPS.some((k) => String(f[k]) !== String(initial[k]));
  const maj = (k, v) => { const n = { ...f, [k]: v }; setF(n); onModifie?.(CHAMPS.some((c) => String(n[c]) !== String(initial[c]))); };
  const t = (k, label, icone, extra = {}) => <Champ label={label} requis={extra.requis} aide={extra.aide}><Entree icone={icone} value={f[k]} disabled={!ecriture} onChange={(e) => maj(k, e.target.value)} {...(extra.props || {})} /></Champ>;
  const enregistrer = async () => {
    // Les champs numériques partent en entiers, comme le serveur l'exige
    const corps = Object.fromEntries(CHAMPS.map((k) => [k, ENTIERS.includes(k) ? parseInt(f[k], 10) : f[k]]));
    try { const r = await avecAvis("Enregistrement de l'établissement en cours…", () => put("/parametres", corps), "Établissement enregistré."); onEnregistre(r); onModifie?.(false); } catch { /* signalé */ }
  };
  return (
    <div>
      <Section titre="Identité de l'hôtel" icone={Building2}>
        <Grille>
          {t("hotel_nom", "Nom de l'hôtel", Building2, { requis: true })}
          {t("hotel_slogan", "Slogan", Globe)}
          {t("hotel_adresse", "Adresse", MapPin)}
          {t("hotel_telephone", "Téléphone", Phone)}
          {t("hotel_email", "E-mail de contact", Mail)}
          {t("devise", "Devise", Wallet)}
        </Grille>
        <div className="mt-3"><Champ label="Description (page d'accueil)"><ZoneTexte value={f.hotel_description} disabled={!ecriture} onChange={(e) => maj("hotel_description", e.target.value)} /></Champ></div>
      </Section>
      <Section titre="Taxes, acompte et horaires" icone={Percent} couleur="orange">
        <Grille>
          {t("tva_taux", "TVA (%)", Percent, { props: { type: "number", min: 0, max: 40 } })}
          {t("taxe_sejour", "Taxe de séjour (FCFA / personne / nuit)", Wallet, { aide: "0 = non appliquée", props: { type: "number", min: 0 } })}
          {t("acompte_pourcentage", "Acompte demandé (%)", Percent, { props: { type: "number", min: 0, max: 100 } })}
          {t("delai_option_heures", "Délai d'option (heures)", Clock, { aide: "Une réservation du site non payée est libérée après ce délai.", props: { type: "number", min: 1 } })}
          {t("heure_arrivee", "Heure d'arrivée", Clock, { props: { type: "time" } })}
          {t("heure_depart", "Heure de départ", Clock, { props: { type: "time" } })}
        </Grille>
      </Section>
      {ecriture && <div className="flex items-center gap-3"><BoutonPrincipal icone={Save} disabled={!modifie} onClick={enregistrer}>Enregistrer</BoutonPrincipal>{modifie && <span className="text-xs font-medium text-amber-700">● Modifié, non enregistré</span>}</div>}
    </div>
  );
}
