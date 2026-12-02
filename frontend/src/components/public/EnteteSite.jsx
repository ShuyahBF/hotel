// En-tête du site public : nom de l'hôtel, menu (majuscule à chaque mot, règle 18) et accès à l'espace du personnel.
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Building2, LogIn, Menu, X } from "lucide-react";
import { titreMenu } from "../../lib/titreMenu";

// Liens du menu : ancres de la page d'accueil et page « Ma réservation »
const LIENS = [
  { href: "/#hebergements", libelle: "Nos hébergements" },
  { href: "/#commodites", libelle: "Commodités" },
  { to: "/ma-reservation", libelle: "Ma réservation" },
  { href: "/#contact", libelle: "Contact" },
];

export default function EnteteSite({ nom }) {
  const [ouvert, setOuvert] = useState(false);
  const lien = "rounded-lg px-3 py-2 text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white";
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-nuit/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
        <Link to="/" className="flex items-center gap-2 text-white" aria-label="Accueil">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand"><Building2 className="h-5 w-5" /></span>
          <span className="font-display text-lg font-bold">{nom || "Hôtel"}</span>
        </Link>
        <nav className="ml-auto hidden items-center gap-1 md:flex" aria-label="Menu du site">
          {LIENS.map((l) => (l.to
            ? <Link key={l.libelle} to={l.to} className={lien}>{titreMenu(l.libelle)}</Link>
            : <a key={l.libelle} href={l.href} className={lien}>{titreMenu(l.libelle)}</a>))}
          <Link to="/connexion" className="ml-2 inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-dark">
            <LogIn className="h-4 w-4" />{titreMenu("Espace du personnel")}
          </Link>
        </nav>
        <button onClick={() => setOuvert((v) => !v)} className="ml-auto flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10 md:hidden" aria-label="Menu" aria-expanded={ouvert}>
          {ouvert ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {ouvert && (
        <nav className="flex flex-col gap-1 border-t border-white/10 px-4 pb-3 md:hidden" aria-label="Menu du site">
          {LIENS.map((l) => (l.to
            ? <Link key={l.libelle} to={l.to} onClick={() => setOuvert(false)} className={lien}>{titreMenu(l.libelle)}</Link>
            : <a key={l.libelle} href={l.href} onClick={() => setOuvert(false)} className={lien}>{titreMenu(l.libelle)}</a>))}
          <Link to="/connexion" className="mt-1 inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white"><LogIn className="h-4 w-4" />{titreMenu("Espace du personnel")}</Link>
        </nav>
      )}
    </header>
  );
}
