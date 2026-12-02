// Fenêtre « détail » d'une chambre : galerie, commodités groupées, tarifs, séjour en cours (jamais de nom de client).
import React from "react";
import { BedDouble, Pencil } from "lucide-react";
import Modal from "../Modal";
import GalerieChambre from "../GalerieChambre";
import Commodites from "../Commodites";
import Etat from "../Etat";
import { BoutonPrincipal } from "../Boutons";
import { STATUT_CHAMBRE } from "../../lib/constantes";
import { dateFr, fcfa } from "../../lib/format";

export default function DetailChambre({ chambre: c, catalogue, peutModifier, onModifier, onFermer }) {
  return (
    <Modal titre={`${c.numero} · ${c.nom}`} sousTitre={`${c.categorie} · étage ${c.etage}`} icone={BedDouble} taille="apercu" onFermer={onFermer}
      pied={peutModifier && <BoutonPrincipal icone={Pencil} onClick={onModifier}>Modifier</BoutonPrincipal>}>
      <div className="grid gap-4 md:grid-cols-2">
        <GalerieChambre chambre={c} />
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Etat table={STATUT_CHAMBRE} valeur={c.statut} />
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">{c.type === "appartement" ? "Appartement" : "Chambre"}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">{c.meuble ? "Meublé(e)" : "Non meublé(e)"}</span>
          </div>
          <p className="text-slate-600">{c.description}</p>
          <ul className="grid grid-cols-2 gap-1 text-slate-700">
            <li>👥 {c.capacite} personne(s)</li><li>🛏️ {c.nb_lits} lit(s)</li><li>🚪 {c.nb_pieces} pièce(s)</li><li>📐 {c.superficie} m²</li>
          </ul>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[["Nuit", c.tarif_nuit], ["Semaine", c.tarif_semaine], ["Mois", c.tarif_mois]].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-sky-50 p-2 ring-1 ring-sky-200"><p className="text-[11px] text-slate-500">{l}</p><p className="font-display font-bold text-nuit tabular-nums">{fcfa(v)}</p></div>
            ))}
          </div>
          {c.sejour_actuel && <p className="rounded-lg bg-emerald-50 p-2 text-emerald-900 ring-1 ring-emerald-200">Séjour en cours : {c.sejour_actuel.code} · départ le {dateFr(c.sejour_actuel.depart)}</p>}
        </div>
      </div>
      <h3 className="mb-2 mt-4 font-display text-sm font-semibold text-nuit">Commodités</h3>
      <Commodites catalogue={catalogue} codes={c.commodites} />
    </Modal>
  );
}
