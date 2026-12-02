// Page publique « Confidentialité » : quelles données sont collectées, pourquoi, qui y accède, comment exercer ses droits.
// Texte de départ à FAIRE VALIDER par un juriste avant l'ouverture au public (réglementation locale sur la protection des données).
import React, { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { get } from "../../lib/api";
import EnteteSite from "../../components/public/EnteteSite";
import PiedSite from "../../components/public/PiedSite";

const SECTIONS = [
  ["Données collectées", "Pour réserver : nom, prénom, e-mail, téléphone, nationalité. À l'arrivée, la fiche de renseignements : date et lieu de naissance, profession, adresse, pièce d'identité, immatriculation du véhicule. Pour le paiement : mode, montant et référence de l'opérateur."],
  ["Ce que nous ne gardons pas", "Les numéros Mobile Money et de carte saisis pour payer ne sont jamais enregistrés. Aucun cookie publicitaire ni outil de suivi : seuls un jeton de session (personnel) et un jeton de conversation (chat visiteur) sont gardés dans votre navigateur."],
  ["Pourquoi", "Gérer votre réservation et votre séjour, établir les factures, vous répondre, et remplir les obligations de déclaration des établissements d'hébergement."],
  ["Qui y accède", "Seuls le gérant et les administrateurs voient les identités complètes. Les autres membres du personnel (vendeurs, caissiers, comptables…) ne voient que des identifiants anonymes (« Client C0042 ») et des coordonnées masquées."],
  ["Hébergement et sécurité", "Les données sont hébergées dans une base MongoDB protégée ; les échanges sont chiffrés (HTTPS) et les mots de passe sont chiffrés irréversiblement."],
  ["Vos droits", "Vous pouvez demander l'accès à vos données, leur correction ou leur suppression en écrivant à l'hôtel (coordonnées ci-dessous). Nous répondons dans les meilleurs délais."],
];

export default function Confidentialite() {
  const [hotel, setHotel] = useState(null);
  useEffect(() => { get("/public/hotel").then(setHotel).catch(() => {}); window.scrollTo(0, 0); }, []);
  return (
    <div className="min-h-screen bg-slate-50">
      <EnteteSite nom={hotel?.hotel_nom} />
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="mb-1 flex items-center gap-2 font-display text-2xl font-bold text-nuit"><ShieldCheck className="h-6 w-6 text-brand" />Confidentialité de vos données</h1>
        <p className="mb-6 text-sm text-slate-500">Ce que {hotel?.hotel_nom || "l'hôtel"} fait de vos informations.</p>
        <div className="space-y-4">
          {SECTIONS.map(([t, c]) => (
            <section key={t} className="rounded-xl border-l-4 border-brand bg-white p-4 shadow-sm">
              <h2 className="font-display font-semibold text-nuit">{t}</h2>
              <p className="mt-1 text-sm text-slate-700">{c}</p>
            </section>
          ))}
          <section className="rounded-xl border-l-4 border-emerald-500 bg-white p-4 shadow-sm">
            <h2 className="font-display font-semibold text-nuit">Nous contacter</h2>
            <p className="mt-1 text-sm text-slate-700">{hotel?.hotel_adresse}<br />Téléphone : {hotel?.hotel_telephone}<br />E-mail : {hotel?.hotel_email}</p>
          </section>
        </div>
      </main>
      <PiedSite hotel={hotel} />
    </div>
  );
}
