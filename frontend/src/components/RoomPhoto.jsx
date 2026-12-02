// Illustrations de chambres générées (SVG) : utilisées tant qu'aucune vraie photo n'a été envoyée pour la chambre.
// 4 vues par chambre : chambre, salle de bain, salon / coin détente, façade. Couleurs et mobilier varient selon la chambre.
import React from "react";

export const VUES = ["Chambre", "Salle de bain", "Salon", "Façade"];

// Palettes (mur, sol, tissu du lit, accent) choisies par la graine `style` de la chambre
const PALETTES = [
  { mur: "#f3e9dc", mur2: "#e7d6c0", sol: "#b98b5e", tissu: "#2f5d8a", accent: "#e8a33d", ciel: "#8fd0ff" },
  { mur: "#e8f1f2", mur2: "#cfe3e6", sol: "#a67c52", tissu: "#0f766e", accent: "#f59e0b", ciel: "#9ad7ff" },
  { mur: "#f6eef0", mur2: "#ead4da", sol: "#8d6a4a", tissu: "#9d174d", accent: "#fbbf24", ciel: "#a5d8ff" },
  { mur: "#eef0f6", mur2: "#d5d9ea", sol: "#9a7550", tissu: "#1e3a8a", accent: "#f97316", ciel: "#8cc8ff" },
  { mur: "#f2f4e8", mur2: "#dde3c4", sol: "#a98558", tissu: "#3f6212", accent: "#eab308", ciel: "#a8dcff" },
  { mur: "#f5ece6", mur2: "#e6cfc0", sol: "#86593a", tissu: "#7c2d12", accent: "#38bdf8", ciel: "#9fd4ff" },
];

const a = (c, code) => (c.commodites || []).includes(code);

function Fenetre({ x, y, w, h, p }) {
  return (
    <g>
      <rect x={x - 4} y={y - 4} width={w + 8} height={h + 8} rx="3" fill="#fff" stroke="#cbd5e1" />
      <rect x={x} y={y} width={w} height={h} fill={p.ciel} />
      <circle cx={x + w * 0.72} cy={y + h * 0.3} r={h * 0.14} fill="#fde68a" />
      <path d={`M${x} ${y + h} q${w * 0.25} -${h * 0.38} ${w * 0.5} -${h * 0.1} t${w * 0.5} -${h * 0.2} v${h * 0.3} z`} fill="#86c28f" opacity=".85" />
      <line x1={x + w / 2} y1={y} x2={x + w / 2} y2={y + h} stroke="#fff" strokeWidth="3" />
      <rect x={x - 10} y={y - 6} width="14" height={h + 16} fill={p.tissu} opacity=".85" rx="3" />
      <rect x={x + w - 4} y={y - 6} width="14" height={h + 16} fill={p.tissu} opacity=".85" rx="3" />
    </g>
  );
}

function SceneChambre({ c, p }) {
  const clim = a(c, "climatisation"), tv = a(c, "tv_nationale") || a(c, "tv_satellite"), minibar = a(c, "minibar");
  const large = (c.nb_lits || 1) > 1;
  return (
    <g>
      <rect width="400" height="190" fill={p.mur} />
      <rect y="150" width="400" height="110" fill={p.sol} />
      <rect y="150" width="400" height="6" fill="#00000018" />
      <Fenetre x={36} y={42} w={92} h={80} p={p} />
      {clim && <g><rect x="150" y="26" width="86" height="22" rx="5" fill="#f8fafc" stroke="#cbd5e1" /><rect x="156" y="38" width="74" height="4" rx="2" fill="#94a3b8" /></g>}
      {!clim && <g><line x1="200" y1="0" x2="200" y2="18" stroke="#64748b" strokeWidth="3" /><ellipse cx="200" cy="20" rx="8" ry="4" fill="#475569" /><path d="M200 20 L150 30 M200 20 L250 30 M200 20 L200 44" stroke="#94a3b8" strokeWidth="7" strokeLinecap="round" /></g>}
      {tv && <g><rect x="296" y="52" width="76" height="46" rx="3" fill="#0f172a" /><rect x="300" y="56" width="68" height="38" fill="#1e293b" /><path d="M300 90 L320 70 L336 82 L350 64 L368 88 v6 h-68z" fill={p.accent} opacity=".55" /><rect x="326" y="98" width="16" height="6" fill="#334155" /></g>}
      <rect x="156" y="62" width="80" height="54" fill="#fff" stroke={p.accent} strokeWidth="4" rx="2" />
      <path d="M162 108 l22 -28 l16 18 l12 -12 l16 22z" fill={p.mur2} /><circle cx="218" cy="76" r="6" fill={p.accent} />
      {/* lit */}
      <rect x="110" y="108" width={large ? 190 : 160} height="44" rx="4" fill="#5b3b24" />
      <rect x="104" y="130" width={large ? 202 : 172} height="42" rx="8" fill="#fff" />
      <rect x="104" y="146" width={large ? 202 : 172} height="26" rx="6" fill={p.tissu} />
      <rect x="104" y="140" width={large ? 202 : 172} height="9" fill={p.accent} opacity=".9" />
      <rect x="116" y="122" width="52" height="20" rx="8" fill="#f1f5f9" stroke="#e2e8f0" />
      <rect x={large ? 236 : 212} y="122" width="52" height="20" rx="8" fill="#f1f5f9" stroke="#e2e8f0" />
      {/* tables de chevet */}
      <rect x="58" y="136" width="34" height="34" fill="#7c5230" rx="3" /><rect x="68" y="108" width="14" height="28" fill="#fde68a" rx="3" /><path d="M64 110 h22 l-4 -14 h-14z" fill={p.accent} />
      {minibar && <g><rect x="318" y="140" width="40" height="32" fill="#e2e8f0" stroke="#94a3b8" rx="2" /><rect x="324" y="146" width="3" height="10" fill="#64748b" /><circle cx="344" cy="150" r="2" fill="#10b981" /></g>}
      <ellipse cx="200" cy="224" rx="96" ry="16" fill={p.accent} opacity=".25" />
    </g>
  );
}

function SceneSdb({ c, p }) {
  const baignoire = a(c, "baignoire");
  return (
    <g>
      <rect width="400" height="260" fill="#eaf4f6" />
      {Array.from({ length: 11 }).map((_, i) => <line key={`v${i}`} x1={i * 40} y1="0" x2={i * 40} y2="190" stroke="#cfe3e8" />)}
      {Array.from({ length: 6 }).map((_, i) => <line key={`h${i}`} x1="0" y1={i * 38} x2="400" y2={i * 38} stroke="#cfe3e8" />)}
      <rect y="190" width="400" height="70" fill="#9fb8bf" />
      <rect x="150" y="30" width="96" height="72" rx="36" fill="#fff" stroke="#94a3b8" strokeWidth="5" /><rect x="158" y="38" width="80" height="56" rx="28" fill="#cdeaf5" />
      <rect x="140" y="104" width="116" height="10" rx="4" fill="#cbd5e1" />
      <path d="M150 150 h96 v36 a10 10 0 0 1 -10 10 h-76 a10 10 0 0 1 -10 -10z" fill="#fff" stroke="#cbd5e1" /><rect x="192" y="124" width="12" height="26" fill="#94a3b8" /><rect x="184" y="118" width="28" height="8" rx="4" fill="#94a3b8" />
      {baignoire
        ? <g><rect x="258" y="140" width="130" height="56" rx="22" fill="#fff" stroke="#cbd5e1" strokeWidth="3" /><rect x="268" y="150" width="110" height="38" rx="16" fill="#bfe7f5" /><rect x="372" y="104" width="6" height="40" fill="#94a3b8" /></g>
        : <g><rect x="276" y="40" width="100" height="156" fill="#dff1f7" stroke="#94a3b8" strokeWidth="3" opacity=".9" /><circle cx="326" cy="60" r="14" fill="#94a3b8" /><path d="M318 74 l-6 26 M326 76 v28 M334 74 l6 26" stroke="#7dd3fc" strokeWidth="3" strokeLinecap="round" /></g>}
      <rect x="20" y="70" width="58" height="96" rx="4" fill={p.accent} opacity=".9" /><rect x="20" y="104" width="58" height="6" fill="#fff" opacity=".6" /><rect x="20" y="136" width="58" height="6" fill="#fff" opacity=".6" />
    </g>
  );
}

function SceneSalon({ c, p }) {
  const cuisine = a(c, "cuisine_equipee"), tv = a(c, "tv_satellite") || a(c, "tv_nationale");
  return (
    <g>
      <rect width="400" height="190" fill={p.mur2} />
      <rect y="152" width="400" height="108" fill={p.sol} />
      <Fenetre x={286} y={40} w={84} h={78} p={p} />
      {tv && <g><rect x="150" y="56" width="92" height="52" rx="3" fill="#0f172a" /><rect x="154" y="60" width="84" height="44" fill="#1e3a5f" /><circle cx="196" cy="82" r="11" fill={p.accent} opacity=".7" /></g>}
      <rect x="60" y="118" width="186" height="50" rx="12" fill={p.tissu} /><rect x="52" y="104" width="34" height="64" rx="12" fill={p.tissu} /><rect x="222" y="104" width="34" height="64" rx="12" fill={p.tissu} />
      <rect x="92" y="110" width="50" height="24" rx="8" fill={p.accent} /><rect x="156" y="110" width="50" height="24" rx="8" fill="#f1f5f9" />
      <rect x="96" y="190" width="120" height="26" rx="6" fill="#6b4423" /><rect x="104" y="214" width="8" height="18" fill="#4a2f16" /><rect x="200" y="214" width="8" height="18" fill="#4a2f16" />
      <ellipse cx="156" cy="204" rx="26" ry="6" fill="#fff" opacity=".6" />
      <rect x="352" y="118" width="12" height="50" fill="#7c5230" /><ellipse cx="358" cy="104" rx="24" ry="30" fill="#4d9a52" /><ellipse cx="350" cy="96" rx="14" ry="20" fill="#5fb064" />
      {cuisine && <g><rect x="12" y="116" width="40" height="52" fill="#cbd5e1" rx="2" /><rect x="14" y="100" width="36" height="12" fill="#94a3b8" /><circle cx="26" cy="108" r="3" fill="#334155" /></g>}
    </g>
  );
}

function SceneFacade({ c, p }) {
  const etages = Math.max(3, Math.min(6, (c.etage || 1) + 2));
  return (
    <g>
      <rect width="400" height="260" fill={p.ciel} /><circle cx="330" cy="54" r="26" fill="#fde68a" />
      <ellipse cx="90" cy="46" rx="44" ry="12" fill="#fff" opacity=".85" /><ellipse cx="120" cy="40" rx="30" ry="10" fill="#fff" opacity=".85" />
      <rect y="210" width="400" height="50" fill="#8aa47a" /><rect y="228" width="400" height="32" fill="#7a7f87" />
      <rect x="86" y={210 - etages * 30} width="228" height={etages * 30} fill="#f1e6d4" stroke="#cdbb9f" />
      <rect x="86" y={210 - etages * 30 - 10} width="228" height="12" fill={p.tissu} />
      {Array.from({ length: etages }).map((_, r) => Array.from({ length: 5 }).map((__, k) => (
        <g key={`${r}-${k}`}><rect x={102 + k * 42} y={210 - etages * 30 + 12 + r * 30} width="26" height="18" fill={(r + k + (c.style || 0)) % 3 === 0 ? "#fde68a" : "#7fb7d6"} stroke="#fff" strokeWidth="2" />
          {(r + k) % 2 === 0 && <rect x={98 + k * 42} y={210 - etages * 30 + 30 + r * 30} width="34" height="3" fill={p.accent} />}</g>)))}
      <rect x="180" y="176" width="40" height="34" fill={p.tissu} rx="3" /><rect x="196" y="186" width="8" height="24" fill="#fde68a" />
      <rect x="338" y="150" width="9" height="62" fill="#7c5230" /><path d="M342 150 q-34 -4 -42 22 q22 -14 42 -8 q20 -10 40 14 q-6 -28 -40 -28z" fill="#3f8f4b" />
      <rect x="40" y="170" width="8" height="40" fill="#7c5230" /><path d="M44 170 q-28 -6 -34 16 q18 -10 34 -6 q18 -8 32 12 q-4 -22 -32 -22z" fill="#4d9a52" />
    </g>
  );
}

export default function RoomPhoto({ chambre, vue = 0, className = "" }) {
  const p = PALETTES[(chambre?.style ?? 0) % PALETTES.length];
  const Scene = [SceneChambre, SceneSdb, SceneSalon, SceneFacade][vue % 4];
  return (
    <svg viewBox="0 0 400 260" className={`block h-full w-full ${className}`} role="img" aria-label={`Illustration : ${VUES[vue % 4]} — ${chambre?.nom || ""}`} preserveAspectRatio="xMidYMid slice">
      <Scene c={chambre || {}} p={p} />
    </svg>
  );
}
