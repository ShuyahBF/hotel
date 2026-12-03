// Page publique « Enquête de satisfaction » (/enquete/:jeton) : le client note son séjour avec le lien reçu sur WhatsApp.
// Aucune connexion ; aucune identité affichée (seulement l'hôtel, la chambre et les dates).
import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Star, CheckCircle2, AlertTriangle, ThumbsUp, ThumbsDown, Send } from "lucide-react";
import { get, post } from "../../lib/api";
import { dateFr } from "../../lib/format";

// Rangée de 5 étoiles cliquables (zone tactile de 44 px)
function Etoiles({ valeur, onChange, libelle }) {
  return (
    <div role="radiogroup" aria-label={libelle} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={valeur === n} aria-label={`${n} sur 5`} onClick={() => onChange(valeur === n ? 0 : n)}
          className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
          <Star className={`h-7 w-7 ${n <= valeur ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
        </button>
      ))}
    </div>
  );
}

// Cadre commun (bandeau bleu nuit + carte blanche)
function Cadre({ hotel, slogan, children }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-nuit px-4 py-6 text-center text-white">
        <h1 className="font-display text-xl font-bold">{hotel || "Notre hôtel"}</h1>
        {slogan && <p className="mt-1 text-sm text-slate-300">{slogan}</p>}
      </header>
      <main className="mx-auto max-w-xl px-4 py-6">{children}</main>
    </div>
  );
}

// Message plein cadre (merci, déjà répondu, lien invalide)
function Message({ icone: Icone, couleur, titre, texte }) {
  return (
    <div className="rounded-xl bg-white p-8 text-center shadow-sm">
      <Icone className={`mx-auto h-12 w-12 ${couleur}`} />
      <h2 className="mt-3 font-display text-lg font-semibold text-nuit">{titre}</h2>
      <p className="mt-1 text-sm text-slate-600">{texte}</p>
    </div>
  );
}

export default function Enquete() {
  const { jeton } = useParams();
  const [info, setInfo] = useState(null);
  const [invalide, setInvalide] = useState(false);
  const [notes, setNotes] = useState({});
  const [recommande, setRecommande] = useState(null);
  const [commentaire, setCommentaire] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [merci, setMerci] = useState(false);

  // Chargement des informations de l'enquête
  useEffect(() => { get(`/public/enquetes/${jeton}`).then(setInfo).catch(() => setInvalide(true)); }, [jeton]);

  // Envoi de la réponse (seules les notes données sont envoyées ; la note « hôtel » est obligatoire)
  async function envoyer(e) {
    e.preventDefault();
    setErreur("");
    const donnees = Object.fromEntries(Object.entries(notes).filter(([, v]) => v > 0));
    if (!donnees.hotel) { setErreur("Donnez au moins une note générale pour l'hôtel."); return; }
    setEnvoi(true);
    try {
      await post(`/public/enquetes/${jeton}`, { notes: donnees, recommande, commentaire });
      setMerci(true);
    } catch (ex) {
      if (ex.statut === 409) setInfo((i) => ({ ...i, deja_repondu: true }));
      else setErreur(ex.message);
    } finally { setEnvoi(false); }
  }

  if (invalide) return <Cadre><Message icone={AlertTriangle} couleur="text-amber-500" titre="Lien invalide" texte="Ce lien d'enquête est inconnu ou a expiré. Demandez-en un nouveau à la réception." /></Cadre>;
  if (!info) return <Cadre><p className="py-10 text-center text-sm text-slate-500">Chargement…</p></Cadre>;
  if (merci) return <Cadre hotel={info.hotel} slogan={info.slogan}><Message icone={CheckCircle2} couleur="text-emerald-500" titre="Merci pour votre avis !" texte="Vos notes nous aident à nous améliorer. Au plaisir de vous accueillir de nouveau." /></Cadre>;
  if (info.deja_repondu) return <Cadre hotel={info.hotel} slogan={info.slogan}><Message icone={CheckCircle2} couleur="text-brand" titre="Vous avez déjà répondu" texte="Merci, votre avis a bien été enregistré." /></Cadre>;

  return (
    <Cadre hotel={info.hotel} slogan={info.slogan}>
      <form onSubmit={envoyer} className="space-y-4">
        <div className="rounded-xl border-l-4 border-brand bg-white p-4 shadow-sm">
          <h2 className="font-display font-semibold text-nuit">Votre avis sur votre séjour</h2>
          <p className="text-sm text-slate-600">Chambre {info.chambre} · du {dateFr(info.arrivee)} au {dateFr(info.depart)}</p>
        </div>
        {info.criteres.map((c) => (
          <div key={c.cle} className="rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm font-medium text-nuit">{c.libelle}{c.cle === "hotel" && <span className="text-red-500"> *</span>}</p>
            <Etoiles valeur={notes[c.cle] || 0} libelle={c.libelle} onChange={(n) => setNotes((x) => ({ ...x, [c.cle]: n }))} />
          </div>
        ))}
        <div className="rounded-xl bg-white p-4 shadow-sm">
          <p className="mb-2 text-sm font-medium text-nuit">Recommanderiez-vous notre hôtel ?</p>
          <div className="flex gap-2">
            {[[true, "Oui", ThumbsUp], [false, "Non", ThumbsDown]].map(([v, t, I]) => (
              <button key={t} type="button" onClick={() => setRecommande(recommande === v ? null : v)}
                className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border text-sm font-medium ${recommande === v ? "border-brand bg-brand text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                <I className="h-4 w-4" />{t}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm">
          <label htmlFor="commentaire" className="mb-2 block text-sm font-medium text-nuit">Un commentaire ? (facultatif)</label>
          <textarea id="commentaire" rows={4} maxLength={1000} value={commentaire} onChange={(e) => setCommentaire(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30" placeholder="Ce que vous avez aimé, ce que nous pouvons améliorer…" />
        </div>
        {erreur && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
        <button type="submit" disabled={envoi} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand font-semibold text-white disabled:opacity-60">
          <Send className="h-4 w-4" />{envoi ? "Envoi en cours…" : "Envoyer mon avis"}
        </button>
      </form>
    </Cadre>
  );
}
