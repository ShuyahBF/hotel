// Centre de messagerie (calqué sur SAWALI) : liste des contacts + fenêtre de conversation, envoi groupé, modèles, export CSV.
import React, { useCallback, useEffect, useState } from "react";
import { Download, LayoutTemplate, MessageCircle, Search, Send } from "lucide-react";
import { get, post, telecharger } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { useCompteurs } from "../../components/Layout";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonPrincipal } from "../../components/Boutons";
import { Entree, Liste } from "../../components/Champs";
import Chargement from "../../components/Chargement";
import ListeContacts from "../../components/messagerie/ListeContacts";
import FenetreConversation from "../../components/messagerie/FenetreConversation";
import EnvoiGroupe from "../../components/messagerie/EnvoiGroupe";
import ModelesMessages from "../../components/messagerie/ModelesMessages";

const TRIS = [{ valeur: "recent", libelle: "Plus récents d'abord" }, { valeur: "alpha", libelle: "Ordre alphabétique" }, { valeur: "nonlus", libelle: "Non lus d'abord" }];

export default function Messagerie() {
  const { user } = useAuth();
  const { rafraichir } = useCompteurs();
  const [contacts, setContacts] = useState(null);
  const [groupes, setGroupes] = useState([]);
  const [modeles, setModeles] = useState([]);
  const [q, setQ] = useState("");
  const [filtre, setFiltre] = useState("tous");
  const [tri, setTri] = useState("recent");
  const [selection, setSelection] = useState([]); // ids clients cochés (envoi groupé)
  const [ouvert, setOuvert] = useState(null); // contact dont la conversation est ouverte
  const [groupe, setGroupe] = useState(false);
  const [gestionModeles, setGestionModeles] = useState(false);
  const direction = ["super_admin", "admin", "gerant"].includes(user.role);
  const peutGroupe = [...["super_admin", "admin", "gerant"], "receptionniste", "vendeur"].includes(user.role);

  // Relit la liste des contacts (la recherche est faite par le serveur : un rôle anonymisé ne peut chercher que par code)
  const charger = useCallback(async () => {
    const l = await get("/messagerie/contacts", { q, filtre, tri });
    setContacts(l);
    rafraichir();
    return l.length;
  }, [q, filtre, tri, rafraichir]);
  const chargerModeles = useCallback(() => get("/messagerie/modeles").then(setModeles).catch(() => {}), []);

  useEffect(() => { const t = setTimeout(() => charger().catch(erreur), 250); return () => clearTimeout(t); }, [charger]);
  useEffect(() => { get("/messagerie/groupes").then(setGroupes).catch(() => {}); chargerModeles(); }, [chargerModeles]);
  // Relecture automatique toutes les 15 s (nouveaux messages, bulles)
  useEffect(() => { const t = setInterval(() => charger().catch(() => {}), 15000); return () => clearInterval(t); }, [charger]);

  // Ouvre une conversation ; un client sans conversation en reçoit une (création côté serveur)
  const ouvrir = async (c) => {
    if (c.id) { setOuvert(c); return; }
    try { const nouveau = await avecAvis("Ouverture de la conversation en cours…", () => post("/messagerie/conversations", {}, { client_id: c.client_id }), "Conversation ouverte."); setOuvert(nouveau); charger(); } catch { /* déjà signalé */ }
  };
  const visibles = (contacts || []).filter((c) => c.client_id);
  const tousCoches = visibles.length > 0 && visibles.every((c) => selection.includes(c.client_id));
  const basculer = (id) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toutBasculer = () => setSelection(tousCoches ? selection.filter((id) => !visibles.some((c) => c.client_id === id)) : [...new Set([...selection, ...visibles.map((c) => c.client_id)])]);
  const exporter = () => avecAvis("Export CSV en cours…", () => telecharger("/messagerie/contacts/export.csv", "contacts-messagerie.csv"), "Export CSV téléchargé.").catch(() => {});
  const totalNonLus = (contacts || []).reduce((s, c) => s + c.non_lus, 0);

  const optionsFiltre = [
    { valeur: "tous", libelle: "Tous les contacts" }, { valeur: "nonlus", libelle: "Non lus" }, { valeur: "clients", libelle: "Clients" },
    { valeur: "visiteurs", libelle: "Visiteurs du site" }, { valeur: "equipe", libelle: "Équipe" }, { valeur: "bloques", libelle: "Bloqués" },
    ...groupes.map((g) => ({ valeur: `groupe:${g}`, libelle: `Groupe : ${g}` })),
  ];
  return (
    <div data-testid="page-messagerie">
      <PageEntete icone={MessageCircle} couleur="cyan" titre="Centre De Messagerie" description={`${totalNonLus} message(s) non lu(s) · clients, visiteurs du site et équipe`}>
        <div className="flex flex-wrap items-center gap-2 boutons-distincts">
          <BoutonActualiser libelle="Contacts" onActualiser={charger} resultat={(n) => `Contacts actualisés : ${n} contact(s).`} />
          <button type="button" onClick={exporter} title="Exporter la liste en CSV" aria-label="Exporter la liste en CSV" className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-white text-emerald-700 ring-1 ring-emerald-300 hover:bg-emerald-50 sm:h-9 sm:w-9"><Download className="h-4 w-4" /></button>
          <button type="button" onClick={() => setGestionModeles(true)} title="Modèles de messages" aria-label="Modèles de messages" className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-white text-amber-700 ring-1 ring-amber-300 hover:bg-amber-50 sm:h-9 sm:w-9"><LayoutTemplate className="h-4 w-4" /></button>
          {peutGroupe && <BoutonPrincipal icone={Send} couleur="nuit" disabled={!selection.length} onClick={() => setGroupe(true)}>Envoi groupé ({selection.length})</BoutonPrincipal>}
        </div>
      </PageEntete>
      {/* Barre d'outils : recherche, filtre et tri en listes déroulantes */}
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_14rem_14rem]">
        <Entree icone={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={user.voit_identites ? "Rechercher un nom, un code, un téléphone…" : "Rechercher par code client (ex. C0042)"} aria-label="Rechercher un contact" />
        <Liste value={filtre} onChange={(e) => setFiltre(e.target.value)} options={optionsFiltre} aria-label="Filtrer les contacts" />
        <Liste value={tri} onChange={(e) => setTri(e.target.value)} options={TRIS} aria-label="Trier les contacts" />
      </div>
      {visibles.length > 0 && (
        <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={tousCoches} onChange={toutBasculer} data-testid="tout-selectionner" />Tout sélectionner (contacts visibles) · {selection.length} coché(s)</label>
      )}
      {contacts === null ? <Chargement /> : <ListeContacts contacts={contacts} selection={selection} onBasculer={basculer} onOuvrir={ouvrir} ouvertId={ouvert?.id ?? null} />}
      {ouvert && <FenetreConversation key={ouvert.id} contact={ouvert} modeles={modeles} onFermer={() => { setOuvert(null); charger().catch(() => {}); }} onMaj={() => { charger().catch(() => {}); }} />}
      {groupe && <EnvoiGroupe clientIds={selection} modeles={modeles} onFermer={() => setGroupe(false)} onFait={() => { setGroupe(false); setSelection([]); charger().catch(() => {}); }} />}
      {gestionModeles && <ModelesMessages modeles={modeles} peutGerer={direction} onFermer={() => setGestionModeles(false)} onMaj={chargerModeles} />}
    </div>
  );
}
