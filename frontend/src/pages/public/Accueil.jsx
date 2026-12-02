// Page d'accueil publique : héros + recherche de séjour, catalogue des hébergements (photos, détails), réservation en ligne,
// commodités de l'hôtel, contact, chat visiteur.
import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Clock, Mail, MapPin, Phone, SearchX } from "lucide-react";
import { get } from "../../lib/api";
import { avecAvis, erreur } from "../../lib/avis";
import EnteteSite from "../../components/public/EnteteSite";
import PiedSite from "../../components/public/PiedSite";
import RechercheSejour from "../../components/public/RechercheSejour";
import CarteChambre from "../../components/public/CarteChambre";
import DetailChambreModal from "../../components/public/DetailChambreModal";
import ReservationModal from "../../components/public/ReservationModal";
import ChatVisiteur from "../../components/public/ChatVisiteur";
import { departPour } from "../../components/public/sejour";
import { IconeCommodite } from "../../components/Commodites";
import Chargement from "../../components/Chargement";
import Vide from "../../components/Vide";

const UNITES = { nuit: "nuit(s)", semaine: "semaine(s)", mois: "mois" };

export default function Accueil() {
  const [hotel, setHotel] = useState(null);
  const [chambres, setChambres] = useState(null);
  const [recherche, setRecherche] = useState({ arrivee: "", type_sejour: "nuit", nombre: "1", personnes: "1", type: "", meuble: "" });
  const [appliquee, setAppliquee] = useState(null); // recherche réellement envoyée (avec dates)
  const [enCours, setEnCours] = useState(false);
  const [detail, setDetail] = useState(null);
  const [aReserver, setAReserver] = useState(null);
  const { hash } = useLocation();

  // Charge la recherche (avec dates si l'arrivée est renseignée, sinon catalogue complet)
  const charger = useCallback(async (r) => {
    const depart = departPour(r.type_sejour, r.arrivee, Number(r.nombre));
    const params = { type: r.type, meuble: r.meuble, personnes: Number(r.personnes) > 1 ? r.personnes : "" };
    if (r.arrivee) Object.assign(params, { arrivee: r.arrivee, depart, type_sejour: r.type_sejour });
    const liste = await get("/public/chambres", params);
    setChambres(liste);
    setAppliquee(r.arrivee ? r : null);
  }, []);

  useEffect(() => {
    get("/public/hotel").then(setHotel).catch(erreur);
    charger(recherche).catch(erreur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Défilement vers l'ancre du menu (#hebergements, #contact…)
  useEffect(() => { if (hash && hotel) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash, hotel]);

  const lancer = async () => {
    setEnCours(true);
    try { await avecAvis("Patientez… recherche en cours", () => charger(recherche), "Recherche terminée."); } catch { /* déjà signalé */ } finally { setEnCours(false); }
  };

  const catalogue = hotel?.commodites || [];
  const sejourPourResa = appliquee || recherche;
  const groupes = catalogue.reduce((g, c) => ({ ...g, [c.categorie]: [...(g[c.categorie] || []), c] }), {});

  return (
    <div className="min-h-screen bg-slate-50">
      <EnteteSite nom={hotel?.hotel_nom} />
      {/* Héros bleu nuit avec la recherche de séjour */}
      <section className="bg-gradient-to-br from-nuit-dark via-nuit to-nuit-light px-4 pb-10 pt-10 text-white sm:pt-14">
        <div className="mx-auto max-w-7xl">
          <p className="text-sm font-semibold uppercase tracking-widest text-sky-300">{hotel?.hotel_adresse}</p>
          <h1 className="mt-2 max-w-3xl font-display text-3xl font-bold sm:text-5xl">{hotel?.hotel_slogan || "Réservez votre séjour"}</h1>
          <p className="mt-3 max-w-2xl text-slate-300">{hotel?.hotel_description}</p>
          <div className="mt-6"><RechercheSejour valeur={recherche} onChange={setRecherche} onRechercher={lancer} enCours={enCours} /></div>
        </div>
      </section>

      <section id="hebergements" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-10">
        <h2 className="font-display text-2xl font-bold text-nuit">{appliquee ? "Hébergements pour vos dates" : "Nos hébergements"}</h2>
        <p className="mb-5 text-sm text-slate-500">Chambres et appartements, meublés ou non, à la nuit, à la semaine ou au mois.</p>
        {chambres === null ? <Chargement /> : chambres.length === 0 ? (
          <Vide icone={SearchX} titre="Aucun hébergement trouvé" texte="Modifiez vos critères (dates, nombre de personnes, type)." />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {chambres.map((c) => (
              <CarteChambre key={c.id} chambre={c} catalogue={catalogue} avecDates={!!appliquee} unite={UNITES[appliquee?.type_sejour || "nuit"]}
                onDetails={() => setDetail(c)} onReserver={() => setAReserver(c)} />
            ))}
          </div>
        )}
      </section>

      <section id="commodites" className="scroll-mt-20 bg-white px-4 py-10">
        <div className="mx-auto max-w-7xl">
          <h2 className="font-display text-2xl font-bold text-nuit">Commodités</h2>
          <p className="mb-5 text-sm text-slate-500">La ventilation est standard dans toutes les chambres ; les autres commodités varient selon l'hébergement.</p>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Object.entries(groupes).map(([cat, liste]) => (
              <div key={cat} className="rounded-xl border-l-4 border-brand bg-slate-50 p-4">
                <h3 className="mb-2 font-display text-sm font-semibold text-nuit">{cat}</h3>
                <ul className="space-y-1.5">
                  {liste.map((c) => <li key={c.code} className="flex items-center gap-2 text-sm text-slate-700"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200"><IconeCommodite nom={c.icone} /></span>{c.libelle}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="contact" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-10">
        <h2 className="mb-4 font-display text-2xl font-bold text-nuit">Contact</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[[MapPin, "Adresse", hotel?.hotel_adresse], [Phone, "Téléphone", hotel?.hotel_telephone], [Mail, "E-mail", hotel?.hotel_email], [Clock, "Horaires", hotel ? `Arrivée dès ${hotel.heure_arrivee} · départ avant ${hotel.heure_depart}` : ""]].map(([I, t, v]) => (
            <div key={t} className="flex items-start gap-3 rounded-xl border border-l-4 border-l-brand bg-white p-3 shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><I className="h-5 w-5" /></span>
              <span><b className="block text-sm text-nuit">{t}</b><span className="text-sm text-slate-600">{v}</span></span>
            </div>
          ))}
        </div>
      </section>

      <PiedSite hotel={hotel} />
      <ChatVisiteur />
      {detail && !aReserver && <DetailChambreModal chambre={detail} catalogue={catalogue} avecDates={!!appliquee} unite={UNITES[appliquee?.type_sejour || "nuit"]}
        onReserver={() => { setAReserver(detail); setDetail(null); }} onFermer={() => setDetail(null)} />}
      {aReserver && hotel && <ReservationModal chambre={aReserver} sejour={sejourPourResa} hotel={hotel} onFermer={() => setAReserver(null)} />}
    </div>
  );
}
