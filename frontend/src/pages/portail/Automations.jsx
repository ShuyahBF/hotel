// Automations : notifications WhatsApp envoyées au RESPONSABLE de l'hôtel sur des événements (réservation, arrivée, paiement…).
// Le numéro du responsable se règle ici ; chaque événement a son texte (variables entre accolades) et son interrupteur.
import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, CheckCircle2, Info, MinusCircle, Save, Send, TriangleAlert, UserCog, XCircle, Zap } from "lucide-react";
import { get, post, put } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import { dateHeureLocale } from "../../lib/format";

// Statut d'un envoi : pictogramme ET texte (jamais la couleur seule)
const STATUTS = {
  envoye: { libelle: "Envoyé", icone: CheckCircle2, classe: "text-emerald-700" },
  echec: { libelle: "Échec", icone: XCircle, classe: "text-rose-700" },
  ignore: { libelle: "Ignoré", icone: MinusCircle, classe: "text-slate-600" },
};

export default function Automations() {
  const { peut } = useAuth();
  const ecriture = peut("automations", true);
  const [d, setD] = useState(null);
  const [resp, setResp] = useState({ nom: "", whatsapp: "" });   // saisie du responsable
  const [respSale, setRespSale] = useState(false);
  const [cle, setCle] = useState("");                             // événement choisi dans la liste déroulante
  const [form, setForm] = useState(null);                         // configuration de l'événement choisi
  const [sale, setSale] = useState(false);

  // Charge tout l'écran ; retourne le nombre d'envois du journal (pour le toast d'actualisation)
  const charger = useCallback(async () => {
    const r = await get("/automations");
    setD(r);
    setResp({ nom: r.responsable.nom || "", whatsapp: r.responsable.whatsapp || "" });
    setRespSale(false);
    return r.journal.length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  // Choix d'un événement : le formulaire reprend sa configuration enregistrée
  const evt = d?.evenements.find((e) => e.cle === cle);
  useEffect(() => {
    if (d && !cle && d.evenements.length) setCle(d.evenements[0].cle);
  }, [d, cle]);
  useEffect(() => { if (evt) { setForm({ actif: evt.actif, texte: evt.texte === evt.texte_defaut ? "" : evt.texte, modele: evt.modele || "", langue: evt.langue || "fr" }); setSale(false); } }, [cle, d]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return <Chargement />;
  const maj = (champ, v) => { setForm((f) => ({ ...f, [champ]: v })); setSale(true); };
  // Ajoute une variable à la fin du texte (ou du texte par défaut si le champ est vide)
  const inserer = (v) => maj("texte", `${form.texte || evt.texte_defaut}{${v}}`);

  const enregistrerResponsable = () => avecAvis("Enregistrement du responsable en cours…", () => put("/parametres", { responsable_nom: resp.nom, responsable_whatsapp: resp.whatsapp }), "Responsable enregistré.").then(charger).catch(() => {});
  const essai = () => avecAvis("Envoi du message d'essai en cours…", () => post("/automations/test"), (r) => `Message d'essai envoyé au ${r.envoye_a}.`).then(charger).catch(() => {});
  const enregistrer = () => avecAvis("Enregistrement de l'automation en cours…", () => put(`/automations/${cle}`, form), "Automation enregistrée.").then(charger).catch(() => {});

  const actives = d.evenements.filter((e) => e.actif);
  const colRecap = [
    { cle: "libelle", titre: "Événement", type: "texte" },
    { cle: "texte", titre: "Message", type: "texte", rendu: (e) => <span className="block max-w-md truncate" title={e.texte}>{e.texte}</span> },
    { cle: "modele", titre: "Modèle Meta", type: "texte" },
  ];
  const colJournal = [
    { cle: "date", titre: "Date", type: "date", rendu: (j) => dateHeureLocale(j.date) },
    { cle: "evenement", titre: "Événement", type: "texte" },
    { cle: "statut", titre: "Statut", type: "texte", valeur: (j) => STATUTS[j.statut]?.libelle || j.statut,
      rendu: (j) => { const s = STATUTS[j.statut] || STATUTS.ignore; const I = s.icone; return <span className={`inline-flex items-center gap-1 text-xs font-semibold ${s.classe}`}><I className="h-4 w-4" />{s.libelle}</span>; } },
    { cle: "detail", titre: "Détail", type: "texte", rendu: (j) => <span className="block max-w-lg truncate" title={j.detail}>{j.detail}</span> },
  ];

  return (
    <div>
      <PageEntete icone={Bell} couleur="orange" titre="Automations" description="Notifications WhatsApp au responsable sur les événements de l'hôtel">
        <BoutonActualiser libelle="Automations" onActualiser={charger} resultat={(n) => `Automations actualisées : ${n} envoi(s) dans le journal.`} />
      </PageEntete>
      {!d.whatsapp_actif && (
        <p className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-300"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          WhatsApp n'est pas actif (jeton et numéro à définir dans Render, rubrique « WhatsApp » des Paramètres) : les notifications seront ignorées et notées dans le journal.</p>
      )}
      <div className="max-w-4xl">
        <Section titre="Responsable à prévenir" icone={UserCog} couleur="violet">
          <Grille>
            <Champ label="Nom du responsable"><Entree icone={UserCog} value={resp.nom} disabled={!ecriture} onChange={(e) => { setResp({ ...resp, nom: e.target.value }); setRespSale(true); }} placeholder="BADINI Awa" /></Champ>
            <Champ label="Numéro WhatsApp" aide="Format international, ex. +226 70 12 34 56. Vide = aucune notification.">
              <Entree icone={Send} inputMode="tel" value={resp.whatsapp} disabled={!ecriture} onChange={(e) => { setResp({ ...resp, whatsapp: e.target.value }); setRespSale(true); }} placeholder="+226 70 12 34 56" /></Champ>
          </Grille>
          {ecriture && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <BoutonPrincipal icone={Save} disabled={!respSale} onClick={enregistrerResponsable}>Enregistrer</BoutonPrincipal>
              <BoutonPrincipal icone={Send} couleur="clair" disabled={respSale || !resp.whatsapp} onClick={essai}>Envoyer un message d'essai</BoutonPrincipal>
              {respSale && <span className="text-xs font-medium text-amber-700">Modifié, non enregistré</span>}
            </div>
          )}
        </Section>

        <Section titre="Configurer un événement" icone={Zap} couleur="orange">
          <Champ label="Événement" aide={`${d.evenements.length} événements disponibles : choisissez-en un, puis configurez-le.`}>
            <Liste icone={BellRing} value={cle} onChange={(e) => { if (sale && !window.confirm("Des modifications ne sont pas enregistrées. Changer d'événement quand même ?")) return; setCle(e.target.value); }}
              options={d.evenements.map((e) => ({ valeur: e.cle, libelle: `${e.libelle}${e.actif ? " — actif" : ""}` }))} />
          </Champ>
          {evt && form && (
            <div className="mt-3 space-y-3" key={cle}>
              <Interrupteur checked={form.actif} onChange={(v) => maj("actif", v)} label={form.actif ? "Automation active" : "Automation inactive"} aide="Quand elle est active, le responsable reçoit un message WhatsApp à chaque événement." />
              <Champ label="Texte du message" aide="Laissez vide pour utiliser le texte par défaut.">
                <ZoneTexte rows={3} disabled={!ecriture} value={form.texte} onChange={(e) => maj("texte", e.target.value)} placeholder={evt.texte_defaut} maxLength={600} />
              </Champ>
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-700">Variables disponibles (cliquez pour insérer)</p>
                <div className="flex flex-wrap gap-1.5">
                  {evt.variables.split(",").map((v) => v.trim()).filter(Boolean).map((v) => (
                    <button key={v} type="button" disabled={!ecriture} onClick={() => inserer(v)} className="rounded-full bg-sky-50 px-2.5 py-1 font-mono text-xs text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100 disabled:opacity-40">{`{${v}}`}</button>
                  ))}
                </div>
                <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-500"><Info className="mt-0.5 h-3 w-3 shrink-0" />Pour protéger la vie privée, les messages ne contiennent que le code du client (ex. « Client C0042 »), jamais son nom.</p>
              </div>
              <Grille>
                <Champ label="Modèle Meta (facultatif)" aide="Hors fenêtre de 24 h, WhatsApp exige un modèle approuvé avec UNE variable (le texte du message).">
                  <Entree icone={Send} disabled={!ecriture} value={form.modele} onChange={(e) => maj("modele", e.target.value)} placeholder="nom_du_modele" /></Champ>
                <Champ label="Langue du modèle"><Entree disabled={!ecriture} value={form.langue} onChange={(e) => maj("langue", e.target.value)} placeholder="fr" /></Champ>
              </Grille>
              {ecriture && (
                <div className="flex items-center gap-3">
                  <BoutonPrincipal icone={Save} disabled={!sale} onClick={enregistrer}>Enregistrer</BoutonPrincipal>
                  {sale && <span className="text-xs font-medium text-amber-700">Modifié, non enregistré</span>}
                </div>
              )}
            </div>
          )}
        </Section>

        <Section titre={`Automations actives (${actives.length})`} icone={CheckCircle2} couleur="vert">
          <DataTable colonnes={colRecap} lignes={actives.map((e) => ({ ...e, id: e.cle }))} vide="Aucune automation active : choisissez un événement ci-dessus." />
        </Section>

        <Section titre="Journal des 50 derniers envois" icone={Bell} couleur="cyan">
          <DataTable colonnes={colJournal} lignes={d.journal} vide="Aucun envoi pour le moment." />
        </Section>
      </div>
    </div>
  );
}
