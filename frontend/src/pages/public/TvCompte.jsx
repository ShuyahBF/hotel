// Page /tv : compte du client en temps réel sur le téléviseur de la chambre (plein écran, lisible de loin, pilotable à la télécommande).
//  - Connexion : numéro de chambre + code à 6 chiffres reçu sur WhatsApp à l'arrivée (saisie du code masquée, pictogramme œil — règle 22).
//  - Ensuite : séjour, total dû / payé / reste, extras et paiements, relus toutes les 15 secondes.
// Aucune identité n'est affichée (le serveur n'en envoie pas). Aucune dépendance au portail du personnel : pas de Layout ni de session du personnel.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleDollarSign, Eye, EyeOff, LogOut, Wallet, WifiOff } from "lucide-react";
import { dateFr, fcfa } from "../../lib/format";

const CLE_JETON = "hotel_tv_jeton";
const RYTHME_MS = 15000;        // relecture du compte
const DEPLACEMENT_MS = 300000;  // anti-brûlure d'écran : léger décalage du contenu toutes les 5 minutes

// Stockage de la télé : peut échouer sur certaines Smart TV, on retombe alors sur la mémoire de la page
let jetonEnMemoire = "";
const lireJeton = () => { try { return localStorage.getItem(CLE_JETON) || jetonEnMemoire; } catch { return jetonEnMemoire; } };
const ecrireJeton = (v) => { jetonEnMemoire = v; try { if (v) localStorage.setItem(CLE_JETON, v); else localStorage.removeItem(CLE_JETON); } catch { /* stockage indisponible */ } };

// Appel réseau avec délai maximal de 15 s (réseau lent) ; retourne la réponse HTTP brute
async function appeler(chemin, options = {}) {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), 15000);
  try { return await fetch(`/api${chemin}`, { ...options, signal: ctrl.signal }); } finally { clearTimeout(minuterie); }
}

// Message lisible d'une réponse en erreur (le serveur renvoie `detail`)
async function messageErreur(rep) {
  try { const j = await rep.json(); if (typeof j.detail === "string") return j.detail; } catch { /* corps non JSON */ }
  return `Erreur ${rep.status}`;
}

const STYLES = `
.tvc-racine{position:fixed;inset:0;background:#0b1220;color:#f1f5f9;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;overflow:hidden}
.tvc-entete{display:flex;justify-content:space-between;align-items:center;padding:1.4vh 2.5vw;background:#111b30;border-bottom:.3vh solid #1e3a5f;font-size:3vh}
.tvc-entete b{font-size:3.6vh;letter-spacing:.02em}
.tvc-corps{flex:1;min-height:0;padding:2vh 2.5vw;display:flex;flex-direction:column;gap:2vh;transition:transform 1s}
.tvc-bandeau{background:#3b2a05;border:.3vh solid #f59e0b;border-radius:1.2vh;padding:1.2vh 1.6vw;font-size:2.8vh;color:#fde68a}
.tvc-sejour{display:flex;gap:3vw;font-size:3vh;color:#cbd5e1}
.tvc-sejour b{color:#f1f5f9}
.tvc-chiffres{display:flex;gap:2vw}
.tvc-carte{flex:1;background:#14213b;border:.3vh solid #1e3a5f;border-radius:1.6vh;padding:1.6vh 1.6vw}
.tvc-etiquette{display:flex;align-items:center;gap:.8vw;font-size:3vh;color:#94a3b8}
.tvc-montant{font-size:7vh;font-weight:700;margin-top:.8vh;font-variant-numeric:tabular-nums}
.tvc-du .tvc-montant{color:#e2e8f0}
.tvc-paye .tvc-montant{color:#4ade80}
.tvc-reste.tvc-attention{border-color:#f59e0b}.tvc-reste.tvc-attention .tvc-montant{color:#fbbf24}
.tvc-reste.tvc-solde{border-color:#22c55e}.tvc-reste.tvc-solde .tvc-montant{color:#4ade80}
.tvc-colonnes{flex:1;min-height:0;display:flex;gap:2vw}
.tvc-col{flex:1.4;min-width:0;display:flex;flex-direction:column}
.tvc-col + .tvc-col{flex:1}
.tvc-titre{font-size:3.2vh;color:#7dd3fc;margin-bottom:1vh}
.tvc-table{width:100%;border-collapse:collapse;font-size:2.7vh}
.tvc-table td{padding:.9vh .6vw;border-bottom:.15vh solid #1e3a5f}
.tvc-table td.tvc-d{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tvc-table tr.tvc-total td{font-weight:700;border-top:.3vh solid #38bdf8;color:#e2e8f0}
.tvc-vide{color:#64748b;font-size:2.8vh;padding:1vh .6vw}
.tvc-liste{flex:1;min-height:0;overflow:hidden}
.tvc-pied{display:flex;justify-content:flex-end;padding:0 2.5vw 1.6vh}
.tvc-sortie{display:inline-flex;align-items:center;gap:.8vw;min-height:6vh;padding:0 1.6vw;font-size:2.4vh;color:#94a3b8;background:transparent;border:.2vh solid #334155;border-radius:1vh;cursor:pointer}
.tvc-sortie:hover,.tvc-sortie:focus-visible{color:#f1f5f9;border-color:#38bdf8}
.tvc-centre{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:4vh}
.tvc-form{width:min(60vw,900px);display:flex;flex-direction:column;gap:2.4vh;margin-top:3vh;text-align:left}
.tvc-form label{font-size:3vh;color:#cbd5e1;display:block;margin-bottom:.8vh}
.tvc-champ{position:relative}
.tvc-champ input{width:100%;box-sizing:border-box;height:9vh;padding:0 7vh 0 2vw;font-size:4.4vh;letter-spacing:.15em;background:#14213b;color:#f1f5f9;border:.3vh solid #334155;border-radius:1.4vh;outline:none}
.tvc-champ input:focus{border-color:#38bdf8;box-shadow:0 0 0 .8vh rgba(56,189,248,.35)}
.tvc-oeil{position:absolute;right:0;top:0;height:9vh;min-width:44px;width:8vh;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:#94a3b8;cursor:pointer;border-radius:1.4vh}
.tvc-oeil:focus-visible{outline:.6vh solid #38bdf8}
.tvc-bouton{height:9vh;font-size:4vh;font-weight:700;color:#0b1220;background:#38bdf8;border:0;border-radius:1.4vh;cursor:pointer}
.tvc-bouton:focus-visible,.tvc-bouton:hover{outline:.8vh solid #f1f5f9}
.tvc-bouton:disabled{opacity:.6;cursor:wait}
.tvc-erreur{font-size:3vh;color:#fca5a5;background:#3b1219;border:.3vh solid #ef4444;border-radius:1.2vh;padding:1.2vh 1.6vw}
.tvc-aide{font-size:2.6vh;color:#94a3b8;max-width:60vw;line-height:1.5;margin-top:2vh}
@media (prefers-reduced-motion:reduce){.tvc-corps{transition:none}}
`;

// Ligne d'état « jamais la couleur seule » : pictogramme + texte
const Carte = ({ classe, Icone, etiquette, valeur, detail }) => (
  <div className={`tvc-carte ${classe}`}>
    <div className="tvc-etiquette"><Icone style={{ width: "3.4vh", height: "3.4vh" }} aria-hidden="true" />{etiquette}</div>
    <div className="tvc-montant">{valeur}</div>
    {detail && <div style={{ fontSize: "2.6vh", marginTop: ".4vh" }}>{detail}</div>}
  </div>
);

export default function TvCompte() {
  const [jeton, setJeton] = useState(lireJeton());
  const [compte, setCompte] = useState(null);
  const [hors, setHors] = useState(false);            // serveur injoignable : on garde le dernier compte affiché
  const [maintenant, setMaintenant] = useState(new Date());
  const [decalage, setDecalage] = useState(0);        // anti-brûlure d'écran
  const [message, setMessage] = useState("");         // « Session terminée »…
  // Formulaire de connexion
  const [hotel, setHotel] = useState("");
  const [chambre, setChambre] = useState("");
  const [code, setCode] = useState("");
  const [voir, setVoir] = useState(false);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const refChambre = useRef(null);

  // Horloge de l'en-tête et déplacement lent du contenu
  useEffect(() => {
    const h = setInterval(() => setMaintenant(new Date()), 15000);
    const d = setInterval(() => setDecalage((x) => (x + 1) % 4), DEPLACEMENT_MS);
    return () => { clearInterval(h); clearInterval(d); };
  }, []);

  // Nom de l'hôtel sur l'écran de connexion (facultatif : « Bienvenue » en repli)
  useEffect(() => {
    appeler("/hotel").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.hotel_nom || d?.nom) setHotel(d.hotel_nom || d.nom); }).catch(() => {});
  }, []);

  // Retour à la connexion (session terminée ou déconnexion volontaire)
  const sortir = useCallback((msg = "") => { ecrireJeton(""); setJeton(""); setCompte(null); setCode(""); setMessage(msg); }, []);

  // Relecture du compte ; 401 = session terminée ; réseau coupé = on garde le dernier contenu
  const charger = useCallback(async () => {
    try {
      const r = await appeler("/tv/compte", { headers: { "X-Tv-Jeton": lireJeton() } });
      if (r.status === 401) { sortir("Session terminée : saisissez de nouveau le numéro de chambre et le code."); return; }
      if (!r.ok) { setHors(true); return; }
      setCompte(await r.json());
      setHors(false);
    } catch { setHors(true); }
  }, [sortir]);

  useEffect(() => {
    if (!jeton) return undefined;
    charger();
    const t = setInterval(charger, RYTHME_MS);
    return () => clearInterval(t);
  }, [jeton, charger]);

  // Focus sur le premier champ à l'ouverture de la connexion (télécommande : pas de souris)
  useEffect(() => { if (!jeton) refChambre.current?.focus(); }, [jeton]);

  // Envoi du formulaire : numéro de chambre + code
  const valider = async (e) => {
    e.preventDefault();
    if (envoi) return;
    setErreur(""); setEnvoi(true);
    try {
      const r = await appeler("/tv/connexion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chambre: chambre.trim(), code: code.trim() }) });
      if (!r.ok) { setErreur(await messageErreur(r)); return; }
      const d = await r.json();
      ecrireJeton(d.jeton); setJeton(d.jeton); setCompte(d.compte); setHors(false); setMessage(""); setCode("");
    } catch { setErreur("Serveur injoignable : vérifiez la connexion internet de la chambre."); } finally { setEnvoi(false); }
  };

  const entete = (
    <div className="tvc-entete">
      <b>{compte?.hotel || hotel || "Bienvenue"}{compte ? ` · Chambre ${compte.chambre}` : ""}</b>
      <span>{hors && <><WifiOff style={{ width: "3vh", height: "3vh", verticalAlign: "middle" }} aria-hidden="true" /> connexion perdue — dernier compte affiché · </>}
        {maintenant.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</span>
    </div>
  );

  // ---------- Phase « connexion » ----------
  if (!jeton || !compte) {
    return (
      <div className="tvc-racine" data-testid="tv-compte">
        <style>{STYLES}</style>
        {entete}
        <div className="tvc-centre">
          <b style={{ fontSize: "5vh" }}>Votre compte de séjour</b>
          <form className="tvc-form" onSubmit={valider}>
            <div>
              <label htmlFor="tvc-chambre">Numéro de chambre</label>
              <div className="tvc-champ"><input id="tvc-chambre" ref={refChambre} value={chambre} onChange={(e) => setChambre(e.target.value)} autoComplete="off" inputMode="text" required /></div>
            </div>
            <div>
              <label htmlFor="tvc-code">Code reçu sur WhatsApp</label>
              <div className="tvc-champ">
                <input id="tvc-code" type={voir ? "text" : "password"} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="off" inputMode="numeric" maxLength={6} required />
                <button type="button" className="tvc-oeil" onClick={() => setVoir((v) => !v)} aria-label={voir ? "Masquer la saisie" : "Afficher la saisie"} title={voir ? "Masquer la saisie" : "Afficher la saisie"}>
                  {voir ? <EyeOff style={{ width: "4.4vh", height: "4.4vh" }} /> : <Eye style={{ width: "4.4vh", height: "4.4vh" }} />}
                </button>
              </div>
            </div>
            {(erreur || message) && <div className="tvc-erreur" role="alert">{erreur || message}</div>}
            <button type="submit" className="tvc-bouton" disabled={envoi || !chambre.trim() || code.length < 4}>{envoi ? "Vérification…" : "Voir mon compte"}</button>
          </form>
          <div className="tvc-aide">Le code à 6 chiffres vous a été envoyé sur WhatsApp à votre arrivée. Sans code, demandez-le à la réception.</div>
        </div>
      </div>
    );
  }

  // ---------- Phase « compte » ----------
  const soldee = compte.solde <= 0;
  const decal = [[0, 0], [1.2, .8], [-1.2, 1.2], [.8, -.8]][decalage];
  return (
    <div className="tvc-racine" data-testid="tv-compte">
      <style>{STYLES}</style>
      {entete}
      <div className="tvc-corps" style={{ transform: `translate(${decal[0]}vw, ${decal[1]}vh)` }}>
        {compte.facture_a_societe && <div className="tvc-bandeau">🏢 Séjour facturé à votre société : aucun règlement n'est attendu de votre part pour l'hébergement facturé.</div>}
        <div className="tvc-sejour">
          <span>Arrivée : <b>{dateFr(compte.arrivee)}</b></span>
          <span>Départ : <b>{dateFr(compte.depart)}</b></span>
          <span>Durée : <b>{compte.nuits} nuit{compte.nuits > 1 ? "s" : ""}</b></span>
        </div>
        <div className="tvc-chiffres">
          <Carte classe="tvc-du" Icone={CircleDollarSign} etiquette="Total dû" valeur={fcfa(compte.total_du)} />
          <Carte classe="tvc-paye" Icone={Wallet} etiquette="Déjà payé" valeur={fcfa(compte.paye)} />
          <Carte classe={`tvc-reste ${soldee ? "tvc-solde" : "tvc-attention"}`} Icone={soldee ? CheckCircle2 : Wallet} etiquette="Reste à payer"
            valeur={soldee ? "Compte soldé ✓" : fcfa(compte.solde)} />
        </div>
        <div className="tvc-colonnes">
          <div className="tvc-col">
            <div className="tvc-titre">Détail du séjour</div>
            <div className="tvc-liste">
              <table className="tvc-table">
                <tbody>
                  <tr><td>Hébergement — chambre {compte.chambre}</td><td className="tvc-d">{dateFr(compte.arrivee)}</td><td className="tvc-d">{fcfa(compte.hebergement)}</td></tr>
                  {compte.extras.slice(0, 8).map((x, i) => <tr key={i}><td>{x.libelle}</td><td className="tvc-d">{dateFr(x.date)}</td><td className="tvc-d">{fcfa(x.montant)}</td></tr>)}
                  {compte.extras.length > 8 && <tr><td colSpan={3} className="tvc-vide">… et {compte.extras.length - 8} autre(s) extra(s)</td></tr>}
                  {compte.extras.length === 0 && <tr><td colSpan={3} className="tvc-vide">Aucun extra pour le moment</td></tr>}
                  <tr className="tvc-total"><td>Total des extras</td><td /><td className="tvc-d">{fcfa(compte.total_extras)}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="tvc-col">
            <div className="tvc-titre">Paiements reçus</div>
            <div className="tvc-liste">
              {compte.paiements.length === 0 ? <div className="tvc-vide">Aucun paiement enregistré</div> : (
                <table className="tvc-table">
                  <tbody>{compte.paiements.map((p, i) => <tr key={i}><td>{dateFr(p.date)}</td><td>{p.mode}</td><td className="tvc-d">{fcfa(p.montant)}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="tvc-pied">
        <button type="button" className="tvc-sortie" onClick={() => sortir("")}><LogOut style={{ width: "2.8vh", height: "2.8vh" }} aria-hidden="true" />Changer de chambre / se déconnecter</button>
      </div>
    </div>
  );
}
