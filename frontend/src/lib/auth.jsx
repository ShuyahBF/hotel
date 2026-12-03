// Session de l'utilisateur connecté : jeton, profil, droits par module (envoyés par le serveur).
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ecrireJeton, get, lireJeton, post } from "./api";
import { toutVider } from "./horsLigne";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [pret, setPret] = useState(false);

  // Au chargement : si un jeton existe, on relit le profil
  useEffect(() => {
    if (!lireJeton()) { setPret(true); return; }
    get("/moi").then(setUser).catch(() => ecrireJeton(null)).finally(() => setPret(true));
  }, []);

  // Session expirée (réponse 401) : retour à la connexion
  useEffect(() => {
    const h = () => setUser(null);
    window.addEventListener("hotel:session-expiree", h);
    return () => window.removeEventListener("hotel:session-expiree", h);
  }, []);

  const connecter = useCallback(async (email, mot_de_passe) => {
    const r = await post("/auth/connexion", { email, mot_de_passe });
    ecrireJeton(r.jeton);
    setUser(r.utilisateur);
    return r.utilisateur;
  }, []);
  // Déconnexion : le cache local et la file hors connexion sont vidés (aucune donnée ne reste sur le poste)
  const deconnecter = useCallback(() => { ecrireJeton(null); toutVider(); setUser(null); }, []);
  // peut("clients") = droit de lecture ; peut("clients", true) = droit d'écriture
  const peut = useCallback((module, ecriture = false) => !!user?.droits?.[module]?.[ecriture ? "ecriture" : "lecture"], [user]);

  return <Ctx.Provider value={{ user, pret, connecter, deconnecter, peut, setUser }}>{children}</Ctx.Provider>;
}
