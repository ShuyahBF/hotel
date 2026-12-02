// Pied de page du site public avec la version et la date de déploiement (règle 2).
import React from "react";
import Version from "../Version";

export default function PiedSite({ hotel }) {
  return (
    <footer className="bg-nuit-dark py-6 text-center text-sm text-slate-400">
      <p className="font-display text-slate-200">{hotel?.hotel_nom}</p>
      <p className="mt-1">{hotel?.hotel_adresse}</p>
      <p className="mt-2"><a href="/confidentialite" className="underline hover:text-white">Confidentialité</a></p>
      <p className="mt-2"><Version className="text-slate-500" /></p>
    </footer>
  );
}
