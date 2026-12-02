// Tableau de bord : « Aujourd'hui » en haut, indicateurs de période, finances (si autorisées) et graphiques.
// Chaque bloc du serveur peut manquer (rôles réduits) : tout est lu avec des valeurs par défaut.
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar } from "recharts";
import {
  AlertTriangle, BarChart3, BedDouble, Banknote, CalendarCheck, CalendarX2, CircleDollarSign, Clock, LayoutDashboard, LogIn, LogOut, MessageCircle,
  Percent, PiggyBank, Receipt, Sparkles, TrendingUp, Users, Wallet, Wrench, Hourglass, Calendar, Hotel, HandCoins, CalendarRange,
} from "lucide-react";
import { get } from "../../lib/api";
import { aujourdhui, fcfa, nombre, pourcent, dateFr } from "../../lib/format";
import PageEntete, { Indicateur } from "../../components/PageEntete";
import { BoutonActualiser } from "../../components/Boutons";
import { Entree, Liste } from "../../components/Champs";
import Chargement from "../../components/Chargement";
import Vide from "../../components/Vide";
import { Barres, Beignet, Carte, COULEURS } from "../../components/tdb/Graphiques";

const PERIODES = [
  { valeur: "7", libelle: "7 derniers jours" }, { valeur: "30", libelle: "30 derniers jours" }, { valeur: "90", libelle: "90 derniers jours" },
  { valeur: "365", libelle: "12 derniers mois" }, { valeur: "perso", libelle: "Période personnalisée" },
];

export default function TableauDeBord() {
  const navigate = useNavigate();
  const [periode, setPeriode] = useState("30");
  const [du, setDu] = useState(aujourdhui(-29));
  const [au, setAu] = useState(aujourdhui());
  const [s, setS] = useState(null);
  const [erreur, setErreur] = useState("");

  // Charge les statistiques ; retourne le nombre de jours couverts (pour le toast de résultat)
  const charger = useCallback(async () => {
    const fin = periode === "perso" ? au : aujourdhui();
    const debut = periode === "perso" ? du : aujourdhui(-(Number(periode) - 1));
    try {
      const r = await get("/stats", { du: debut, au: fin });
      setS(r); setErreur("");
      return r.periode?.jours ?? 0;
    } catch (e) { setErreur(e.message); throw e; }
  }, [periode, du, au]);
  useEffect(() => { charger().catch(() => {}); }, [charger]);

  if (erreur && !s) return <Vide icone={AlertTriangle} titre="Impossible de charger les statistiques" texte={erreur} />;
  if (!s) return <Chargement texte="Patientez… calcul des statistiques" />;
  const a = s.aujourdhui || {}, k = s.kpi || {}, f = s.finance, serie = s.serie || [];
  const mensuel = (s.periode?.jours || 0) > 62;
  const go = (chemin) => () => navigate(chemin);

  return (
    <div>
      <PageEntete icone={LayoutDashboard} titre="Tableau de bord" description={`Période du ${dateFr(s.periode?.du)} au ${dateFr(s.periode?.au)} (${s.periode?.jours} jours)`}>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-52"><Liste icone={Calendar} aria-label="Période" value={periode} onChange={(e) => setPeriode(e.target.value)} options={PERIODES} /></div>
          {periode === "perso" && (
            <>
              <div className="w-40"><Entree type="date" aria-label="Du" value={du} max={au} onChange={(e) => setDu(e.target.value)} /></div>
              <div className="w-40"><Entree type="date" aria-label="Au" value={au} min={du} onChange={(e) => setAu(e.target.value)} /></div>
            </>
          )}
          <BoutonActualiser libelle="Tableau de bord" onActualiser={charger} resultat={(j) => `Tableau de bord actualisé : ${j} jours analysés.`} />
        </div>
      </PageEntete>

      {/* Bloc « Aujourd'hui » : en haut, cartes cliquables */}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Aujourd'hui</h2>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicateur icone={LogIn} couleur="vert" valeur={`${nombre(a.arrivees_effectuees)} / ${nombre(a.arrivees_attendues)}`} libelle="Arrivées effectuées / attendues" onClick={go("/portail/arrivees-departs")} />
        <Indicateur icone={LogOut} couleur="orange" valeur={`${nombre(a.departs_effectues)} / ${nombre(a.departs_attendus)}`} libelle="Départs effectués / attendus" onClick={go("/portail/arrivees-departs")} />
        <Indicateur icone={Users} couleur="bleu" valeur={nombre(a.en_sejour)} libelle="Clients en séjour" detail={`${nombre(a.occupees)} / ${nombre(a.chambres)} chambres · ${pourcent(a.taux_occupation)}`} onClick={go("/portail/reservations")} />
        <Indicateur icone={Hourglass} couleur="violet" valeur={nombre(a.en_attente_confirmation)} libelle="Réservations en attente" onClick={go("/portail/reservations")} />
        <Indicateur icone={Sparkles} couleur="cyan" valeur={nombre(a.chambres_a_nettoyer)} libelle="Chambres à nettoyer" onClick={go("/portail/services")} />
        <Indicateur icone={Wrench} couleur="rose" valeur={nombre(a.chambres_maintenance)} libelle="Chambres en maintenance" onClick={go("/portail/chambres")} />
        <Indicateur icone={Clock} couleur="orange" valeur={nombre(a.services_a_faire)} libelle="Prestations à faire" onClick={go("/portail/services")} />
        <Indicateur icone={MessageCircle} couleur="rouge" valeur={nombre(a.messages_non_lus)} libelle="Messages non lus" onClick={go("/portail/messagerie")} />
      </div>

      {/* Indicateurs de la période */}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Sur la période</h2>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Indicateur icone={Percent} couleur="bleu" valeur={pourcent(k.taux_occupation)} libelle="Taux d'occupation" detail={`${nombre(k.nuits_vendues)} / ${nombre(k.nuits_disponibles)} nuits`} />
        <Indicateur icone={BedDouble} couleur="vert" valeur={nombre(k.nuits_vendues)} libelle="Nuits vendues" />
        <Indicateur icone={CalendarRange} couleur="violet" valeur={`${k.duree_moyenne_sejour ?? 0} nuits`} libelle="Durée moyenne de séjour" />
        <Indicateur icone={CalendarCheck} couleur="cyan" valeur={`${k.delai_moyen_reservation ?? 0} jours`} libelle="Délai moyen de réservation" />
        <Indicateur icone={CalendarX2} couleur="rouge" valeur={pourcent(k.taux_annulation)} libelle="Taux d'annulation" detail={`${nombre(k.nb_reservations)} réservations · ${nombre(k.nb_clients)} clients`} />
      </div>

      {/* Finances : seulement si le serveur les envoie */}
      {s.finance_visible && f && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Finances</h2>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Indicateur icone={Hotel} couleur="bleu" valeur={fcfa(f.revenu_hebergement)} libelle="Revenu d'hébergement" />
            <Indicateur icone={Sparkles} couleur="violet" valeur={fcfa(f.revenu_services)} libelle="Revenu des services" detail={`Total : ${fcfa(f.revenu_total)}`} />
            <Indicateur icone={Banknote} couleur="vert" valeur={fcfa(f.encaissements)} libelle="Encaissements" />
            <Indicateur icone={Wallet} couleur="cyan" valeur={fcfa(f.caisse_du_jour)} libelle="Caisse du jour" onClick={go("/portail/paiements")} />
            <Indicateur icone={TrendingUp} couleur="orange" valeur={fcfa(f.adr)} libelle="ADR (prix moyen par nuit vendue)" />
            <Indicateur icone={CircleDollarSign} couleur="rose" valeur={fcfa(f.revpar)} libelle="RevPAR (revenu par chambre disponible)" />
            <Indicateur icone={Receipt} couleur="rouge" valeur={fcfa(f.impayes_total)} libelle="Impayés" detail={`${nombre(f.impayes_nombre)} facture(s) à encaisser`} onClick={go("/portail/factures")} />
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Occupation et revenu */}
        <Carte titre={`Occupation (%) et revenu — ${mensuel ? "par mois" : "par jour"}`} icone={BarChart3} className="lg:col-span-2">
          <div className="h-72" role="img" aria-label="Courbe du taux d'occupation et revenu d'hébergement sur la période">
            <ResponsiveContainer>
              <ComposedChart data={serie} margin={{ left: 4, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d) => (d.length > 7 ? d.slice(8, 10) + "/" + d.slice(5, 7) : d.slice(5) + "/" + d.slice(2, 4))} />
                <YAxis yAxisId="g" domain={[0, 100]} tick={{ fontSize: 11 }} unit=" %" width={48} />
                {s.finance_visible && <YAxis yAxisId="d" orientation="right" tick={{ fontSize: 11 }} tickFormatter={(v) => nombre(v / 1000) + " k"} width={56} />}
                <Tooltip formatter={(v, n) => [n === "Taux d'occupation" ? pourcent(v) : fcfa(v), n]} labelFormatter={(d) => (d.length > 7 ? dateFr(d) : d)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area yAxisId="g" type="monotone" dataKey="taux" name="Taux d'occupation" stroke="#1E90FF" fill="#1E90FF" fillOpacity={0.18} />
                {s.finance_visible && <Line yAxisId="d" type="monotone" dataKey="revenu" name="Revenu d'hébergement" stroke="#10b981" strokeWidth={2} dot={false} />}
                {s.finance_visible && mensuel && <Bar yAxisId="d" dataKey="encaisse" name="Encaissé" fill="#f59e0b" opacity={0.6} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Carte>

        <Carte titre="Chambres par état (aujourd'hui)" icone={BedDouble}><Beignet donnees={s.chambres_par_statut} /></Carte>
        <Carte titre="Réservations par statut" icone={Calendar}><Beignet donnees={s.reservations_par_statut} /></Carte>
        <Carte titre="Réservations par source" icone={PiggyBank}><Beignet donnees={s.reservations_par_source} /></Carte>
        <Carte titre="Réservations par type de séjour" icone={CalendarRange}><Beignet donnees={s.reservations_par_type_sejour} /></Carte>
        <Carte titre="Parc : chambres et appartements" icone={Hotel}><Beignet donnees={s.chambres_par_type} /></Carte>
        <Carte titre="Nationalités des clients" icone={Users}><Barres donnees={s.nationalites} couleur="#8b5cf6" /></Carte>
        <Carte titre="Motifs de séjour" icone={Users}><Barres donnees={s.motifs} couleur="#06b6d4" /></Carte>
        {f && <Carte titre="Encaissements par mode de paiement" icone={Banknote}><Barres donnees={f.par_mode} montant couleur="#10b981" /></Carte>}
        {f && <Carte titre="Encaissements : caisse ou en ligne" icone={Wallet}><Beignet donnees={f.par_source} montant /></Carte>}
        {f && <Carte titre="Revenu par type de séjour" icone={CircleDollarSign}><Beignet donnees={f.par_type_sejour} montant /></Carte>}
        {f && <Carte titre="Top chambres par revenu" icone={TrendingUp}><Barres donnees={f.top_chambres} montant couleur="#1E90FF" /></Carte>}
        {f && <Carte titre="Services : montant par type" icone={Sparkles}><Barres donnees={(f.services || []).map((x) => ({ nom: `${x.nom} (${x.nombre})`, valeur: x.montant }))} montant couleur="#f59e0b" /></Carte>}
        {s.services_par_agent && (
          <Carte titre="Prestations par agent (terminées)" icone={Sparkles}>
            <Barres donnees={s.services_par_agent.map((x) => ({ nom: x.agent, valeur: x.termine }))} couleur="#ec4899" />
          </Carte>
        )}
      </div>
    </div>
  );
}
