// Clients : fiches de renseignements (tableau triable, recherche, création / modification, historique).
import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, Plus, Search, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { get } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Entree } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import FicheClient from "../../components/clients/FicheClient";

export default function Clients() {
  const { peut, user } = useAuth();
  const [liste, setListe] = useState(null);
  const [q, setQ] = useState("");
  const [fiche, setFiche] = useState(null); // null | {} (création) | client
  const peutEcrire = peut("clients", true);

  // Charge la liste (le serveur filtre : nom pour la direction, code pour les autres) ; retourne le nombre de clients
  const charger = useCallback(async (texte = q) => {
    const r = await get("/clients", { q: texte });
    setListe(r);
    return r.length;
  }, [q]);
  // Recherche différée de 300 ms après la frappe
  useEffect(() => { const t = setTimeout(() => charger(q).catch((e) => toast.error(e.message)), 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const colonnes = [
    { cle: "code", titre: "Code", type: "texte", rendu: (c) => <b className="text-brand">{c.code}</b> },
    { cle: "nom_affiche", titre: "Client", type: "texte" },
    { cle: "nationalite", titre: "Nationalité", type: "texte" },
    { cle: "ville", titre: "Ville / pays", type: "texte", valeur: (c) => [c.ville, c.pays].filter(Boolean).join(", ") },
    { cle: "telephone", titre: "Téléphone", type: "texte" },
    { cle: "email", titre: "E-mail", type: "texte" },
    { cle: "nb_sejours", titre: "Séjours", type: "nombre", total: true },
    { cle: "fiche_complete", titre: "Fiche", type: "texte", valeur: (c) => (c.fiche_complete ? "Complète" : "Incomplète"),
      rendu: (c) => c.fiche_complete
        ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" />Complète</span>
        : <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700"><XCircle className="h-4 w-4" />Incomplète</span> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (c) => <BoutonIcone icone={Eye} titre="Ouvrir la fiche" couleur="bleu" onClick={() => setFiche(c)} /> },
  ];

  // Après enregistrement : recharge la liste et ferme la fenêtre
  const apres = () => { setFiche(null); charger().catch(() => {}); };

  return (
    <div>
      <PageEntete icone={Users} couleur="violet" titre="Clients" description="Fiches de renseignements : obligatoires à l'arrivée du client">
        <BoutonActualiser libelle="Clients" onActualiser={() => charger()} resultat={(n) => `Clients actualisés : ${n} fiche(s).`} />
        {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setFiche({})}>Nouveau client</BoutonPrincipal>}
      </PageEntete>
      <div className="mb-3 max-w-md">
        <Entree icone={Search} aria-label="Rechercher un client" value={q} onChange={(e) => setQ(e.target.value)} placeholder={user?.voit_identites ? "Nom, prénom, code, téléphone, e-mail…" : "Code client (ex. C0042)"} />
        {!user?.voit_identites && <p className="mt-1 text-[11px] text-slate-500">Identités anonymisées pour votre rôle : la recherche se fait par code client.</p>}
      </div>
      {!liste ? <Chargement /> : <DataTable colonnes={colonnes} lignes={liste} onLigne={setFiche} vide="Aucun client trouvé." />}
      {fiche && <FicheClient key={fiche.id || "nouveau"} client={fiche.id ? fiche : null} peutEcrire={peutEcrire} onFermer={() => setFiche(null)} onEnregistre={apres} />}
    </div>
  );
}
