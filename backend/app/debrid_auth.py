"""Accounts that connected Real-Debrid with a code.

That login was removed (2026-12-01): only an API key can be entered now.
Accounts that already used it keep working: their token lasts 24 h and is
renewed here until they paste a key or disconnect.

`users.realdebrid_key` always holds the token or key in use, so everything
else (downloads, Torrentio/Comet URLs) works the same for both.
`users.realdebrid_oauth` (encrypted JSON) keeps what renews the token.
Renewal happens when less than RENEW_BEFORE is left; the old token still
works for the rest of its day, so links already handed out don't break.
"""

import json
import logging
import time

import httpx
from sqlalchemy.orm import Session

from app.models import User

log = logging.getLogger(__name__)

OAUTH = "https://api.real-debrid.com/oauth/v2"
DEVICE_GRANT = "http://oauth.net/grant_type/device/1.0"
RENEW_BEFORE = 12 * 3600


class ConnectError(Exception):
    pass


def _client(transport: httpx.BaseTransport | None = None) -> httpx.Client:
    return httpx.Client(base_url=OAUTH, timeout=15, transport=transport)


def _token(c: httpx.Client, client_id: str, client_secret: str, code: str) -> dict:
    res = c.post(
        "/token",
        data={"client_id": client_id, "client_secret": client_secret, "code": code, "grant_type": DEVICE_GRANT},
    )
    if res.status_code != 200:
        raise ConnectError(f"Real-Debrid respondió {res.status_code}")
    return res.json()


def connected_with_code(user: User) -> bool:
    return bool(user.realdebrid_oauth)


def ensure_fresh(db: Session, user: User, transport: httpx.BaseTransport | None = None, force: bool = False) -> bool:
    """Renew the token if it's close to expiring (or `force`), and update the
    Torrentio/Comet URLs. True if it changed. A failed renewal is logged and
    the current token kept: it may still have hours left."""
    if not user.realdebrid_oauth:
        return False
    auth = json.loads(user.realdebrid_oauth)
    if not force and auth.get("expires_at", 0) - time.time() > RENEW_BEFORE:
        return False
    try:
        with _client(transport) as c:
            token = _token(c, auth["client_id"], auth["client_secret"], auth["refresh_token"])
    except (httpx.HTTPError, ConnectError) as exc:
        log.warning("Real-Debrid token renewal failed for user %s: %s", user.id, exc)
        return False
    from app import addons_service  # avoid an import cycle

    auth["expires_at"] = time.time() + int(token.get("expires_in") or 86400)
    auth["refresh_token"] = token.get("refresh_token") or auth["refresh_token"]
    user.realdebrid_oauth = json.dumps(auth)
    user.realdebrid_key = token["access_token"]
    db.commit()
    addons_service.apply_debrid_key(db, user, user.realdebrid_key)
    return True


def forget(user: User) -> None:
    user.realdebrid_oauth = None
    user.realdebrid_key = None
