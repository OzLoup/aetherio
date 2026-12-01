import json
import time
from types import SimpleNamespace

import httpx

from app import debrid_auth
from app.crypto import url_hash
from app.main import app
from app.models import Profile, ProfileAddon, User

TORRENTIO = {"id": "com.stremio.torrentio.addon"}


def _rd(token_status=200, calls=None):
    """Fake Real-Debrid OAuth answers."""

    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request.url.path)
        if request.url.path.endswith("/token"):
            return httpx.Response(token_status, json={"access_token": "ACCESS2", "refresh_token": "REFRESH", "expires_in": 86400, "token_type": "Bearer"})
        return httpx.Response(404)

    return httpx.MockTransport(handler)


def _user(expires_in: float) -> User:
    url = "https://torrentio.strem.fun/realdebrid=ACCESS1/manifest.json"
    addon = ProfileAddon(transport_url=url, url_hash=url_hash(url), manifest=TORRENTIO)
    user = User(id=7, profiles=[Profile(addons=[addon])])
    user.realdebrid_key = "ACCESS1"
    user.realdebrid_oauth = json.dumps({"client_id": "CID", "client_secret": "SECRET", "refresh_token": "REFRESH", "expires_at": time.time() + expires_in})
    return user


DB = SimpleNamespace(commit=lambda: None)


def test_token_with_time_left_is_not_renewed():
    calls: list[str] = []
    user = _user(20 * 3600)
    assert debrid_auth.ensure_fresh(DB, user, _rd(calls=calls)) is False
    assert calls == [] and user.realdebrid_key == "ACCESS1"


def test_token_close_to_expiring_is_renewed_and_addons_follow():
    user = _user(3 * 3600)
    assert debrid_auth.ensure_fresh(DB, user, _rd()) is True
    assert user.realdebrid_key == "ACCESS2"
    assert json.loads(user.realdebrid_oauth)["expires_at"] > time.time() + 86000
    assert user.profiles[0].addons[0].transport_url.endswith("realdebrid=ACCESS2/manifest.json")


def test_failed_renewal_keeps_the_current_token():
    user = _user(3 * 3600)
    assert debrid_auth.ensure_fresh(DB, user, _rd(token_status=401)) is False
    assert user.realdebrid_key == "ACCESS1"


def test_pasted_key_is_never_renewed_and_forget_clears_both():
    user = User(id=8)
    user.realdebrid_key = "PASTED"
    assert debrid_auth.ensure_fresh(DB, user, _rd()) is False
    connected = _user(3 * 3600)
    debrid_auth.forget(connected)
    assert connected.realdebrid_key is None and connected.realdebrid_oauth is None


def test_login_with_a_code_is_gone():
    paths = {getattr(r, "path", "") for r in app.routes}
    assert "/debrid/connect" not in paths and "/debrid/connect/poll" not in paths
