// Installation du site comme application (PWA) : iPhone / iPad (Safari : Partager → Sur l'écran d'accueil), Android et ordinateur (bouton du navigateur).
// Affiche l'état (déjà installée ou non) et les étapes adaptées à l'appareil ; jamais de blocage si le navigateur ne sait pas installer.
import React, { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { BoutonPrincipal } from "./Boutons";
import { Section } from "./Champs";

export default function InstallerApp() {
  const [invite, setInvite] = useState(null);   // évènement « beforeinstallprompt » (Android, Chrome, Edge)
  const installee = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    const surInvite = (e) => { e.preventDefault(); setInvite(e); };
    window.addEventListener("beforeinstallprompt", surInvite);
    return () => window.removeEventListener("beforeinstallprompt", surInvite);
  }, []);

  const installer = async () => {
    toast.info("Installation en cours…");
    invite.prompt();
    const { outcome } = await invite.userChoice;
    toast[outcome === "accepted" ? "success" : "info"](outcome === "accepted" ? "Application installée sur cet appareil." : "Installation annulée.");
    setInvite(null);
  };

  return (
    <Section titre="Installer l'application" icone={Smartphone} couleur="cyan">
      {installee ? (
        <p className="text-sm text-slate-700">✅ Vous utilisez déjà l'application installée sur cet appareil.</p>
      ) : ios ? (
        <div className="space-y-2 text-sm text-slate-700">
          <p>Sur iPhone ou iPad, ouvrez cette page dans <b>Safari</b>, puis :</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>touchez le bouton <b>Partager</b> (carré avec une flèche vers le haut) ;</li>
            <li>choisissez <b>« Sur l'écran d'accueil »</b> ;</li>
            <li>touchez <b>Ajouter</b> : l'icône « HMR » apparaît avec les autres applications.</li>
          </ol>
        </div>
      ) : invite ? (
        <BoutonPrincipal icone={Download} onClick={installer}>Installer l'application</BoutonPrincipal>
      ) : (
        <p className="text-sm text-slate-700">Dans le menu de votre navigateur, choisissez <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>.</p>
      )}
    </Section>
  );
}
