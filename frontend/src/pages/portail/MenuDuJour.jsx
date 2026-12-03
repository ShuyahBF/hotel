// Menu du jour : composition par date (plats par catégorie, disponibilité, publication), diffusion WhatsApp aux clients en séjour, lien public /menu.
import React, { useCallback, useEffect, useState } from "react";
import { Copy, Plus, Save, Send, Trash2, UtensilsCrossed } from "lucide-react";
import { get, post, put } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import { useAuth } from "../../lib/auth";
import { aujourdhui } from "../../lib/format";
import PageEntete from "../../components/PageEntete";
import { BoutonActualiser, BoutonIcone, BoutonPrincipal } from "../../components/Boutons";
import { Champ, Entree, Grille, Interrupteur, Liste, Section } from "../../components/Champs";
import Chargement from "../../components/Chargement";
import { copier } from "../../components/parametres/WhatsApp";

const PLAT_VIDE = (categorie) => ({ categorie, nom: "", description: "", prix: 0, disponible: true });

export default function MenuDuJour() {
  const { peut } = useAuth();
  const ecriture = peut("menu", true);
  const [d, setD] = useState(null);                 // liste des menus + adresse publique + catégories
  const [jour, setJour] = useState(aujourdhui());   // date éditée
  const [f, setF] = useState(null);                 // formulaire du jour
  const [sale, setSale] = useState(false);

  // Charge la liste des menus ; retourne leur nombre (toast d'actualisation)
  const charger = useCallback(async () => { const r = await get("/menus"); setD(r); return r.menus.length; }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);

  // Quand la date ou les données changent, le formulaire reprend le menu enregistré de ce jour (ou un menu vide)
  useEffect(() => {
    if (!d) return;
    const m = d.menus.find((x) => x.date === jour);
    setF(m ? { titre: m.titre, note: m.note, publie: m.publie, plats: m.groupes.flatMap((g) => g.plats) } : { titre: "Menu du jour", note: "", publie: true, plats: [] });
    setSale(false);
  }, [d, jour]);
  if (!d || !f) return <Chargement />;

  const maj = (champ, v) => { setF((x) => ({ ...x, [champ]: v })); setSale(true); };
  const majPlat = (i, champ, v) => maj("plats", f.plats.map((p, j) => (j === i ? { ...p, [champ]: v } : p)));
  const enregistrer = () => avecAvis("Enregistrement du menu en cours…", () => put(`/menus/${jour}`, { ...f, plats: f.plats.filter((p) => p.nom.trim()).map((p) => ({ ...p, prix: Number(p.prix) || 0 })) }), "Menu enregistré.").then(charger).catch(() => {});
  const diffuser = () => {
    if (!window.confirm("Envoyer le lien du menu du jour par WhatsApp à tous les clients en séjour ?")) return;
    avecAvis("Diffusion du menu en cours…", () => post("/menus/diffuser"), (r) => `Menu diffusé : ${r.envoyes} envoi(s), ${r.echecs} échec(s).`).catch(() => {});
  };
  const supprimer = () => {
    if (!window.confirm("Supprimer le menu de ce jour ?")) return;
    avecAvis("Suppression du menu en cours…", () => import("../../lib/api").then((m) => m.del(`/menus/${jour}`)), "Menu supprimé.").then(charger).catch(() => {});
  };
  const existe = d.menus.some((m) => m.date === jour);
  const options = [...new Set([jour, ...d.menus.map((m) => m.date)])].sort().reverse().map((x) => ({ valeur: x, libelle: `${x}${x === aujourdhui() ? " (aujourd'hui)" : ""}` }));

  return (
    <div data-testid="page-menu">
      <PageEntete icone={UtensilsCrossed} couleur="orange" titre="Menu Du Jour" description="Composez le menu et partagez-le avec les clients.">
        <BoutonActualiser libelle="Menus" onActualiser={charger} resultat={(n) => `Menus actualisés : ${n} menu(s).`} />
        {ecriture && <BoutonPrincipal icone={Send} couleur="vert" onClick={diffuser}>Diffuser aux clients en séjour</BoutonPrincipal>}
      </PageEntete>
      <Section titre="Lien public du menu" icone={Copy} couleur="cyan">
        <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-xs ring-1 ring-slate-200">{d.adresse}</code>
          <button type="button" onClick={() => copier(d.adresse, "Lien du menu")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-brand ring-1 ring-brand"><Copy className="h-4 w-4" />Copier</button></div>
        <p className="mt-1 text-xs text-slate-500">La page affiche le menu publié d'aujourd'hui. Les plats indisponibles sont barrés.</p>
      </Section>
      <Section titre="Menu du jour" icone={UtensilsCrossed} couleur="orange">
        <Grille>
          <Champ label="Date du menu" aide="Choisissez un jour existant ou saisissez une nouvelle date."><Entree type="date" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} /></Champ>
          <Champ label="Menus existants"><Liste value={jour} options={options} onChange={(e) => setJour(e.target.value)} /></Champ>
          <Champ label="Titre" requis><Entree value={f.titre} maxLength={80} onChange={(e) => maj("titre", e.target.value)} disabled={!ecriture} /></Champ>
          <Champ label="Note" aide="Ex. « Service de 12 h à 15 h »"><Entree value={f.note} maxLength={300} onChange={(e) => maj("note", e.target.value)} disabled={!ecriture} /></Champ>
        </Grille>
        <div className="mt-3"><Interrupteur checked={f.publie} onChange={(v) => maj("publie", v)} label={f.publie ? "Publié : visible sur la page publique" : "Non publié : invisible des clients"} /></div>
      </Section>
      <Section titre="Plats" icone={UtensilsCrossed} couleur="vert">
        {f.plats.length === 0 && <p className="mb-2 text-sm text-slate-600">Aucun plat pour ce jour. Ajoutez un plat dans une catégorie.</p>}
        <ul className="space-y-2">
          {f.plats.map((p, i) => (
            <li key={i} className="grid items-end gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200 sm:grid-cols-[9rem_1fr_1fr_7rem_auto_auto]">
              <Champ label="Catégorie"><Liste value={p.categorie} options={d.categories.map((c) => ({ valeur: c.cle, libelle: c.libelle }))} onChange={(e) => majPlat(i, "categorie", e.target.value)} disabled={!ecriture} /></Champ>
              <Champ label="Nom" requis><Entree value={p.nom} maxLength={120} onChange={(e) => majPlat(i, "nom", e.target.value)} disabled={!ecriture} placeholder="Riz gras au poulet" /></Champ>
              <Champ label="Description"><Entree value={p.description} maxLength={240} onChange={(e) => majPlat(i, "description", e.target.value)} disabled={!ecriture} /></Champ>
              <Champ label="Prix (FCFA)" aide="0 = non affiché"><Entree type="number" min={0} value={p.prix} onChange={(e) => majPlat(i, "prix", e.target.value)} disabled={!ecriture} /></Champ>
              <div className="pb-2"><Interrupteur checked={p.disponible} onChange={(v) => majPlat(i, "disponible", v)} label="Disponible" /></div>
              {ecriture && <BoutonIcone icone={Trash2} titre="Retirer ce plat" couleur="rouge" onClick={() => maj("plats", f.plats.filter((_, j) => j !== i))} />}
            </li>
          ))}
        </ul>
        {ecriture && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <BoutonPrincipal icone={Plus} couleur="clair" onClick={() => maj("plats", [...f.plats, PLAT_VIDE(d.categories[1]?.cle || d.categories[0].cle)])}>Ajouter un plat</BoutonPrincipal>
            <BoutonPrincipal icone={Save} disabled={!sale} onClick={enregistrer}>Enregistrer</BoutonPrincipal>
            {existe && <BoutonIcone icone={Trash2} titre="Supprimer le menu de ce jour" couleur="rouge" onClick={supprimer} />}
            {sale && <span className="text-xs font-medium text-amber-700">Modifié, non enregistré</span>}
          </div>
        )}
      </Section>
    </div>
  );
}
