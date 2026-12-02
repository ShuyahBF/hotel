// Fenêtre « fiche de renseignements » d'un client : onglets Fiche / Historique ; création ET modification dans la même fenêtre.
import React, { useEffect, useState } from "react";
import { AlertTriangle, Briefcase, CheckCircle2, FileBadge, History, Mail, MapPin, Phone, Save, ShieldAlert, StickyNote, User } from "lucide-react";
import { toast } from "sonner";
import Modal from "../Modal";
import { Champ, Entree, Grille, Liste, Section, ZoneTexte } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import DataTable from "../DataTable";
import Etat from "../Etat";
import Chargement from "../Chargement";
import { get, post, put } from "../../lib/api";
import { avecAvis } from "../../lib/avis";
import { dateFr, fcfa } from "../../lib/format";
import { EXEMPLE_EMAIL, EXEMPLE_NOM, MOTIFS_SEJOUR, NATIONALITES, PIECES, STATUT_RESA, TYPES_SEJOUR } from "../../lib/constantes";

const CHAMPS = ["nom", "prenom", "sexe", "date_naissance", "lieu_naissance", "nationalite", "profession", "type_piece", "numero_piece", "adresse", "ville", "pays", "telephone", "email", "immatriculation", "motif_sejour", "entreprise", "notes"];
const MASQUE = "••••••";
// Éléments exigés pour l'arrivée du client
const REQUIS = [["nom", "nom"], ["type_piece", "type de pièce"], ["numero_piece", "numéro de pièce"], ["nationalite", "nationalité"], ["telephone", "téléphone"]];

export default function FicheClient({ client, peutEcrire, onFermer, onEnregistre }) {
  const edition = !!client?.id;
  const [onglet, setOnglet] = useState("fiche");
  const [det, setDet] = useState(null);
  const [f, setF] = useState({ sexe: "", nationalite: "Burkinabè", pays: "Burkina Faso", ...Object.fromEntries(CHAMPS.map((k) => [k, client?.[k] ?? ""])), ...(client ? {} : { nationalite: "Burkinabè", pays: "Burkina Faso" }) });
  const [autreNat, setAutreNat] = useState(client ? !!client.nationalite && !NATIONALITES.includes(client.nationalite) : false);
  const [modifie, setModifie] = useState(false);
  const [doublon, setDoublon] = useState(null);
  const anonyme = !!client?.anonymise;
  // Un champ masqué par le serveur n'est jamais modifiable
  const masque = (k) => anonyme && (client[k] === MASQUE || client[k] === null);
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const lect = !peutEcrire;

  // Historique : détail complet chargé à l'ouverture d'une fiche existante
  useEffect(() => { if (edition) get(`/clients/${client.id}`).then(setDet).catch((e) => toast.error(e.message)); }, [edition, client?.id]);

  // Champs manquants pour l'arrivée (valeurs masquées = présentes)
  const manque = edition ? REQUIS.filter(([k]) => { const v = client[k]; return !v && !(anonyme && v === null && k === "nom"); }).map(([, l]) => l) : [];

  const enregistrer = async (forcer = false) => {
    if (!anonyme && !String(f.nom).trim()) return toast.error("Le nom du client est obligatoire.");
    // On n'envoie que les champs non masqués et modifiables
    const corps = {};
    CHAMPS.forEach((k) => { if (!masque(k) && f[k] !== MASQUE && f[k] !== null) corps[k] = k === "date_naissance" && !f[k] ? null : f[k]; });
    try {
      const r = await avecAvis("Enregistrement de la fiche en cours…", () => (edition ? put(`/clients/${client.id}`, corps) : post(`/clients${forcer ? "?forcer=true" : ""}`, corps)), "Fiche client enregistrée.");
      setModifie(false);
      onEnregistre(r);
    } catch (e) { if (e.statut === 409 && !edition) setDoublon(e.message); }
  };

  const colonnes = [
    { cle: "code", titre: "Réservation", type: "texte" },
    { cle: "chambre", titre: "Chambre", type: "texte" },
    { cle: "date_arrivee", titre: "Arrivée", type: "date", rendu: (r) => dateFr(r.date_arrivee) },
    { cle: "date_depart", titre: "Départ", type: "date", rendu: (r) => dateFr(r.date_depart) },
    { cle: "type_sejour", titre: "Séjour", type: "texte", valeur: (r) => TYPES_SEJOUR[r.type_sejour] },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (r) => STATUT_RESA[r.statut]?.libelle, rendu: (r) => <Etat table={STATUT_RESA} valeur={r.statut} /> },
    { cle: "montant_total", titre: "Montant", type: "montant", total: true, rendu: (r) => fcfa(r.montant_total) },
  ];
  const dis = (k) => lect || masque(k);
  const champ = (k, label, props = {}) => (
    <Champ label={label} requis={props.requis}>
      <Entree {...props} requis={undefined} disabled={dis(k)} value={masque(k) ? "Masqué" : f[k] ?? ""} onChange={(e) => maj(k, e.target.value)} />
    </Champ>
  );

  return (
    <Modal titre={edition ? (client.nom_affiche || "Fiche client") : "Nouvelle fiche client"} sousTitre={edition ? `Code ${client.code}` : "Fiche de renseignements"} icone={User} couleur="violet" taille="xl" onFermer={onFermer}
      modifie={peutEcrire ? modifie : undefined}
      pied={onglet === "fiche" && peutEcrire && <><BoutonPrincipal couleur="clair" onClick={onFermer}>Fermer</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={() => enregistrer()} disabled={edition && !modifie}>Enregistrer</BoutonPrincipal></>}>
      {edition && (
        <div className="mb-3 flex border-b" role="tablist">
          {[["fiche", "Fiche", User], ["historique", "Historique", History]].map(([k, l, I]) => (
            <button key={k} role="tab" aria-selected={onglet === k} onClick={() => setOnglet(k)} className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2 text-sm font-medium ${onglet === k ? "border-brand text-brand" : "border-transparent text-slate-500"}`}><I className="h-4 w-4" />{l}</button>
          ))}
        </div>
      )}
      {onglet === "historique" ? (
        !det ? <Chargement /> : (
          <>
            <p className="mb-2 text-sm text-slate-600">Total dépensé : <b>{fcfa(det.total_depense)}</b> · {det.sejours.length} séjour(s) · {det.nb_factures} facture(s)</p>
            <DataTable colonnes={colonnes} lignes={det.sejours} vide="Aucun séjour pour ce client." />
          </>
        )
      ) : (
        <>
          {anonyme && <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 ring-1 ring-amber-200"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />Identité anonymisée pour votre rôle : les coordonnées et la pièce d'identité sont masquées et non modifiables.</p>}
          {edition && (manque.length ? (
            <p className="mb-3 flex items-start gap-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-900 ring-1 ring-rose-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Fiche incomplète : il manque {manque.join(", ")} pour enregistrer l'arrivée.</p>
          ) : <p className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900 ring-1 ring-emerald-200"><CheckCircle2 className="h-4 w-4" />Fiche complète : l'arrivée peut être enregistrée.</p>)}
          {doublon && (
            <div className="mb-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 ring-1 ring-amber-300">
              <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{doublon}</p>
              <div className="mt-2 flex gap-2 boutons-distincts"><BoutonPrincipal couleur="clair" onClick={() => setDoublon(null)}>Corriger</BoutonPrincipal><BoutonPrincipal couleur="vert" onClick={() => { setDoublon(null); enregistrer(true); }}>Créer quand même</BoutonPrincipal></div>
            </div>
          )}
          <Section titre="Identité" icone={User} couleur="violet">
            <Grille>
              {champ("nom", "Nom", { requis: true, icone: User, placeholder: EXEMPLE_NOM.split(" ")[0] })}
              {champ("prenom", "Prénom", { icone: User, placeholder: EXEMPLE_NOM.split(" ")[1] })}
              <Champ label="Sexe"><Liste disabled={lect} vide="—" value={f.sexe} onChange={(e) => maj("sexe", e.target.value)} options={[{ valeur: "F", libelle: "Féminin" }, { valeur: "M", libelle: "Masculin" }]} /></Champ>
              {champ("date_naissance", "Date de naissance", { type: "date" })}
              {champ("lieu_naissance", "Lieu de naissance")}
              <Champ label="Nationalité" requis>
                <Liste disabled={lect} value={autreNat ? "Autre" : f.nationalite} onChange={(e) => { if (e.target.value === "Autre") { setAutreNat(true); maj("nationalite", ""); } else { setAutreNat(false); maj("nationalite", e.target.value); } }} vide="—" options={NATIONALITES} />
                {autreNat && <div className="mt-1"><Entree disabled={lect} value={f.nationalite} onChange={(e) => maj("nationalite", e.target.value)} placeholder="Précisez la nationalité" /></div>}
              </Champ>
              {champ("profession", "Profession", { icone: Briefcase })}
            </Grille>
          </Section>
          <Section titre="Pièce d'identité" icone={FileBadge} couleur="orange">
            <Grille>
              <Champ label="Type de pièce" requis><Liste disabled={lect} vide="—" value={f.type_piece} onChange={(e) => maj("type_piece", e.target.value)} options={PIECES} /></Champ>
              {champ("numero_piece", "Numéro de la pièce", { requis: true, icone: FileBadge })}
            </Grille>
          </Section>
          <Section titre="Coordonnées" icone={Phone} couleur="vert">
            <Grille>
              {champ("telephone", "Téléphone", { requis: true, icone: Phone, placeholder: "+226 70 00 00 00" })}
              {champ("email", "Adresse e-mail", { icone: Mail, type: masque("email") ? "text" : "email", placeholder: EXEMPLE_EMAIL })}
              {champ("adresse", "Adresse", { icone: MapPin })}
              {champ("ville", "Ville")}
              {champ("pays", "Pays")}
            </Grille>
          </Section>
          <Section titre="Séjour" icone={Briefcase} couleur="cyan">
            <Grille>
              <Champ label="Motif du séjour"><Liste disabled={lect} vide="—" value={f.motif_sejour} onChange={(e) => maj("motif_sejour", e.target.value)} options={MOTIFS_SEJOUR} /></Champ>
              {champ("entreprise", "Entreprise")}
              {champ("immatriculation", "Immatriculation du véhicule", { placeholder: "11 AB 1234" })}
            </Grille>
          </Section>
          <Section titre="Notes" icone={StickyNote} couleur="rose">
            <ZoneTexte disabled={dis("notes")} value={masque("notes") ? "Masqué" : f.notes} onChange={(e) => maj("notes", e.target.value)} />
          </Section>
        </>
      )}
    </Modal>
  );
}
