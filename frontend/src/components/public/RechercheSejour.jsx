// Barre de recherche de séjour : arrivée, type de séjour, durée (départ calculé), personnes, type, meublé.
import React from "react";
import { BedDouble, CalendarDays, Clock, Search, Sofa, Users } from "lucide-react";
import { Champ, Entree, Liste } from "../Champs";
import { dateFr } from "../../lib/format";
import { LIBELLE_DUREE, MAX_DUREE, aujourdhui, departPour } from "./sejour";

export default function RechercheSejour({ valeur, onChange, onRechercher, enCours }) {
  const v = valeur;
  const maj = (k, x) => onChange({ ...v, [k]: x });
  const depart = departPour(v.type_sejour, v.arrivee, Number(v.nombre));
  const options = Array.from({ length: MAX_DUREE[v.type_sejour] }, (_, i) => ({ valeur: String(i + 1), libelle: String(i + 1) }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onRechercher(); }} className="rounded-2xl bg-white p-4 shadow-2xl" aria-label="Recherche de séjour">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Champ label="Date d'arrivée"><Entree icone={CalendarDays} type="date" min={aujourdhui()} value={v.arrivee} onChange={(e) => maj("arrivee", e.target.value)} /></Champ>
        <Champ label="Type de séjour">
          <Liste icone={Clock} value={v.type_sejour} onChange={(e) => onChange({ ...v, type_sejour: e.target.value, nombre: "1" })}
            options={[{ valeur: "nuit", libelle: "À la nuit" }, { valeur: "semaine", libelle: "À la semaine" }, { valeur: "mois", libelle: "Au mois" }]} />
        </Champ>
        <Champ label={LIBELLE_DUREE[v.type_sejour]} aide={depart ? `Départ le ${dateFr(depart)}` : "Choisissez la date d'arrivée"}>
          <Liste icone={Clock} value={v.nombre} onChange={(e) => maj("nombre", e.target.value)} options={options} />
        </Champ>
        <Champ label="Personnes"><Entree icone={Users} type="number" min="1" max="20" value={v.personnes} onChange={(e) => maj("personnes", e.target.value)} /></Champ>
        <Champ label="Type d'hébergement">
          <Liste icone={BedDouble} value={v.type} onChange={(e) => maj("type", e.target.value)} vide="Chambres et appartements"
            options={[{ valeur: "chambre", libelle: "Chambre" }, { valeur: "appartement", libelle: "Appartement" }]} />
        </Champ>
        <Champ label="Mobilier">
          <Liste icone={Sofa} value={v.meuble} onChange={(e) => maj("meuble", e.target.value)} vide="Meublé ou non"
            options={[{ valeur: "true", libelle: "Meublé" }, { valeur: "false", libelle: "Non meublé" }]} />
        </Champ>
        <div className="flex items-end sm:col-span-2">
          <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white shadow hover:bg-brand-dark disabled:opacity-60">
            <Search className="h-4 w-4" />Rechercher
          </button>
        </div>
      </div>
    </form>
  );
}
