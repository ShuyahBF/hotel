// Bandeau « Nouvelle version disponible » : la page compare la version chargée à la version déployée toutes les 5 minutes
// et au retour sur l'onglet ; personne ne reste sur une page périmée sans le savoir. « Plus tard » masque le bandeau jusqu'à la version suivante.
import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { get } from "../lib/api";

export default function BandeauVersion() {
  const chargee = useRef(null);          // version au moment du chargement de la page
  const [nouvelle, setNouvelle] = useState(null);
  const [masquee, setMasquee] = useState(null); // version déjà refusée par « Plus tard »

  useEffect(() => {
    // Relit la version déployée ; l'erreur réseau est ignorée (connexion lente ou coupée)
    const verifier = async () => {
      try {
        const v = await get("/version");
        const cle = `${v.version}|${v.commit}`;
        if (!chargee.current) chargee.current = cle;
        else if (cle !== chargee.current) setNouvelle({ cle, version: v.version });
      } catch { /* ignoré */ }
    };
    verifier();
    const t = setInterval(verifier, 5 * 60 * 1000);
    const retour = () => document.visibilityState === "visible" && verifier();
    document.addEventListener("visibilitychange", retour);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", retour); };
  }, []);

  if (!nouvelle || masquee === nouvelle.cle) return null;
  return (
    <div role="status" className="no-print fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-3 bg-nuit px-3 py-2 text-sm text-white shadow-lg">
      <RefreshCw className="h-4 w-4 shrink-0 text-sky-300" />
      <span>Une nouvelle version ({nouvelle.version}) est disponible.</span>
      <button onClick={() => window.location.reload()} className="rounded-lg bg-brand px-3 py-1 text-xs font-semibold hover:bg-brand-dark">Actualiser maintenant</button>
      <button onClick={() => setMasquee(nouvelle.cle)} className="rounded-lg px-2 py-1 text-xs text-sky-200 hover:bg-white/10" aria-label="Plus tard"><X className="inline h-3.5 w-3.5" /> Plus tard</button>
    </div>
  );
}
