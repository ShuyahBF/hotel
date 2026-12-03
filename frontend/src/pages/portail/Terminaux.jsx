// Terminaux de caisse Android (lot 17) : enregistrement, code d'activation (affiché UNE seule fois), configuration à distance, désactivation.
import React, { useCallback, useEffect, useState } from "react";
import { Download, FileDown, Tablet, Pencil, Plus, Save, Trash2, KeyRound, Power, PowerOff, Copy, ShieldAlert, Info } from "lucide-react";
import { get, post, put, del, telecharger } from "../../lib/api";
import { avecAvis, erreur, succes } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { dateHeureFr } from "../../lib/format";
import ChampMotDePasse from "../../components/ChampMotDePasse";
import PageEntete from "../../components/PageEntete";
import Modal from "../../components/Modal";
import DataTable from "../../components/DataTable";
import { Champ, Entree, Grille, Liste } from "../../components/Champs";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";

// Formulaire vide d'un terminal
const VIDE = { nom: "", config: { largeur: 32, modes: [], pied_ticket: "Merci de votre confiance", lecture_sms: false, expediteurs_sms: ["OrangeMoney", "Orange Money", "MoovMoney", "Moov Money", "Wave"], ecran_client: true, message_accueil: "Bienvenue", message_merci: "Merci de votre visite", ecran_fond: "#000000", ecran_titre: "#7DD3FC", ecran_texte: "#FFFFFF", ecran_taille_montant: 58, pin_reglages: "", pin_supprimer: false } };
const LARGEURS = [{ valeur: 32, libelle: "32 caractères — papier 58 mm" }, { valeur: 42, libelle: "42 caractères" }, { valeur: 48, libelle: "48 caractères — papier 80 mm" }];

// Pastille d'état : couleur + libellé
const ETATS = {
  en_ligne: ["En ligne", "bg-emerald-500", "text-emerald-700"],
  hors_ligne: ["Hors ligne", "bg-slate-400", "text-slate-600"],
  en_attente: ["En attente d'activation", "bg-amber-500", "text-amber-700"],
  desactive: ["Désactivé", "bg-rose-500", "text-rose-700"],
};
const cleEtat = (t) => (t.statut === "desactive" ? "desactive" : t.statut === "en_attente" ? "en_attente" : t.en_ligne ? "en_ligne" : "hors_ligne");

const basculer = (liste, v) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v]);

export default function Terminaux() {
  const { peut, user } = useAuth();
  const superAdmin = user?.role === "super_admin";
  const ecriture = peut("terminaux", true);
  const [donnees, setDonnees] = useState(null);
  const [form, setForm] = useState(null);
  const [idEdit, setIdEdit] = useState(null);
  const [enCours, setEnCours] = useState(false);
  const [code, setCode] = useState(null); // { nom, code }
  const [depots, setDepots] = useState([]);   // fichiers .apk déposés par les terminaux (analyse du matériel)

  // Charge la liste des terminaux ; renvoie leur nombre (pour le toast de l'actualisation)
  const charger = useCallback(async () => {
    const r = await get("/terminaux");
    get("/terminaux-depots").then(setDepots).catch(() => {});
    setDonnees(r);
    return (r.terminaux || []).length;
  }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  // Rafraîchissement silencieux toutes les 30 s : tient l'état « En ligne » à jour (l'appui sur Actualiser, lui, annonce toujours son résultat)
  useEffect(() => {
    const t = setInterval(() => { get("/terminaux").then(setDonnees).catch(() => {}); }, 30000);
    return () => clearInterval(t);
  }, []);

  const ouvrir = (t) => {
    setIdEdit(t?.id || null);
    setForm(t ? { nom: t.nom, pinDefini: !!t.pin_defini, config: { ...VIDE.config, ...t.config, pin_reglages: "", pin_supprimer: false } } : { nom: VIDE.nom, config: { ...VIDE.config } });
  };
  const majConfig = (k, v) => setForm((f) => ({ ...f, config: { ...f.config, [k]: v } }));

  // Enregistre (création ou modification) ; une création affiche le code d'activation
  const enregistrer = async () => {
    setEnCours(true);
    const corps = { nom: form.nom.trim(), config: { ...form.config, largeur: Number(form.config.largeur) } };
    try {
      const r = await avecAvis("Enregistrement du terminal en cours…", () => (idEdit ? put(`/terminaux/${idEdit}`, corps) : post("/terminaux", corps)), idEdit ? "Terminal modifié." : "Terminal créé.");
      setForm(null);
      if (!idEdit && r.code_activation) setCode({ nom: r.nom, code: r.code_activation });
      await charger();
    } catch { /* déjà signalé */ } finally { setEnCours(false); }
  };

  // Nouveau code : le terminal repasse « en attente » et son ancien jeton est révoqué
  const nouveauCode = async (t) => {
    if (!window.confirm(`Générer un nouveau code pour « ${t.nom} » ? ${t.statut === "actif" ? "Le terminal sera déconnecté et devra être réactivé avec ce code." : ""}`)) return;
    try {
      const r = await avecAvis("Génération du code en cours…", () => post(`/terminaux/${t.id}/code`), "Nouveau code généré.");
      setCode({ nom: r.nom, code: r.code_activation });
      await charger();
    } catch { /* déjà signalé */ }
  };

  const changerEtat = (t, action) => avecAvis(action === "desactiver" ? "Désactivation en cours…" : "Réactivation en cours…", () => post(`/terminaux/${t.id}/${action}`),
    action === "desactiver" ? `« ${t.nom} » désactivé : il est refusé par le serveur.` : `« ${t.nom} » réactivé.`).then(charger).catch(() => {});

  const supprimer = (t) => {
    if (!window.confirm(`Supprimer le terminal « ${t.nom} » ? Il ne pourra plus se connecter.`)) return;
    avecAvis("Suppression en cours…", () => del(`/terminaux/${t.id}`), "Terminal supprimé.").then(charger).catch(() => {});
  };

  const copier = async () => {
    try { await navigator.clipboard.writeText(code.code); succes("Code copié."); } catch { erreur(new Error("Copie impossible : recopiez le code à la main.")); }
  };

  const colonnes = [
    { cle: "nom", titre: "Terminal" },
    { cle: "statut", titre: "État", valeur: (t) => ETATS[cleEtat(t)][0], rendu: (t) => {
      const [lib, point, texte] = ETATS[cleEtat(t)];
      return <span className={`inline-flex items-center gap-2 font-medium ${texte}`}><span className={`h-2.5 w-2.5 rounded-full ${point}`} />{lib}</span>;
    } },
    { cle: "version_app", titre: "Version", valeur: (t) => t.version_app || "", rendu: (t) => t.version_app || "—" },
    { cle: "derniere_connexion", titre: "Dernière connexion", type: "date", valeur: (t) => t.derniere_connexion || "", rendu: (t) => dateHeureFr(t.derniere_connexion) },
    { cle: "en_attente_envoi", titre: "En attente d'envoi", type: "nombre", rendu: (t) => (
      <span>{t.en_attente_envoi}{t.refuses > 0 && <span className="ml-2 inline-flex items-center gap-1 font-semibold text-rose-600"><ShieldAlert className="h-3.5 w-3.5" />{t.refuses} refusé(s)</span>}</span>
    ) },
    { cle: "actions", titre: "Actions", actions: true, rendu: (t) => ecriture && (
      <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
        <BoutonIcone icone={Pencil} couleur="bleu" titre="Modifier" onClick={() => ouvrir(t)} />
        <BoutonIcone icone={KeyRound} couleur="violet" titre="Nouveau code d'activation" onClick={() => nouveauCode(t)} />
        {t.statut === "actif" && <BoutonIcone icone={PowerOff} couleur="orange" titre="Désactiver" onClick={() => changerEtat(t, "desactiver")} />}
        {t.statut === "desactive" && <BoutonIcone icone={Power} couleur="vert" titre="Réactiver" onClick={() => changerEtat(t, "reactiver")} />}
        <BoutonIcone icone={Trash2} couleur="rouge" titre="Supprimer" onClick={() => supprimer(t)} />
      </span>
    ) },
  ];

  const modes = donnees?.modes || [];
  return (
    <div>
      <PageEntete icone={Tablet} couleur="cyan" titre="Terminaux" description="Terminaux de caisse Android : activation par code, réglages et désactivation à distance.">
        <BoutonActualiser onActualiser={charger} libelle="Terminaux" resultat={(n) => `Terminaux relus : ${n}.`} />
        {ecriture && <BoutonPrincipal icone={Plus} onClick={() => ouvrir(null)}>Nouveau Terminal</BoutonPrincipal>}
      </PageEntete>

      <div className="mb-3 flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Créez le terminal ici, puis saisissez sur l'application le code d'activation (valable 48 h, à usage unique). Un terminal désactivé est refusé par le serveur sur toutes les opérations.</span>
      </div>

      <DataTable colonnes={colonnes} lignes={donnees?.terminaux || []} vide={donnees ? "Aucun terminal enregistré." : "Chargement…"} onLigne={ecriture ? ouvrir : undefined} />

      {depots.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-nuit"><FileDown className="h-4 w-4" />Fichiers déposés par les terminaux</h3>
          <DataTable colonnes={[
            { cle: "nom", titre: "Fichier" },
            { cle: "terminal", titre: "Terminal" },
            { cle: "taille", titre: "Taille", type: "nombre", rendu: (d) => `${(d.taille / 1048576).toFixed(2)} Mo` },
            { cle: "cree_le", titre: "Déposé le", type: "date", valeur: (d) => d.cree_le, rendu: (d) => dateHeureFr(d.cree_le) },
            { cle: "actions", titre: "Actions", actions: true, rendu: (d) => (
              <span className="inline-flex gap-1">
                <BoutonIcone icone={Download} couleur="bleu" titre="Télécharger" onClick={() => avecAvis("Téléchargement en cours…", () => telecharger(`/terminaux-depots/${d.id}`, d.nom), "Fichier téléchargé.").catch(() => {})} />
                {ecriture && <BoutonIcone icone={Trash2} couleur="rouge" titre="Supprimer" onClick={() => { if (window.confirm(`Supprimer « ${d.nom} » ?`)) avecAvis("Suppression en cours…", () => del(`/terminaux-depots/${d.id}`), "Fichier supprimé.").then(charger).catch(() => {}); }} />}
              </span>
            ) },
          ]} lignes={depots} vide="Aucun fichier." />
        </div>
      )}

      {form && (
        <Modal titre={idEdit ? "Modifier le terminal" : "Nouveau terminal"} sousTitre="Terminaux de caisse" icone={Tablet} couleur="cyan" taille="xl" onFermer={() => setForm(null)} modifie
          pied={<BoutonPrincipal icone={Save} onClick={enregistrer} disabled={enCours || form.nom.trim().length < 2}>Enregistrer</BoutonPrincipal>}>
          <div className="space-y-3">
            <Champ label="Nom du terminal" requis aide="Ex. : Réception, Restaurant, Pressing"><Entree icone={Tablet} maxLength={60} value={form.nom} onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))} /></Champ>
            <Grille>
              <Champ label="Largeur du ticket" aide="Selon le papier de l'imprimante intégrée"><Liste value={form.config.largeur} onChange={(e) => majConfig("largeur", Number(e.target.value))} options={LARGEURS} /></Champ>
              <Champ label="Pied de ticket"><Entree maxLength={120} value={form.config.pied_ticket} onChange={(e) => majConfig("pied_ticket", e.target.value)} /></Champ>
            </Grille>
            <Grille>
              <Champ label="Message d'accueil (écran client)" aide="Affiché sur le 2e écran quand aucune facture n'est en cours"><Entree maxLength={80} value={form.config.message_accueil} onChange={(e) => majConfig("message_accueil", e.target.value)} /></Champ>
              <Champ label="Message de remerciement (écran client)"><Entree maxLength={80} value={form.config.message_merci} onChange={(e) => majConfig("message_merci", e.target.value)} /></Champ>
            </Grille>
            <div className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-sm font-semibold flex items-center gap-2"><KeyRound className="h-4 w-4" />Verrou des Réglages du terminal</div>
              <Champ label={form.pinDefini ? "Nouveau code PIN (laisser vide pour le conserver)" : "Code PIN (4 à 8 chiffres)"} aide="Demandé avant d'ouvrir les Réglages, depuis la page de connexion et depuis la liste des factures. Pris en compte à la prochaine connexion du terminal.">
                <ChampMotDePasse inputMode="numeric" maxLength={8} autoComplete="new-password" placeholder="Ex. 4821" value={form.config.pin_reglages}
                  onChange={(e) => majConfig("pin_reglages", e.target.value.replace(/\D/g, ""))} />
              </Champ>
              {form.pinDefini && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.config.pin_supprimer} onChange={(e) => majConfig("pin_supprimer", e.target.checked)} />Supprimer le verrou (Réglages libres)</label>}
            </div>
            {superAdmin && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-3">
                <div className="text-sm font-semibold">Apparence du 2e écran (super-administrateur)</div>
                <div className="flex flex-wrap gap-2">
                  {[["Noir", "#000000", "#7DD3FC", "#FFFFFF"], ["Gris foncé", "#1F2937", "#7DD3FC", "#FFFFFF"], ["Bleu nuit", "#0E1F3D", "#7DD3FC", "#FFFFFF"], ["Blanc", "#FFFFFF", "#1E90FF", "#0E1F3D"]].map(([n, f, t, x]) => (
                    <button type="button" key={n} className="px-3 py-1 rounded-lg border text-xs" style={{ background: f, color: x, borderColor: t }}
                      onClick={() => setForm((fm) => ({ ...fm, config: { ...fm.config, ecran_fond: f, ecran_titre: t, ecran_texte: x } }))}>{n}</button>
                  ))}
                </div>
                <Grille>
                  <Champ label="Fond"><input type="color" value={form.config.ecran_fond} onChange={(e) => majConfig("ecran_fond", e.target.value)} /></Champ>
                  <Champ label="Couleur du titre"><input type="color" value={form.config.ecran_titre} onChange={(e) => majConfig("ecran_titre", e.target.value)} /></Champ>
                  <Champ label="Couleur du texte"><input type="color" value={form.config.ecran_texte} onChange={(e) => majConfig("ecran_texte", e.target.value)} /></Champ>
                  <Champ label="Taille du montant" aide="30 à 80"><Entree type="number" min={30} max={80} value={form.config.ecran_taille_montant} onChange={(e) => majConfig("ecran_taille_montant", Number(e.target.value) || 58)} /></Champ>
                </Grille>
                <p className="text-xs text-slate-500">Enregistrez, puis sur le terminal : Réglages → « Tester l'écran client ». Noir par défaut : le plus net sur cet écran.</p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.config.ecran_client !== false} onChange={(e) => majConfig("ecran_client", e.target.checked)} />Utiliser le double écran (face client) si le terminal en possède un</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.config.lecture_sms} onChange={(e) => majConfig("lecture_sms", e.target.checked)} />Lire les SMS de paiement mobile (ils arrivent dans « SMS De Paiement », à vérifier)</label>
            {form.config.lecture_sms && <Champ label="Expéditeurs lus" aide="Noms des expéditeurs séparés par des virgules ; les autres SMS ne sont jamais lus"><Entree value={(form.config.expediteurs_sms || []).join(", ")} onChange={(e) => majConfig("expediteurs_sms", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} /></Champ>}
            <Champ label="Modes de paiement proposés" aide="Aucun coché = tous les modes">
              <div className="flex flex-wrap gap-3">{modes.map((m) => (
                <label key={m.cle} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.config.modes.includes(m.cle)} onChange={() => majConfig("modes", basculer(form.config.modes, m.cle))} />{m.libelle}</label>
              ))}</div>
            </Champ>
          </div>
        </Modal>
      )}

      {code && (
        <Modal titre="Code d'activation" sousTitre={code.nom} icone={KeyRound} couleur="violet" onFermer={() => setCode(null)}
          pied={<><BoutonPrincipal icone={Copy} couleur="clair" onClick={copier}>Copier</BoutonPrincipal><BoutonPrincipal onClick={() => setCode(null)}>Terminé</BoutonPrincipal></>}>
          <div className="space-y-3 text-center">
            <div className="select-all rounded-xl bg-slate-100 py-6 font-mono text-4xl font-bold tracking-widest text-nuit">{code.code}</div>
            <p className="text-sm text-amber-800">Valable 48 h, à saisir sur le terminal, <b>ne sera plus affiché</b>.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
