// Routes du site : pages publiques (accueil, ma réservation), connexion, portail du personnel (protégé par les droits de lecture).
import React, { Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { lazyRetry as lazy } from "./lib/chargementPage";
import ErreurPage from "./components/ErreurPage";
import { useAuth } from "./lib/auth";
import Layout from "./components/Layout";
import Chargement from "./components/Chargement";
import Connexion from "./pages/Connexion";
import BandeauVersion from "./components/BandeauVersion";
import Vide from "./components/Vide";
import { ShieldAlert } from "lucide-react";

// Pages chargées à la demande (le site public reste léger)
const Accueil = lazy(() => import("./pages/public/Accueil"));
const Confidentialite = lazy(() => import("./pages/public/Confidentialite"));
const MaReservation = lazy(() => import("./pages/public/MaReservation"));
const TableauDeBord = lazy(() => import("./pages/portail/TableauDeBord"));
const ArriveesDeparts = lazy(() => import("./pages/portail/ArriveesDeparts"));
const Reservations = lazy(() => import("./pages/portail/Reservations"));
const Chambres = lazy(() => import("./pages/portail/Chambres"));
const Clients = lazy(() => import("./pages/portail/Clients"));
const Factures = lazy(() => import("./pages/portail/Factures"));
const Paiements = lazy(() => import("./pages/portail/Paiements"));
const Services = lazy(() => import("./pages/portail/Services"));
const Personnel = lazy(() => import("./pages/portail/Personnel"));
const Messagerie = lazy(() => import("./pages/portail/Messagerie"));
const Entreprises = lazy(() => import("./pages/portail/Entreprises"));
const Automations = lazy(() => import("./pages/portail/Automations"));
const Enquete = lazy(() => import("./pages/public/Enquete"));
const MenuPublic = lazy(() => import("./pages/public/MenuDuJour"));
const Vehicules = lazy(() => import("./pages/portail/Vehicules"));
const Navette = lazy(() => import("./pages/portail/Navette"));
const Change = lazy(() => import("./pages/portail/Change"));
const Restauration = lazy(() => import("./pages/portail/Restauration"));
const Pressing = lazy(() => import("./pages/portail/Pressing"));
const Salles = lazy(() => import("./pages/portail/Salles"));
const Telephonie = lazy(() => import("./pages/portail/Telephonie"));
const Saisonnier = lazy(() => import("./pages/portail/Saisonnier"));
const SmsPaiements = lazy(() => import("./pages/portail/SmsPaiements"));
const Terminaux = lazy(() => import("./pages/portail/Terminaux"));
const Satisfaction = lazy(() => import("./pages/portail/Satisfaction"));
const MenuDuJour = lazy(() => import("./pages/portail/MenuDuJour"));
const TvCompte = lazy(() => import("./pages/public/TvCompte"));
const Rapports = lazy(() => import("./pages/portail/Rapports"));
const Parametres = lazy(() => import("./pages/portail/Parametres"));
const MonCompte = lazy(() => import("./pages/portail/MonCompte"));

// Protège le portail : connexion obligatoire
function Portail() {
  const { user, pret } = useAuth();
  if (!pret) return <Chargement plein />;
  if (!user) return <Navigate to="/connexion" replace />;
  return <Layout />;
}

// Protège une page selon le droit de lecture du module
function Page({ module, element }) {
  const { peut } = useAuth();
  if (module && !peut(module)) return <Vide icone={ShieldAlert} titre="Accès non autorisé" texte="Votre rôle n'a pas accès à cette page." />;
  const { pathname } = useLocation();
  return <ErreurPage key={pathname}>{element}</ErreurPage>;       // une page en erreur n'efface plus tout le site
}

export default function App() {
  return (
    <Suspense fallback={<Chargement plein />}>
      <BandeauVersion />
      <Routes>
        <Route path="/" element={<Accueil />} />
        <Route path="/confidentialite" element={<Confidentialite />} />
        <Route path="/ma-reservation" element={<MaReservation />} />
        <Route path="/ma-reservation/:code" element={<MaReservation />} />
        <Route path="/tv" element={<TvCompte />} />
        <Route path="/enquete/:jeton" element={<Enquete />} />
        <Route path="/menu" element={<MenuPublic />} />
        <Route path="/connexion" element={<Connexion />} />
        <Route path="/portail" element={<Portail />}>
          <Route index element={<Page module="tableau_bord" element={<TableauDeBord />} />} />
          <Route path="arrivees-departs" element={<Page module="reservations" element={<ArriveesDeparts />} />} />
          <Route path="reservations" element={<Page module="reservations" element={<Reservations />} />} />
          <Route path="chambres" element={<Page module="chambres" element={<Chambres />} />} />
          <Route path="clients" element={<Page module="clients" element={<Clients />} />} />
          <Route path="factures" element={<Page module="factures" element={<Factures />} />} />
          <Route path="entreprises" element={<Page module="entreprises" element={<Entreprises />} />} />
          <Route path="automations" element={<Page module="automations" element={<Automations />} />} />
          <Route path="vehicules" element={<Page module="vehicules" element={<Vehicules />} />} />
          <Route path="navette" element={<Page module="navette" element={<Navette />} />} />
          <Route path="tarifs-saisonniers" element={<Page module="saisonnier" element={<Saisonnier />} />} />
          <Route path="sms-paiements" element={<Page module="paiements" element={<SmsPaiements />} />} />
          <Route path="terminaux" element={<Page module="terminaux" element={<Terminaux />} />} />
          <Route path="change" element={<Page module="change" element={<Change />} />} />
          <Route path="restauration" element={<Page module="restauration" element={<Restauration />} />} />
          <Route path="pressing" element={<Page module="blanchisserie" element={<Pressing />} />} />
          <Route path="salles" element={<Page module="conferences" element={<Salles />} />} />
          <Route path="telephonie" element={<Page module="telephonie" element={<Telephonie />} />} />
          <Route path="satisfaction" element={<Page module="satisfaction" element={<Satisfaction />} />} />
          <Route path="menu-du-jour" element={<Page module="menu" element={<MenuDuJour />} />} />
          <Route path="rapports" element={<Page module="rapports" element={<Rapports />} />} />
          <Route path="paiements" element={<Page module="paiements" element={<Paiements />} />} />
          <Route path="services" element={<Page module="services" element={<Services />} />} />
          <Route path="personnel" element={<Page module="personnel" element={<Personnel />} />} />
          <Route path="messagerie" element={<Page module="messagerie" element={<Messagerie />} />} />
          <Route path="parametres" element={<Page module="parametres" element={<Parametres />} />} />
          <Route path="mon-compte" element={<MonCompte />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
