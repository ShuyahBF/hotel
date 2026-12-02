// Connexion du personnel : carte centrée avec logo, état du serveur, version (règle 2), saisie du mot de passe avec œil (règle 22).
import React, { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Building2, LogIn, Mail, ServerCog } from "lucide-react";
import { toast } from "sonner";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { EXEMPLE_EMAIL } from "../lib/constantes";
import { Champ, Entree } from "../components/Champs";
import ChampMotDePasse from "../components/ChampMotDePasse";
import Version from "../components/Version";
import Chargement from "../components/Chargement";

export default function Connexion() {
  const { user, connecter } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [mdp, setMdp] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [serveur, setServeur] = useState("verification"); // verification | actif | lent | injoignable
  const [hotel, setHotel] = useState("");

  // État du serveur : « Serveur actif », lent ou injoignable
  useEffect(() => {
    const t0 = Date.now();
    const lent = setTimeout(() => setServeur((s) => (s === "verification" ? "lent" : s)), 3000);
    get("/sante").then(() => setServeur("actif")).catch(() => setServeur("injoignable")).finally(() => clearTimeout(lent));
    get("/public/hotel").then((h) => setHotel(h.hotel_nom)).catch(() => {});
    return () => { clearTimeout(lent); void t0; };
  }, []);

  if (user) return <Navigate to="/portail" replace />;
  const envoyer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    const id = toast.loading("Patientez… connexion en cours");
    try {
      await connecter(email, mdp);
      toast.success("Connexion réussie.", { id });
      navigate("/portail");
    } catch (err) {
      toast.error(err.message, { id });
    } finally { setEnCours(false); }
  };
  const ETATS = { verification: ["Vérification du serveur…", "text-slate-500"], actif: ["Serveur actif", "text-emerald-600"], lent: ["Serveur lent à répondre…", "text-amber-600"], injoignable: ["Serveur injoignable", "text-rose-600"] };
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-nuit-dark via-nuit to-nuit-light p-4">
      <div className="w-full max-w-sm animate-fade-up rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-5 flex flex-col items-center text-center">
          <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-nuit text-white"><Building2 className="h-7 w-7" /></span>
          <h1 className="font-display text-xl font-bold text-nuit">{hotel || "Gestion hôtelière"}</h1>
          <p className="text-sm text-slate-500">Espace du personnel</p>
        </div>
        <form onSubmit={envoyer} className="space-y-3">
          <Champ label="Adresse e-mail" requis><Entree icone={Mail} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={EXEMPLE_EMAIL} autoComplete="username" /></Champ>
          <Champ label="Mot de passe" requis><ChampMotDePasse value={mdp} onChange={(e) => setMdp(e.target.value)} required /></Champ>
          <button disabled={enCours} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white shadow hover:bg-brand-dark disabled:opacity-60">
            <LogIn className="h-4 w-4" />Se connecter
          </button>
        </form>
        {enCours && <Chargement texte="Patientez…" />}
        <div className="mt-4 flex items-center justify-between text-xs">
          <span className={`inline-flex items-center gap-1 ${ETATS[serveur][1]}`}><ServerCog className="h-3.5 w-3.5" />{ETATS[serveur][0]}</span>
          <Link to="/" className="text-brand hover:underline">Retour au site</Link>
        </div>
        <p className="mt-3 text-center text-slate-400"><Version /></p>
      </div>
    </div>
  );
}
