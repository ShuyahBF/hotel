// Affichage de la version (règles 1 et 2). Court : « Version 1.1 · déployée le 02/12/2026 09:00 ».
// Complet (pages d'administration) : « Version 1.1 · Lot 1 · abc1234 · déployée le 02/12/2026 09:00 ».
import React, { useEffect, useState } from "react";
import { get } from "../lib/api";

export default function Version({ complet = false, className = "" }) {
  const [v, setV] = useState(null);
  useEffect(() => { get("/version").then(setV).catch(() => {}); }, []);
  if (!v) return null;
  return (
    <span className={`text-[11px] ${className}`} data-testid="version">
      Version {v.version}{complet ? ` · Lot ${v.lot} · ${v.commit}` : ""} · déployée le {v.deploye_le}
    </span>
  );
}
