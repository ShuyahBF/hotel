// Petite fenêtre de confirmation (action sensible : remboursement, départ forcé, annulation).
import React from "react";
import { AlertTriangle } from "lucide-react";
import Modal from "../Modal";
import { BoutonPrincipal } from "../Boutons";

export default function Confirmer({ titre, texte, libelleOk = "Confirmer", couleur = "rouge", onOk, onFermer }) {
  return (
    <Modal titre={titre} icone={AlertTriangle} couleur="orange" onFermer={onFermer}
      pied={<><BoutonPrincipal couleur="clair" onClick={onFermer}>Annuler</BoutonPrincipal><BoutonPrincipal couleur={couleur} onClick={onOk}>{libelleOk}</BoutonPrincipal></>}>
      <p className="text-sm text-slate-700">{texte}</p>
    </Modal>
  );
}
