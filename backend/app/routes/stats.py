"""Tableau de bord : statistiques hôtelières (occupation, ADR, RevPAR, revenus, répartitions, activité du jour)."""
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..anonymisation import nom_personnel
from ..db import get_db
from ..models import Chambre, Client, Facture, Message, Paiement, Reservation, ServiceChambre, Utilisateur
from ..security import DIRECTION, ROLES, exiger
from ..serial import s_facture
from .paiements import MODES_LIBELLES
from .services import TYPES as TYPES_SERVICE

router = APIRouter(prefix="/api", tags=["stats"])

ROLES_FINANCE = DIRECTION + ["comptable", "caissier"]
SEJOUR_OCCUPE = ("confirmee", "arrivee", "depart")  # séjours comptés dans l'occupation (réalisée ou prévue)


def _jours(du: date, au: date):
    d = du
    while d <= au:
        yield d
        d += timedelta(days=1)


@router.get("/stats")
def stats(du: date | None = None, au: date | None = None, u: Utilisateur = Depends(exiger("tableau_bord")),
          db: Session = Depends(get_db)):
    """Statistiques sur la période [du, au] (30 derniers jours par défaut, 366 jours au plus)."""
    aujourdhui = date.today()
    au = au or aujourdhui
    du = du or au - timedelta(days=29)
    if du > au or (au - du).days > 366:
        raise HTTPException(400, "Période invalide (366 jours au plus).")
    finance = u.role in ROLES_FINANCE
    nb_jours = (au - du).days + 1
    chambres = db.query(Chambre).filter(Chambre.actif.is_(True)).all()
    nb_chambres = len(chambres)

    # --- occupation et revenu d'hébergement jour par jour (le prix du séjour est réparti sur ses nuits)
    resas = db.query(Reservation).filter(Reservation.statut.in_(SEJOUR_OCCUPE), Reservation.date_arrivee <= au,
                                         Reservation.date_depart > du).all()
    occ, rev = Counter(), defaultdict(float)
    rev_chambre, nuits_chambre = defaultdict(float), Counter()
    par_type_sejour = defaultdict(float)
    for r in resas:
        nuits = (r.date_depart - r.date_arrivee).days
        part = r.montant_total / nuits if nuits else 0
        for d in _jours(max(du, r.date_arrivee), min(au, r.date_depart - timedelta(days=1))):
            occ[d] += 1
            rev[d] += part
            rev_chambre[r.chambre_id] += part
            nuits_chambre[r.chambre_id] += 1
            par_type_sejour[r.type_sejour] += part
    nuits_vendues = sum(occ.values())
    nuits_dispo = nb_chambres * nb_jours
    revenu_heb = round(sum(rev.values()))

    # --- encaissements
    deb, fin = datetime.combine(du, datetime.min.time()), datetime.combine(au + timedelta(days=1), datetime.min.time())
    paiements = db.query(Paiement).filter(Paiement.statut == "reussi", Paiement.cree_le >= deb, Paiement.cree_le < fin).all() if finance else []
    enc_jour, par_mode, par_source = defaultdict(int), defaultdict(int), defaultdict(int)
    for p in paiements:
        enc_jour[p.cree_le.date()] += p.montant
        par_mode[p.mode] += p.montant
        par_source[p.source] += p.montant

    # --- série par jour (regroupée par mois au-delà de 62 jours)
    serie = []
    if nb_jours <= 62:
        for d in _jours(du, au):
            serie.append({"date": d.isoformat(), "occupees": occ[d], "taux": round(100 * occ[d] / nb_chambres, 1) if nb_chambres else 0,
                          "revenu": round(rev[d]), "encaisse": enc_jour[d]})
    else:
        mois = defaultdict(lambda: {"occ": 0, "jours": 0, "rev": 0.0, "enc": 0})
        for d in _jours(du, au):
            m = mois[d.strftime("%Y-%m")]
            m["occ"] += occ[d]; m["jours"] += 1; m["rev"] += rev[d]; m["enc"] += enc_jour[d]
        for k in sorted(mois):
            m = mois[k]
            serie.append({"date": k, "occupees": round(m["occ"] / m["jours"], 1),
                          "taux": round(100 * m["occ"] / (nb_chambres * m["jours"]), 1) if nb_chambres else 0,
                          "revenu": round(m["rev"]), "encaisse": m["enc"]})

    # --- réservations créées / arrivant sur la période
    arrivees_periode = db.query(Reservation).filter(Reservation.date_arrivee >= du, Reservation.date_arrivee <= au).all()
    hors_annul = [r for r in arrivees_periode if r.statut not in ("annulee", "no_show")]
    annulees = len(arrivees_periode) - len(hors_annul)
    duree_moy = round(sum((r.date_depart - r.date_arrivee).days for r in hors_annul) / len(hors_annul), 1) if hors_annul else 0
    delai_moy = round(sum(max(0, (r.date_arrivee - r.cree_le.date()).days) for r in hors_annul) / len(hors_annul), 1) if hors_annul else 0

    def repartition(compteur: Counter, libelles: dict | None = None):
        return [{"nom": (libelles or {}).get(k, k or "Non renseigné"), "valeur": v} for k, v in compteur.most_common()]

    nationalites = Counter()
    for r in hors_annul:
        nationalites[r.client.nationalite or "Non renseignée"] += 1

    # --- activité du jour
    ids_en_sejour = db.query(func.count(Reservation.id)).filter(Reservation.statut == "arrivee").scalar()
    arrivees_jour = db.query(Reservation).filter(Reservation.date_arrivee == aujourdhui, Reservation.statut.in_(("confirmee", "en_attente", "arrivee"))).all()
    departs_jour = db.query(Reservation).filter(Reservation.date_depart == aujourdhui, Reservation.statut.in_(("arrivee", "depart"))).all()
    par_statut_chambre = Counter(c.statut for c in chambres)
    services_att = db.query(func.count(ServiceChambre.id)).filter(ServiceChambre.statut.in_(("a_faire", "en_cours"))).scalar()
    jour_deb = datetime.combine(aujourdhui, datetime.min.time())
    res = {
        "periode": {"du": du.isoformat(), "au": au.isoformat(), "jours": nb_jours},
        "finance_visible": finance,
        "aujourdhui": {
            "chambres": nb_chambres, "occupees": par_statut_chambre.get("occupee", 0),
            "taux_occupation": round(100 * par_statut_chambre.get("occupee", 0) / nb_chambres, 1) if nb_chambres else 0,
            "en_sejour": ids_en_sejour, "arrivees_attendues": len(arrivees_jour),
            "arrivees_effectuees": sum(1 for r in arrivees_jour if r.statut == "arrivee"),
            "departs_attendus": len(departs_jour), "departs_effectues": sum(1 for r in departs_jour if r.statut == "depart"),
            "en_attente_confirmation": db.query(func.count(Reservation.id)).filter(Reservation.statut == "en_attente").scalar(),
            "chambres_a_nettoyer": par_statut_chambre.get("nettoyage", 0), "chambres_maintenance": par_statut_chambre.get("maintenance", 0),
            "services_a_faire": services_att,
            "messages_non_lus": db.query(func.count(Message.id)).filter(Message.direction == "entrant", Message.lu_at.is_(None)).scalar(),
        },
        "kpi": {
            "taux_occupation": round(100 * nuits_vendues / nuits_dispo, 1) if nuits_dispo else 0,
            "nuits_vendues": nuits_vendues, "nuits_disponibles": nuits_dispo,
            "duree_moyenne_sejour": duree_moy, "delai_moyen_reservation": delai_moy,
            "taux_annulation": round(100 * annulees / len(arrivees_periode), 1) if arrivees_periode else 0,
            "nb_reservations": len(arrivees_periode), "nb_clients": len({r.client_id for r in hors_annul}),
        },
        "serie": serie,
        "chambres_par_statut": repartition(par_statut_chambre, {"libre": "Libres", "occupee": "Occupées", "nettoyage": "À nettoyer", "maintenance": "Maintenance", "hors_service": "Hors service"}),
        "reservations_par_statut": repartition(Counter(r.statut for r in arrivees_periode),
                                               {"en_attente": "En attente", "confirmee": "Confirmées", "arrivee": "En séjour", "depart": "Terminées", "annulee": "Annulées", "no_show": "Absences"}),
        "reservations_par_source": repartition(Counter(r.source for r in hors_annul), {"site": "Site web", "reception": "Réception", "telephone": "Téléphone", "agence": "Agence"}),
        "reservations_par_type_sejour": repartition(Counter(r.type_sejour for r in hors_annul), {"nuit": "À la nuit", "semaine": "À la semaine", "mois": "Au mois"}),
        "chambres_par_type": repartition(Counter(
            ("Appartement" if c.type == "appartement" else "Chambre") + (" meublé(e)" if c.meuble else " non meublé(e)") for c in chambres)),
        "nationalites": repartition(nationalites)[:8],
        "motifs": repartition(Counter(r.client.motif_sejour for r in hors_annul))[:6],
    }
    if finance:
        factures_ouvertes = db.query(Facture).filter(Facture.statut.in_(("emise", "partielle"))).all()
        impayes = [s_facture(db, f, u) for f in factures_ouvertes]
        svc = db.query(ServiceChambre.type, func.count(ServiceChambre.id), func.coalesce(func.sum(ServiceChambre.montant), 0)).filter(
            ServiceChambre.statut == "termine", ServiceChambre.date_prevue >= du, ServiceChambre.date_prevue <= au).group_by(ServiceChambre.type).all()
        revenu_services = sum(int(m) for _, _, m in svc)
        caisse_jour = db.query(func.coalesce(func.sum(Paiement.montant), 0)).filter(Paiement.statut == "reussi", Paiement.cree_le >= jour_deb).scalar()
        res["finance"] = {
            "revenu_hebergement": revenu_heb, "revenu_services": revenu_services,
            "revenu_total": revenu_heb + revenu_services, "encaissements": sum(p.montant for p in paiements),
            "adr": round(revenu_heb / nuits_vendues) if nuits_vendues else 0,
            "revpar": round(revenu_heb / nuits_dispo) if nuits_dispo else 0,
            "impayes_total": sum(f["solde"] for f in impayes), "impayes_nombre": len([f for f in impayes if f["solde"] > 0]),
            "caisse_du_jour": int(caisse_jour or 0),
            "par_mode": [{"nom": MODES_LIBELLES.get(k, k), "valeur": v} for k, v in sorted(par_mode.items(), key=lambda x: -x[1])],
            "par_source": [{"nom": {"caisse": "Caisse (hôtel)", "en_ligne": "Paiement en ligne"}.get(k, k), "valeur": v} for k, v in par_source.items()],
            "par_type_sejour": [{"nom": {"nuit": "À la nuit", "semaine": "À la semaine", "mois": "Au mois"}.get(k, k), "valeur": round(v)} for k, v in par_type_sejour.items()],
            "services": [{"nom": TYPES_SERVICE.get(t, t), "nombre": n, "montant": int(m)} for t, n, m in svc],
            "top_chambres": [
                {"nom": f"{c.numero} · {c.nom}", "valeur": round(rev_chambre[c.id]), "nuits": nuits_chambre[c.id]}
                for c in sorted((c for c in chambres if rev_chambre[c.id]), key=lambda c: -rev_chambre[c.id])[:6]],
        }
    # Prestations par agent (nom ou alias selon le rôle) sur la période
    agents = defaultdict(lambda: {"termine": 0, "a_faire": 0})
    for aid, statut, n in db.query(ServiceChambre.assigne_id, ServiceChambre.statut, func.count(ServiceChambre.id)).filter(
            ServiceChambre.assigne_id.isnot(None), ServiceChambre.date_prevue >= du, ServiceChambre.date_prevue <= au
    ).group_by(ServiceChambre.assigne_id, ServiceChambre.statut):
        agents[aid]["termine" if statut == "termine" else "a_faire"] += n
    if u.role not in ("agent_etage", "maintenance"):
        res["services_par_agent"] = [{"agent": nom_personnel(db.get(Utilisateur, aid), u), "termine": v["termine"], "a_faire": v["a_faire"]}
                                     for aid, v in sorted(agents.items(), key=lambda x: -x[1]["termine"])[:8]]
    return res
