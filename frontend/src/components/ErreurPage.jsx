// Garde-fou d'une page : si elle plante à l'affichage (ou si son fichier ne se charge pas), on montre un message avec « Actualiser »
// au lieu d'une page blanche ; le menu reste utilisable. `cle` change à chaque navigation pour réarmer le garde-fou.
import React from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";

export default class ErreurPage extends React.Component {
  state = { erreur: null };
  static getDerivedStateFromError(erreur) { return { erreur }; }
  componentDidCatch(erreur) { console.error("Page en erreur :", erreur); }
  render() {
    if (!this.state.erreur) return this.props.children;
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-amber-200 bg-amber-50 p-6 text-center space-y-3 mt-10">
        <TriangleAlert className="mx-auto h-8 w-8 text-amber-600" />
        <div className="font-semibold text-slate-800">Cette page n'a pas pu s'afficher</div>
        <p className="text-sm text-slate-600">Une nouvelle version du site a peut-être été déployée. Actualisez pour récupérer la dernière version.</p>
        <p className="text-xs text-slate-400 break-words">{String(this.state.erreur?.message || this.state.erreur).slice(0, 200)}</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white">
          <RefreshCw className="h-4 w-4" />Actualiser
        </button>
      </div>
    );
  }
}
