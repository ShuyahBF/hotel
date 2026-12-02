// Galerie de photos d'une chambre : vraies photos envoyées d'abord, puis les illustrations générées. Image principale + miniatures.
import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import RoomPhoto, { VUES } from "./RoomPhoto";

// Liste des vues : { type: "photo", url } ou { type: "illustration", vue }
// S'il existe de vraies photos, elles sont seules affichées ; sinon les 4 illustrations générées.
export function vuesDe(chambre) {
  const photos = (chambre.photos || []).map((url) => ({ type: "photo", url }));
  return photos.length ? photos : VUES.map((_, vue) => ({ type: "illustration", vue }));
}

// `mini` : miniature légère (480 px, ~30 ko) pour les cartes et vignettes ; la grande photo n'est chargée que dans la galerie (connexions lentes)
export function Vignette({ chambre, vue, className = "", mini = false }) {
  return vue.type === "photo"
    ? <img src={mini ? `${vue.url}?v=mini` : vue.url} alt={`Photo — ${chambre.nom}`} className={`h-full w-full object-cover ${className}`} loading="lazy" decoding="async" />
    : <RoomPhoto chambre={chambre} vue={vue.vue} className={className} />;
}

export default function GalerieChambre({ chambre, hauteur = "h-64 sm:h-80" }) {
  const vues = vuesDe(chambre);
  const [i, setI] = useState(0);
  const credit = vues[i].type === "photo" ? (chambre.credits || []).find((c) => c.url === vues[i].url) : null;
  const aller = (d) => setI((x) => (x + d + vues.length) % vues.length);
  return (
    <div>
      <div className={`relative overflow-hidden rounded-xl bg-slate-200 ${hauteur}`}>
        <Vignette chambre={chambre} vue={vues[i]} />
        <button onClick={() => aller(-1)} aria-label="Photo précédente" className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"><ChevronLeft className="h-5 w-5" /></button>
        <button onClick={() => aller(1)} aria-label="Photo suivante" className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"><ChevronRight className="h-5 w-5" /></button>
        <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white">{i + 1} / {vues.length}</span>
      </div>
      {/* Crédit de la photo (licence libre CC BY-SA : auteur et licence obligatoires) */}
      {credit && (
        <p className="mt-1 text-[11px] text-slate-500">
          Photo : {credit.auteur} — <a href={credit.licence_url} target="_blank" rel="noreferrer" className="underline">{credit.licence}</a> —{" "}
          <a href={credit.source} target="_blank" rel="noreferrer" className="underline">Wikimedia Commons</a> (image redimensionnée)
        </p>
      )}
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1 defile-fin">
        {vues.map((v, k) => (
          <button key={k} onClick={() => setI(k)} aria-label={`Voir la photo ${k + 1}`} className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg ring-2 ${k === i ? "ring-brand" : "ring-transparent opacity-70 hover:opacity-100"}`}>
            <Vignette chambre={chambre} vue={v} mini />
          </button>
        ))}
      </div>
    </div>
  );
}
