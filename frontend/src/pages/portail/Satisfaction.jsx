// Satisfaction : résultats des enquêtes envoyées aux clients (moyenne par critère, taux de réponse, recommandation, réponses détaillées).
// Les noms ne sont affichés que si le serveur les envoie (rôles autorisés) ; sinon « Client C0042 ».
import React, { useCallback, useEffect, useState } from "react";
import { MessageSquareHeart, Send, Star, ThumbsUp, TrendingUp } from "lucide-react";
import { get } from "../../lib/api";
import { erreur } from "../../lib/avis";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import { BoutonActualiser } from "../../components/Boutons";
import { Section } from "../../components/Champs";
import DataTable from "../../components/DataTable";
import Chargement from "../../components/Chargement";
import { dateHeureFr, pourcent } from "../../lib/format";

// Note sur 5 avec étoile (pictogramme + chiffre, jamais la couleur seule)
const Note = ({ v }) => (v === null || v === undefined ? "—" : <span className="inline-flex items-center gap-1 tabular-nums"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />{Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}</span>);

export default function Satisfaction() {
  const [d, setD] = useState(null);
  // Charge les statistiques ; retourne le nombre de réponses (pour le toast d'actualisation)
  const charger = useCallback(async () => { const r = await get("/enquetes"); setD(r); return r.repondues; }, []);
  useEffect(() => { charger().catch(erreur); }, [charger]);
  if (!d) return <Chargement />;

  const colonnes = [
    { cle: "date", titre: "Date", type: "date", rendu: (r) => dateHeureFr(r.date) },
    { cle: "client", titre: "Client", type: "texte" },
    { cle: "chambre", titre: "Chambre", type: "texte" },
    { cle: "moment", titre: "Moment", type: "texte", valeur: (r) => (r.moment === "sejour" ? "Pendant le séjour" : "Fin de séjour") },
    { cle: "moyenne", titre: "Moyenne", type: "nombre", rendu: (r) => <Note v={r.moyenne} /> },
    { cle: "recommande", titre: "Recommande", type: "texte", valeur: (r) => (r.recommande === null || r.recommande === undefined ? "" : r.recommande ? "Oui" : "Non") },
    { cle: "commentaire", titre: "Commentaire", type: "texte", rendu: (r) => <span className="block max-w-md truncate" title={r.commentaire}>{r.commentaire || "—"}</span> },
  ];

  return (
    <div data-testid="page-satisfaction">
      <PageEntete icone={MessageSquareHeart} couleur="rose" titre="Satisfaction" description="Avis des clients sur l'hôtel, la chambre, le personnel et les services.">
        <BoutonActualiser libelle="Satisfaction" onActualiser={charger} resultat={(n) => `Satisfaction actualisée : ${n} réponse(s).`} />
      </PageEntete>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicateur icone={Star} couleur="orange" libelle="Note moyenne (sur 5)" valeur={d.moyenne === null ? "—" : d.moyenne.toLocaleString("fr-FR")} />
        <Indicateur icone={Send} couleur="bleu" libelle="Taux de réponse" valeur={pourcent(d.taux_reponse)} detail={`${d.repondues} réponse(s) sur ${d.envoyees} enquête(s)`} />
        <Indicateur icone={ThumbsUp} couleur="vert" libelle="Recommandent l'hôtel" valeur={d.recommandation_pct === null ? "—" : pourcent(d.recommandation_pct)} />
        <Indicateur icone={TrendingUp} couleur="violet" libelle="Dernier mois" valeur={d.par_mois.length ? d.par_mois[d.par_mois.length - 1].moyenne.toLocaleString("fr-FR") : "—"} detail={d.par_mois.length ? d.par_mois[d.par_mois.length - 1].mois : ""} />
      </div>
      <Section titre="Moyenne par critère" icone={Star} couleur="orange">
        <ul className="space-y-2">
          {d.criteres.map((c) => (
            <li key={c.cle} className="flex items-center gap-3 text-sm">
              <span className="w-64 shrink-0 truncate text-slate-700">{c.libelle}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${c.libelle} : ${c.moyenne ?? "aucune note"} sur 5`}>
                <span className="block h-full rounded-full bg-amber-500" style={{ width: `${((c.moyenne || 0) / 5) * 100}%` }} />
              </span>
              <span className="w-24 text-right tabular-nums text-slate-700">{c.moyenne === null ? "—" : `${c.moyenne.toLocaleString("fr-FR")} / 5`} <span className="text-[11px] text-slate-400">({c.nb})</span></span>
            </li>
          ))}
        </ul>
      </Section>
      <Section titre="Évolution par mois" icone={TrendingUp} couleur="violet">
        <DataTable sansDefilement compact vide="Aucune réponse pour le moment." colonnes={[
          { cle: "mois", titre: "Mois", type: "texte" },
          { cle: "moyenne", titre: "Moyenne", type: "nombre", rendu: (r) => <Note v={r.moyenne} /> },
          { cle: "nb", titre: "Réponses", type: "nombre" },
        ]} lignes={d.par_mois.map((m) => ({ ...m, id: m.mois }))} />
      </Section>
      <Section titre="Réponses détaillées" icone={MessageSquareHeart} couleur="rose">
        <DataTable colonnes={colonnes} lignes={d.reponses} vide="Aucune réponse pour le moment." />
      </Section>
    </div>
  );
}
