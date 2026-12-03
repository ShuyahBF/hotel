"""Lot 15 : le lien stable /api/caisse.apk redirige vers la version publiée (ShuyahStore simulé, aucun accès réseau)."""
import httpx
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app, follow_redirects=False)


def _faux(reponse):
    class R:
        status_code = 200
        def raise_for_status(self): pass
        def json(self): return reponse
    return lambda *a, **k: R()


def test_redirige_vers_la_version_courante(monkeypatch):
    monkeypatch.setattr(httpx, "get", _faux({"app": {"version_courante": {"id": "abc-123"}}}))
    r = client.get("/api/caisse.apk")
    assert r.status_code == 302
    assert r.headers["location"].endswith("/api/versions/abc-123/apk")


def test_sans_version_publiee(monkeypatch):
    monkeypatch.setattr(httpx, "get", _faux({"app": {"version_courante": None}}))
    assert client.get("/api/caisse.apk").status_code == 404
