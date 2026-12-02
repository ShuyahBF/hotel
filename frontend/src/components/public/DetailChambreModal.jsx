// Fenêtre de détails d'une chambre : galerie, description, caractéristiques, toutes les commodités, tarifs.
import React from "react";
import { BedDouble, CalendarPlus, Layers, Maximize2, Sofa, Users } from "lucide-react";
import Modal from "../Modal";
import GalerieChambre from "../GalerieChambre";
import Commodites from "../Commodites";
import { fcfa } from "../../lib/format";

export default function DetailChambreModal({ chambre: c, catalogue, avecDates, unite, onReserver, onFermer }) {
  const fiche = [
    [Users, `${c.capacite} personne(s)`], [BedDouble, `${c.nb_lits} lit(s)`], [Layers, `${c.nb_pieces} pièce(s)`],
    [Maximize2, `${c.superficie} m²`], [Sofa, c.meuble ? "Meublé" : "Non meublé"],
  ];
  return (
    <Modal titre={c.nom} sousTitre={`${c.type === "appartement" ? "Appartement" : "Chambre"} n° ${c.numero} · ${c.categorie} · étage ${c.etage}`} icone={BedDouble} taille="apercu" onFermer={onFermer}
      pied={<button onClick={onReserver} disabled={avecDates && !c.disponible} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"><CalendarPlus className="h-4 w-4" />Réserver cet hébergement</button>}>
      <div className="grid gap-5 lg:grid-cols-2">
        <GalerieChambre chambre={c} />
        <div className="space-y-4">
          <p className="text-sm text-slate-700">{c.description}</p>
          <ul className="flex flex-wrap gap-2">
            {fiche.map(([I, t]) => <li key={t} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"><I className="h-3.5 w-3.5" />{t}</li>)}
          </ul>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[["À la nuit", c.tarif_nuit], ["À la semaine", c.tarif_semaine], ["Au mois", c.tarif_mois]].map(([l, p]) => (
              <div key={l} className="rounded-xl border border-l-4 border-l-brand bg-white p-2"><p className="text-[11px] text-slate-500">{l}</p><p className="font-display text-sm font-bold text-nuit">{fcfa(p)}</p></div>
            ))}
          </div>
          {avecDates && <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">Pour vos dates ({c.periodes} {unite}) : <b>{fcfa(c.prix_sejour)}</b> — {c.disponible ? "disponible" : "complet"}.</p>}
        </div>
      </div>
      <h3 className="mb-2 mt-5 font-display font-semibold text-nuit">Commodités</h3>
      <Commodites catalogue={catalogue} codes={c.commodites} />
    </Modal>
  );
}
