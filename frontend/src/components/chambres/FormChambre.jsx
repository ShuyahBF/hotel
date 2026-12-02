// Fenêtre UNIQUE de création / modification d'une chambre ou d'un appartement (sections à liseré, « Modifié, non enregistré »).
import React, { useMemo, useState } from "react";
import { BedDouble, Bath, Camera, FileText, Hash, Image as Img, Plus, Ruler, Save, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import Modal from "../Modal";
import { Champ, Entree, Grille, Interrupteur, Liste, Section, ZoneTexte } from "../Champs";
import { BoutonIcone, BoutonPrincipal } from "../Boutons";
import { IconeCommodite } from "../Commodites";
import { Vignette, vuesDe } from "../GalerieChambre";
import { avecAvis } from "../../lib/avis";
import { del, envoyerFichier, post, put } from "../../lib/api";
import { fcfa } from "../../lib/format";

const CATEGORIES = ["Standard", "Confort", "Supérieure", "Familiale", "Suite", "Studio", "Appartement", "Villa"];
const VIDE = { numero: "", nom: "", type: "chambre", categorie: "Standard", meuble: true, etage: 0, capacite: 2, nb_lits: 1, nb_pieces: 1, superficie: 20, tarif_nuit: 0, tarif_semaine: 0, tarif_mois: 0, description: "", commodites: ["ventilation"], actif: true };

export default function FormChambre({ chambre, catalogue, peutCatalogue, onFermer, onEnregistre, onCatalogue }) {
  const edition = !!chambre?.id;
  const [f, setF] = useState(() => ({ ...VIDE, ...(chambre || {}) }));
  const [modifie, setModifie] = useState(false);
  const [photos, setPhotos] = useState(chambre?.photos || []);
  const [autreCat, setAutreCat] = useState(chambre ? !CATEGORIES.includes(chambre.categorie) : false);
  const [nouvelle, setNouvelle] = useState("");
  const maj = (k, v) => { setF((x) => ({ ...x, [k]: v })); setModifie(true); };
  const num = (k) => (e) => maj(k, e.target.value === "" ? 0 : Number(e.target.value));

  // Commodités groupées par catégorie
  const groupes = useMemo(() => (catalogue || []).reduce((g, c) => ({ ...g, [c.categorie]: [...(g[c.categorie] || []), c] }), {}), [catalogue]);
  const basculer = (code) => maj("commodites", f.commodites.includes(code) ? f.commodites.filter((c) => c !== code) : [...f.commodites, code]);

  // Tarifs indicatifs : propose semaine / mois à partir du tarif de nuit (le gérant garde la main)
  const indicatif = f.tarif_nuit ? `Indicatif : semaine ≈ ${fcfa(f.tarif_nuit * 6)}, mois ≈ ${fcfa(f.tarif_nuit * 20)}` : "Saisissez d'abord le tarif de la nuit";

  const enregistrer = async () => {
    if (!f.numero.trim() || !f.nom.trim()) return toast.error("Le numéro et le nom sont obligatoires.");
    const corps = { numero: f.numero.trim(), nom: f.nom.trim(), type: f.type, categorie: f.categorie, meuble: f.meuble, etage: f.etage, capacite: f.capacite, nb_lits: f.nb_lits, nb_pieces: f.nb_pieces, superficie: f.superficie, tarif_nuit: f.tarif_nuit, tarif_semaine: f.tarif_semaine, tarif_mois: f.tarif_mois, description: f.description, commodites: f.commodites, actif: f.actif };
    try {
      const r = await avecAvis("Enregistrement de la chambre en cours…", () => (edition ? put(`/chambres/${chambre.id}`, corps) : post("/chambres", corps)), "Chambre enregistrée.");
      setModifie(false);
      onEnregistre(r, !edition);
    } catch { /* déjà signalé */ }
  };

  // Photos : envoi immédiat (la chambre doit exister)
  const ajouterPhoto = async (e) => {
    const fic = e.target.files?.[0]; e.target.value = "";
    if (!fic) return;
    try { const r = await avecAvis("Envoi de la photo en cours…", () => envoyerFichier(`/chambres/${chambre.id}/photos`, fic), "Photo ajoutée."); setPhotos(r.photos); onEnregistre(r, false, true); } catch { /* signalé */ }
  };
  const retirerPhoto = async (i) => {
    try { const r = await avecAvis("Suppression de la photo en cours…", () => del(`/chambres/${chambre.id}/photos/${i}`), "Photo retirée."); setPhotos(r.photos); onEnregistre(r, false, true); } catch { /* signalé */ }
  };
  const ajouterCommodite = async () => {
    if (nouvelle.trim().length < 2) return;
    try { const c = await avecAvis("Ajout de la commodité en cours…", () => post("/commodites", { libelle: nouvelle.trim(), categorie: "Équipements" }), "Commodité ajoutée."); setNouvelle(""); onCatalogue(c); maj("commodites", [...f.commodites, c.code]); } catch { /* signalé */ }
  };

  return (
    <Modal titre={edition ? `Modifier ${f.numero} · ${f.nom}` : "Nouvelle chambre ou appartement"} icone={BedDouble} taille="xl" onFermer={onFermer} modifie={modifie}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Fermer</BoutonPrincipal><BoutonPrincipal icone={Save} onClick={enregistrer} disabled={!modifie && edition}>Enregistrer</BoutonPrincipal></>}>
      <Section titre="Identification" icone={Hash}>
        <Grille>
          <Champ label="Numéro" requis><Entree icone={Hash} value={f.numero} onChange={(e) => maj("numero", e.target.value)} placeholder="Ex. 204 ou A3" /></Champ>
          <Champ label="Nom" requis><Entree icone={BedDouble} value={f.nom} onChange={(e) => maj("nom", e.target.value)} placeholder="Ex. Chambre Supérieure" /></Champ>
          <Champ label="Type" requis><Liste value={f.type} onChange={(e) => maj("type", e.target.value)} options={[{ valeur: "chambre", libelle: "Chambre" }, { valeur: "appartement", libelle: "Appartement" }]} /></Champ>
          <Champ label="Catégorie">
            <Liste value={autreCat ? "__autre" : f.categorie} onChange={(e) => { if (e.target.value === "__autre") { setAutreCat(true); maj("categorie", ""); } else { setAutreCat(false); maj("categorie", e.target.value); } }} options={[...CATEGORIES, { valeur: "__autre", libelle: "Autre…" }]} />
            {autreCat && <div className="mt-1"><Entree value={f.categorie} onChange={(e) => maj("categorie", e.target.value)} placeholder="Nom de la catégorie" /></div>}
          </Champ>
          <Champ label="Étage"><Entree type="number" min="0" value={f.etage} onChange={num("etage")} /></Champ>
          <div className="flex items-end"><Interrupteur checked={f.meuble} onChange={(v) => maj("meuble", v)} label="Meublé(e)" aide="Décochez pour un logement non meublé" /></div>
        </Grille>
        {edition && <div className="mt-2"><Interrupteur checked={f.actif} onChange={(v) => maj("actif", v)} label="Active (réservable)" /></div>}
      </Section>

      <Section titre="Capacité et tarifs" icone={Wallet} couleur="vert">
        <Grille colonnes={3}>
          <Champ label="Capacité (personnes)" requis><Entree type="number" min="1" value={f.capacite} onChange={num("capacite")} /></Champ>
          <Champ label="Lits"><Entree type="number" min="1" value={f.nb_lits} onChange={num("nb_lits")} /></Champ>
          <Champ label="Pièces"><Entree type="number" min="1" value={f.nb_pieces} onChange={num("nb_pieces")} /></Champ>
          <Champ label="Superficie (m²)"><Entree icone={Ruler} type="number" min="5" value={f.superficie} onChange={num("superficie")} /></Champ>
        </Grille>
        <div className="mt-3"><Grille colonnes={3}>
          <Champ label="Tarif de la nuit (FCFA TTC)" requis><Entree type="number" min="0" step="500" value={f.tarif_nuit} onChange={num("tarif_nuit")} /></Champ>
          <Champ label="Tarif de la semaine"><Entree type="number" min="0" step="500" value={f.tarif_semaine} onChange={num("tarif_semaine")} /></Champ>
          <Champ label="Tarif du mois"><Entree type="number" min="0" step="1000" value={f.tarif_mois} onChange={num("tarif_mois")} /></Champ>
        </Grille></div>
        <p className="mt-1 text-[11px] text-slate-500">{indicatif}. Si semaine ou mois est à 0, le tarif est déduit de la nuit (×7 / ×30).</p>
      </Section>

      <Section titre="Commodités" icone={Bath} couleur="cyan">
        {Object.entries(groupes).map(([cat, liste]) => (
          <div key={cat} className="mb-2">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{cat}</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {liste.map((c) => (
                <label key={c.code} className={`flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm ring-1 ${f.commodites.includes(c.code) ? "bg-sky-50 ring-sky-300" : "bg-white ring-slate-200"}`}>
                  <input type="checkbox" checked={f.commodites.includes(c.code)} disabled={c.standard} onChange={() => basculer(c.code)} />
                  <IconeCommodite nom={c.icone} className="h-4 w-4 text-sky-700" />
                  <span>{c.libelle}{c.standard && <em className="ml-1 text-[10px] text-slate-500">(standard, verrouillée)</em>}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
        {peutCatalogue && (
          <div className="mt-2 flex gap-2">
            <div className="flex-1"><Entree value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} placeholder="Nouvelle commodité (ex. Machine à café)" /></div>
            <BoutonIcone icone={Plus} titre="Ajouter la commodité au catalogue" couleur="vert" onClick={ajouterCommodite} />
          </div>
        )}
      </Section>

      <Section titre="Description" icone={FileText} couleur="violet">
        <ZoneTexte value={f.description} onChange={(e) => maj("description", e.target.value)} placeholder="Atouts de la chambre, vue, ambiance…" />
      </Section>

      <Section titre="Photos" icone={Camera} couleur="rose">
        {!edition ? <p className="text-sm text-slate-500">Enregistrez d'abord la chambre, puis ajoutez ses photos en la rouvrant.</p> : (
          <>
            <div className="flex flex-wrap gap-2">
              {photos.map((u, i) => (
                <div key={u} className="relative h-20 w-28 overflow-hidden rounded-lg ring-1 ring-slate-300">
                  <Vignette chambre={chambre} vue={{ type: "photo", url: u }} mini />
                  <button type="button" onClick={() => retirerPhoto(i)} title="Supprimer cette photo" aria-label="Supprimer cette photo" className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <label className="flex h-20 w-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand hover:text-brand">
                <Img className="h-5 w-5" />Ajouter
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={ajouterPhoto} />
              </label>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">JPG, PNG ou WebP (16 Mo au plus). Sans photo, une illustration générée est affichée ({vuesDe({ photos: [] }).length} vues).</p>
          </>
        )}
      </Section>
    </Modal>
  );
}
