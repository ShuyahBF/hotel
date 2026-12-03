// Portail du personnel : barre latérale bleu nuit (charte SAWALI), bulles de notifications avec le NOMBRE (jamais la couleur seule,
// plafonné à « 99+ »), menu filtré par droits, pointage du personnel, version affichée (règle 2).
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  BarChart3, BedDouble, Bell, Building2, CalendarCheck, ClipboardCheck, CreditCard, Globe, LayoutDashboard, LogIn, LogOut, Menu, MessageCircle, Receipt, Settings,
  ShieldCheck, Sparkles, Star, UtensilsCrossed, Car, Plane, Banknote, ChefHat, Shirt, Presentation, Phone, CalendarRange, Tablet, UserCircle, Users, UsersRound, X, Clock3,
  MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { titreMenu } from "../lib/titreMenu";
import { avecAvis } from "../lib/avis";
import Version from "./Version";
import BandeauHorsLigne from "./BandeauHorsLigne";

// Compteurs des bulles du menu, partagés avec les pages (la messagerie les rafraîchit après lecture)
const CtxCompteurs = createContext({ compteurs: {}, rafraichir: () => {} });
export const useCompteurs = () => useContext(CtxCompteurs);

const MENU = [
  { to: "/portail", fin: true, libelle: "Tableau de bord", icone: LayoutDashboard, module: "tableau_bord" },
  { to: "/portail/arrivees-departs", libelle: "Arrivées et départs", icone: CalendarCheck, module: "reservations", bulle: "arrivees" },
  { to: "/portail/reservations", libelle: "Réservations", icone: ClipboardCheck, module: "reservations", bulle: "reservations" },
  { to: "/portail/chambres", libelle: "Chambres et appartements", icone: BedDouble, module: "chambres" },
  { to: "/portail/clients", libelle: "Clients", icone: Users, module: "clients" },
  { to: "/portail/factures", libelle: "Factures et proforma", icone: Receipt, module: "factures", bulle: "factures" },
  { to: "/portail/entreprises", libelle: "Comptes entreprises", icone: Building2, module: "entreprises" },
  { to: "/portail/paiements", libelle: "Caisse et paiements", icone: CreditCard, module: "paiements" },
  { to: "/portail/services", libelle: "Services de chambre", icone: Sparkles, module: "services", bulle: "services" },
  { to: "/portail/personnel", libelle: "Personnel", icone: UsersRound, module: "personnel" },
  { to: "/portail/messagerie", libelle: "Centre de messagerie", icone: MessageCircle, module: "messagerie", bulle: "messagerie" },
  { to: "/portail/automations", libelle: "Automations", icone: Bell, module: "automations" },
  { to: "/portail/vehicules", libelle: "Location de véhicules", icone: Car, module: "vehicules" },
  { to: "/portail/navette", libelle: "Navette aéroport", icone: Plane, module: "navette" },
  { to: "/portail/change", libelle: "Opérations de change", icone: Banknote, module: "change" },
  { to: "/portail/restauration", libelle: "Restauration Et Room Service", icone: ChefHat, module: "restauration" },
  { to: "/portail/pressing", libelle: "Blanchisserie Et Pressing", icone: Shirt, module: "blanchisserie" },
  { to: "/portail/salles", libelle: "Salles De Conférence", icone: Presentation, module: "conferences" },
  { to: "/portail/telephonie", libelle: "Téléphone Et Communications", icone: Phone, module: "telephonie" },
  { to: "/portail/tarifs-saisonniers", libelle: "Tarifs Saisonniers", icone: CalendarRange, module: "saisonnier" },
  { to: "/portail/sms-paiements", libelle: "SMS De Paiement", icone: MessageSquareText, module: "paiements" },
  { to: "/portail/terminaux", libelle: "Terminaux", icone: Tablet, module: "terminaux" },
  { to: "/portail/satisfaction", libelle: "Satisfaction", icone: Star, module: "satisfaction" },
  { to: "/portail/menu-du-jour", libelle: "Menu du jour", icone: UtensilsCrossed, module: "menu" },
  { to: "/portail/rapports", libelle: "Rapports", icone: BarChart3, module: "rapports" },
  { to: "/portail/parametres", libelle: "Paramètres", icone: Settings, module: "parametres" },
];

function Bulle({ n, libelle }) {
  if (!n) return null;
  return (
    <span className="ml-auto inline-flex min-w-[22px] items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white" aria-label={`${n} ${libelle || "à traiter"}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

// Bouton de pointage : arrivée / départ du membre du personnel connecté
function Pointage() {
  const [etat, setEtat] = useState(null);
  const charger = useCallback(() => get("/pointages/moi").then(setEtat).catch(() => {}), []);
  useEffect(() => { charger(); }, [charger]);
  if (!etat) return null;
  const agir = () => avecAvis(etat.en_poste ? "Pointage du départ en cours…" : "Pointage de l'arrivée en cours…",
    () => post(etat.en_poste ? "/pointages/moi/depart" : "/pointages/moi/arrivee").then(setEtat),
    etat.en_poste ? "Départ pointé : bonne fin de journée !" : "Arrivée pointée : bon service !").catch(() => {});
  return (
    <button onClick={agir} title={etat.en_poste ? "Pointer mon départ" : "Pointer mon arrivée"} aria-label={etat.en_poste ? "Pointer mon départ" : "Pointer mon arrivée"}
      className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ring-1 ${etat.en_poste ? "bg-emerald-50 text-emerald-800 ring-emerald-300" : "bg-amber-50 text-amber-800 ring-amber-300"}`}>
      <Clock3 className="h-4 w-4" /><span className="hidden sm:inline">{etat.en_poste ? "En poste · Pointer le départ" : "Pointer mon arrivée"}</span>
    </button>
  );
}

export default function Layout() {
  const { user, peut, deconnecter } = useAuth();
  const navigate = useNavigate();
  const [ouvert, setOuvert] = useState(false);
  const [compteurs, setCompteurs] = useState({});
  const [menuUser, setMenuUser] = useState(false);

  const rafraichir = useCallback(() => get("/notifications/compteurs").then(setCompteurs).catch(() => {}), []);
  // Bulles : relues toutes les 20 s et au retour sur l'onglet
  useEffect(() => {
    rafraichir();
    const t = setInterval(rafraichir, 20000);
    const v = () => document.visibilityState === "visible" && rafraichir();
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [rafraichir]);

  const sortir = () => { deconnecter(); toast.success("Vous êtes déconnecté."); navigate("/connexion"); };
  const menu = MENU.filter((m) => peut(m.module));

  const Barre = (
    <nav className="flex h-full flex-col bg-nuit text-slate-200" aria-label="Menu principal">
      <div className="flex items-center gap-3 px-4 py-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-white"><Building2 className="h-5 w-5" /></span>
        <div className="min-w-0">
          <p className="truncate font-display text-base font-bold text-white">{user.hotel}</p>
          <p className="text-[11px] text-sky-300">Gestion hôtelière</p>
        </div>
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2 defile-fin">
        {menu.map((m) => (
          <li key={m.to}>
            <NavLink to={m.to} end={m.fin} onClick={() => setOuvert(false)}
              className={({ isActive }) => `flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${isActive ? "bg-brand text-white shadow" : "hover:bg-white/10"}`}>
              <m.icone className="h-5 w-5 shrink-0" /><span className="truncate">{titreMenu(m.libelle)}</span>
              {m.bulle && <Bulle n={compteurs[m.bulle]} libelle={m.bulle === "messagerie" ? "messages non lus" : "à traiter"} />}
            </NavLink>
          </li>
        ))}
        <li>
          <a href="/" className="flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-white/10"><Globe className="h-5 w-5" />{titreMenu("Site public")}</a>
        </li>
      </ul>
      <div className="border-t border-white/10 px-4 py-3">
        <Version className="text-sky-200/80" />
      </div>
    </nav>
  );

  return (
    <CtxCompteurs.Provider value={{ compteurs, rafraichir }}>
      <div className="flex min-h-screen">
        <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 lg:block">{Barre}</aside>
        {ouvert && (
          <div className="no-print fixed inset-0 z-40 lg:hidden" onClick={() => setOuvert(false)}>
            <div className="absolute inset-0 bg-black/50" />
            <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw]" onClick={(e) => e.stopPropagation()}>{Barre}</aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* En-tête collant (verre dépoli) */}
          <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/20 bg-white/80 px-3 backdrop-blur-md sm:px-6">
            <button onClick={() => setOuvert(true)} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-100 lg:hidden" aria-label="Ouvrir le menu"><Menu className="h-5 w-5" /></button>
            <div className="flex-1" />
            <Pointage />
            <div className="relative">
              <button onClick={() => setMenuUser((v) => !v)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100" aria-haspopup="menu" aria-expanded={menuUser}>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-nuit text-sm font-bold text-white">{(user.prenom || user.nom || "?")[0]}</span>
                <span className="hidden text-left sm:block">
                  <span className="block text-sm font-semibold leading-tight text-nuit">{user.prenom} {user.nom}</span>
                  <span className="block text-[11px] text-slate-500">{user.role_libelle}</span>
                </span>
              </button>
              {menuUser && (
                <div className="absolute right-0 mt-1 w-64 rounded-xl border bg-white p-1 shadow-xl" role="menu" onMouseLeave={() => setMenuUser(false)}>
                  <div className="flex items-start gap-2 border-b px-3 py-2 text-xs text-slate-500">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    {user.voit_identites ? "Vous voyez les vraies identités (clients et personnel)." : "Identités clients et personnel anonymisées pour votre rôle."}
                  </div>
                  <NavLink to="/portail/mon-compte" onClick={() => setMenuUser(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50"><UserCircle className="h-4 w-4" />Mon Compte</NavLink>
                  <button onClick={sortir} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-700 hover:bg-rose-50"><LogOut className="h-4 w-4" />Se Déconnecter</button>
                </div>
              )}
            </div>
          </header>
          <BandeauHorsLigne />
          <main className="min-w-0 flex-1 p-3 sm:p-6"><div className="mx-auto w-full max-w-7xl"><Outlet /></div></main>
        </div>
      </div>
    </CtxCompteurs.Provider>
  );
}
