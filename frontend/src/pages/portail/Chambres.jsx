// Chambres et appartements : vue Cartes / Tableau, filtres, changement d'état rapide, création / modification, détail.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BedDouble, Eye, LayoutGrid, Pencil, Plus, Search, Table2 } from "lucide-react";
import { toast } from "sonner";
import { get, patch } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { fcfa } from "../../lib/format";
import { STATUT_CHAMBRE } from "../../lib/constantes";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Entree, Liste } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Etat from "../../components/Etat";
import Commodites from "../../components/Commodites";
import { Vignette, vuesDe } from "../../components/GalerieChambre";
import Chargement from "../../components/Chargement";
import Vide from "../../components/Vide";
import FormChambre from "../../components/chambres/FormChambre";
import DetailChambre from "../../components/chambres/DetailChambre";

const ETATS_MODIFIABLES = ["libre", "nettoyage", "maintenance", "hors_service"];

export default function Chambres() {
  const { peut } = useAuth();
  const [liste, setListe] = useState(null);
  const [catalogue, setCatalogue] = useState([]);
  const [vue, setVue] = useState("cartes");
  const [f, setF] = useState({ q: "", type: "", statut: "", meuble: "", categorie: "" });
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(null); // null | {} (création) | chambre
  const peutEcrire = peut("chambres", true), peutStatut = peut("services", true);

  // Charge chambres (y compris inactives pour la direction) et catalogue ; retourne le nombre de chambres
  const charger = useCallback(async () => {
    const [c, cat] = await Promise.all([get("/chambres", { inactives: peutEcrire ? "true" : "" }), get("/commodites")]);
    setListe(c); setCatalogue(cat);
    return c.length;
  }, [peutEcrire]);
  useEffect(() => { charger().catch((e) => toast.error(e.message)); }, [charger]);

  const categories = useMemo(() => [...new Set((liste || []).map((c) => c.categorie))].sort(), [liste]);
  const filtrees = useMemo(() => (liste || []).filter((c) => {
    const t = f.q.trim().toLowerCase();
    return (!t || `${c.numero} ${c.nom} ${c.categorie}`.toLowerCase().includes(t)) && (!f.type || c.type === f.type) && (!f.statut || c.statut === f.statut)
      && (!f.meuble || String(c.meuble) === f.meuble) && (!f.categorie || c.categorie === f.categorie);
  }), [liste, f]);

  // Changement d'état rapide (« occupée » vient uniquement de l'arrivée du client)
  const changerEtat = async (c, statut) => {
    const id = toast.loading("Changement d'état en cours…");
    try { const r = await patch(`/chambres/${c.id}/statut`, { statut }); setListe((l) => l.map((x) => (x.id === c.id ? r : x))); toast.success(`Chambre ${c.numero} : ${STATUT_CHAMBRE[statut].libelle}.`, { id }); }
    catch (e) { toast.error(e.message, { id }); }
  };
  const SelectEtat = ({ c }) => (c.statut === "occupee" || !peutStatut ? <Etat table={STATUT_CHAMBRE} valeur={c.statut} /> : (
    <select aria-label={`État de la chambre ${c.numero}`} value={c.statut} onChange={(e) => changerEtat(c, e.target.value)} onClick={(e) => e.stopPropagation()} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs">
      {ETATS_MODIFIABLES.map((s) => <option key={s} value={s}>{STATUT_CHAMBRE[s].libelle}</option>)}
    </select>
  ));

  // Après enregistrement : remplace / ajoute la chambre dans la liste ; ferme la fenêtre sauf pour les photos
  const apresEnreg = (r, creation, reste) => {
    setListe((l) => (creation ? [...l, r].sort((a, b) => a.numero.localeCompare(b.numero, "fr", { numeric: true })) : l.map((x) => (x.id === r.id ? r : x))));
    if (!reste) setForm(null);
  };

  const colonnes = [
    { cle: "numero", titre: "N°", type: "texte", rendu: (c) => <b className="text-brand">{c.numero}</b> },
    { cle: "nom", titre: "Nom", type: "texte" },
    { cle: "type", titre: "Type", type: "texte", valeur: (c) => (c.type === "appartement" ? "Appartement" : "Chambre") },
    { cle: "categorie", titre: "Catégorie", type: "texte" },
    { cle: "meuble", titre: "Meublé", type: "texte", valeur: (c) => (c.meuble ? "Oui" : "Non") },
    { cle: "etage", titre: "Étage", type: "nombre" },
    { cle: "capacite", titre: "Capacité", type: "nombre", total: true },
    { cle: "tarif_nuit", titre: "Nuit", type: "montant", rendu: (c) => fcfa(c.tarif_nuit) },
    { cle: "tarif_semaine", titre: "Semaine", type: "montant", rendu: (c) => fcfa(c.tarif_semaine) },
    { cle: "tarif_mois", titre: "Mois", type: "montant", rendu: (c) => fcfa(c.tarif_mois) },
    { cle: "statut", titre: "État", type: "texte", valeur: (c) => STATUT_CHAMBRE[c.statut]?.libelle, rendu: (c) => <SelectEtat c={c} /> },
    { cle: "actions", titre: "Actions", actions: true, rendu: (c) => (
      <div className="flex gap-1"><BoutonIcone icone={Eye} titre="Voir le détail" couleur="bleu" onClick={() => setDetail(c)} />
        {peutEcrire && <BoutonIcone icone={Pencil} titre="Modifier" couleur="orange" onClick={() => setForm(c)} />}</div>) },
  ];

  return (
    <div>
      <PageEntete icone={BedDouble} couleur="cyan" titre="Chambres et appartements" description={`${liste ? liste.length : "…"} logement(s) — meublés ou non, à la nuit, à la semaine ou au mois`}>
        <div className="inline-flex overflow-hidden rounded-lg ring-1 ring-slate-300" role="group" aria-label="Mode d'affichage">
          {[["cartes", LayoutGrid, "Vue cartes"], ["tableau", Table2, "Vue tableau"]].map(([k, I, t]) => (
            <button key={k} onClick={() => setVue(k)} title={t} aria-label={t} aria-pressed={vue === k} className={`flex h-11 w-11 items-center justify-center sm:h-9 sm:w-9 ${vue === k ? "bg-brand text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}><I className="h-4 w-4" /></button>
          ))}
        </div>
        <BoutonActualiser libelle="Chambres" onActualiser={charger} resultat={(n) => `Chambres actualisées : ${n} logement(s).`} />
        {peutEcrire && <BoutonPrincipal icone={Plus} onClick={() => setForm({})}>Nouvelle chambre</BoutonPrincipal>}
      </PageEntete>

      {/* Filtres : listes déroulantes + recherche */}
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Entree icone={Search} aria-label="Rechercher" placeholder="Rechercher (n°, nom…)" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <Liste aria-label="Type" vide="Tous les types" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={[{ valeur: "chambre", libelle: "Chambres" }, { valeur: "appartement", libelle: "Appartements" }]} />
        <Liste aria-label="État" vide="Tous les états" value={f.statut} onChange={(e) => setF({ ...f, statut: e.target.value })} options={Object.entries(STATUT_CHAMBRE).map(([valeur, v]) => ({ valeur, libelle: v.libelle }))} />
        <Liste aria-label="Meublé" vide="Meublé ou non" value={f.meuble} onChange={(e) => setF({ ...f, meuble: e.target.value })} options={[{ valeur: "true", libelle: "Meublés" }, { valeur: "false", libelle: "Non meublés" }]} />
        <Liste aria-label="Catégorie" vide="Toutes les catégories" value={f.categorie} onChange={(e) => setF({ ...f, categorie: e.target.value })} options={categories} />
      </div>

      {!liste ? <Chargement /> : filtrees.length === 0 ? <Vide icone={BedDouble} titre="Aucune chambre ne correspond" texte="Modifiez les filtres ou la recherche." /> : vue === "tableau" ? (
        <DataTable colonnes={colonnes} lignes={filtrees} onLigne={setDetail} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtrees.map((c) => (
            <article key={c.id} className={`overflow-hidden rounded-xl border bg-white shadow-sm ${c.actif ? "" : "opacity-60"}`}>
              <button onClick={() => setDetail(c)} className="block h-44 w-full" aria-label={`Voir ${c.nom}`}><Vignette chambre={c} vue={vuesDe(c)[0]} mini /></button>
              <div className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><h3 className="truncate font-display font-semibold text-nuit"><span className="text-brand">{c.numero}</span> · {c.nom}</h3>
                    <p className="text-xs text-slate-500">{c.categorie} · étage {c.etage} · {c.capacite} pers. · {c.superficie} m²</p></div>
                  <SelectEtat c={c} />
                </div>
                <div className="flex flex-wrap gap-1 text-[11px] font-semibold">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5">{c.type === "appartement" ? "Appartement" : "Chambre"}</span>
                  <span className={`rounded-full px-2 py-0.5 ${c.meuble ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{c.meuble ? "Meublé(e)" : "Non meublé(e)"}</span>
                  {!c.actif && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">Inactive</span>}
                </div>
                <div className="grid grid-cols-3 gap-1 text-center text-[11px]">
                  {[["Nuit", c.tarif_nuit], ["Semaine", c.tarif_semaine], ["Mois", c.tarif_mois]].map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 py-1"><span className="block text-slate-500">{l}</span><b className="tabular-nums text-nuit">{fcfa(v)}</b></div>)}
                </div>
                <Commodites catalogue={catalogue} codes={c.commodites} compact />
                {c.sejour_actuel && <p className="text-xs text-emerald-800">Séjour {c.sejour_actuel.code} · départ le {c.sejour_actuel.depart.slice(8, 10)}/{c.sejour_actuel.depart.slice(5, 7)}</p>}
                <div className="flex justify-end gap-1"><BoutonIcone icone={Eye} titre="Voir le détail" couleur="bleu" onClick={() => setDetail(c)} />{peutEcrire && <BoutonIcone icone={Pencil} titre="Modifier" couleur="orange" onClick={() => setForm(c)} />}</div>
              </div>
            </article>
          ))}
        </div>
      )}
      {peutStatut && <p className="mt-3 text-[11px] text-slate-500">L'état « Occupée » ne se choisit pas ici : il vient de l'arrivée (check-in) du client.</p>}

      {detail && <DetailChambre chambre={detail} catalogue={catalogue} peutModifier={peutEcrire} onFermer={() => setDetail(null)} onModifier={() => { setForm(detail); setDetail(null); }} />}
      {form && <FormChambre chambre={form.id ? form : null} catalogue={catalogue} peutCatalogue={peut("parametres", true)} onFermer={() => setForm(null)} onEnregistre={apresEnreg} onCatalogue={(c) => setCatalogue((x) => [...x, c])} />}
    </div>
  );
}
