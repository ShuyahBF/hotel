// Choix d'un client : recherche (code ou nom selon le rôle) + création rapide d'une fiche (nom, prénom, téléphone, e-mail).
// Un 409 « doublon probable » du serveur est affiché avec la possibilité de créer quand même.
import React, { useEffect, useState } from "react";
import { Mail, Phone, Search, User, UserPlus, X } from "lucide-react";
import { Champ, Entree, Grille } from "../Champs";
import { BoutonPrincipal } from "../Boutons";
import { get, post } from "../../lib/api";
import { EXEMPLE_EMAIL, EXEMPLE_NOM } from "../../lib/constantes";

export default function ChampClient({ valeur, onChange, peutCreer = true }) {
  const [q, setQ] = useState("");
  const [resultats, setResultats] = useState([]);
  const [creation, setCreation] = useState(false);
  const [f, setF] = useState({ nom: "", prenom: "", telephone: "", email: "" });
  const [doublon, setDoublon] = useState("");
  const [erreur, setErreur] = useState("");

  // Recherche différée (400 ms après la dernière frappe)
  useEffect(() => {
    if (valeur || q.trim().length < 1) { setResultats([]); return undefined; }
    const t = setTimeout(() => get("/clients", { q, limite: 8 }).then(setResultats).catch(() => setResultats([])), 400);
    return () => clearTimeout(t);
  }, [q, valeur]);

  const creer = async (forcer = false) => {
    setErreur("");
    try {
      const c = await post("/clients", f, forcer ? { forcer: true } : undefined);
      onChange({ id: c.id, label: `${c.nom_affiche} (${c.code})` });
      setCreation(false); setDoublon("");
    } catch (e) {
      if (e.statut === 409) setDoublon(e.message); else setErreur(e.message);
    }
  };

  if (valeur) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm">
        <span className="flex items-center gap-2 font-medium text-emerald-900"><User className="h-4 w-4" />{valeur.label}</span>
        {!valeur.fixe && <button type="button" onClick={() => onChange(null)} className="rounded p-1 hover:bg-emerald-100" aria-label="Changer de client" title="Changer de client"><X className="h-4 w-4" /></button>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Entree icone={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un client (code, nom…)" aria-label="Rechercher un client" />
      {resultats.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded-lg border bg-white text-sm shadow-sm">
          {resultats.map((c) => (
            <li key={c.id}><button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-sky-50" onClick={() => { onChange({ id: c.id, label: `${c.nom_affiche} (${c.code})` }); setQ(""); }}>
              <span>{c.nom_affiche}</span><span className="text-xs text-slate-500">{c.code}</span></button></li>
          ))}
        </ul>
      )}
      {peutCreer && !creation && <button type="button" onClick={() => setCreation(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><UserPlus className="h-4 w-4" />Nouveau client</button>}
      {creation && (
        <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/60 p-3">
          <Grille>
            <Champ label="Nom" requis><Entree icone={User} value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder={EXEMPLE_NOM.split(" ")[0]} /></Champ>
            <Champ label="Prénom"><Entree icone={User} value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} placeholder={EXEMPLE_NOM.split(" ")[1]} /></Champ>
            <Champ label="Téléphone"><Entree icone={Phone} value={f.telephone} onChange={(e) => setF({ ...f, telephone: e.target.value })} placeholder="+226 70 12 34 56" /></Champ>
            <Champ label="E-mail"><Entree icone={Mail} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder={EXEMPLE_EMAIL} /></Champ>
          </Grille>
          {erreur && <p className="text-sm font-medium text-rose-700">{erreur}</p>}
          {doublon && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{doublon} <button type="button" className="font-semibold underline" onClick={() => creer(true)}>Créer quand même</button></p>}
          <div className="flex gap-2"><BoutonPrincipal icone={UserPlus} onClick={() => creer(false)}>Créer la fiche</BoutonPrincipal><BoutonPrincipal couleur="clair" onClick={() => setCreation(false)}>Annuler</BoutonPrincipal></div>
        </div>
      )}
    </div>
  );
}
