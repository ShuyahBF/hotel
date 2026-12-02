// Sélecteur d'emojis : bouton + petite fenêtre par catégories ; l'emoji choisi est renvoyé à l'appelant (inséré au curseur).
import React, { useState } from "react";
import { Smile } from "lucide-react";

const CATEGORIES = {
  "Visages": ["😀", "😁", "😂", "🙂", "😉", "😊", "😍", "😎", "🤝", "🙏", "😢", "😮", "🤔", "😴", "🥳"],
  "Gestes": ["👍", "👋", "👏", "🙌", "✅", "❌", "⚠️", "❤️", "🔥", "⭐", "🎉", "💬", "📞", "📅", "🔔"],
  "Hôtel": ["🏨", "🛏️", "🔑", "🚪", "🧳", "🧹", "🧺", "🍽️", "☕", "🍹", "🏊", "🚗", "✈️", "📶", "❄️"],
};

export default function SelecteurEmojis({ onChoisir, disabled }) {
  const [ouvert, setOuvert] = useState(false);
  const [cat, setCat] = useState("Visages");
  return (
    <div className="relative">
      <button type="button" disabled={disabled} onClick={() => setOuvert((v) => !v)} title="Insérer un emoji" aria-label="Insérer un emoji"
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-40">
        <Smile className="h-4 w-4" />
      </button>
      {ouvert && (
        <div className="absolute bottom-12 left-0 z-20 w-64 rounded-xl border bg-white p-2 shadow-xl" onMouseLeave={() => setOuvert(false)}>
          <div className="mb-1 flex gap-1">
            {Object.keys(CATEGORIES).map((c) => (
              <button key={c} type="button" onClick={() => setCat(c)} className={`rounded-md px-2 py-1 text-[11px] font-semibold ${cat === c ? "bg-brand text-white" : "bg-slate-100 text-slate-600"}`}>{c}</button>
            ))}
          </div>
          <div className="grid grid-cols-5 gap-1">
            {CATEGORIES[cat].map((e) => (
              <button key={e} type="button" onClick={() => { onChoisir(e); setOuvert(false); }} className="rounded-md p-1.5 text-xl hover:bg-slate-100" aria-label={`Emoji ${e}`}>{e}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
