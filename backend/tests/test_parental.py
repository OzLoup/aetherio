import pytest
from fastapi import HTTPException

from app import parental
from app.adult import is_adult_manifest, is_adult_text
from app.auth import hash_password
from app.models import User


def test_adult_manifests_are_spotted():
    assert is_adult_manifest({"name": "Cosas", "behaviorHints": {"adult": True}})
    assert is_adult_manifest({"name": "Canales XXX"})
    assert is_adult_manifest({"name": "Mix", "catalogs": [{"id": "c", "name": "Porn Hub"}]})
    assert is_adult_manifest({"name": "TV +18"})
    assert not is_adult_manifest({"name": "Torrentio", "description": "Provides torrent streams"})
    assert not is_adult_manifest({"name": "USA TV Next", "catalogs": [{"id": "all", "name": "Sexto sentido"}]})


def test_adult_text():
    assert is_adult_text("Canales para adultos")
    assert not is_adult_text("Canales en español", "https://iptv-org.github.io/iptv/languages/spa.m3u")


def test_pin_check_and_lockout(monkeypatch):
    monkeypatch.setattr(parental, "_failures", {})
    user = User(id=99, email="a@b.c", parental_pin_hash=hash_password("1234"))
    parental.check_pin(user, "1234")
    for _ in range(parental.MAX_FAILURES):
        with pytest.raises(HTTPException) as e:
            parental.check_pin(user, "0000")
        assert e.value.status_code == 403
    with pytest.raises(HTTPException) as e:
        parental.check_pin(user, "1234")  # right PIN, but locked for a while
    assert e.value.status_code == 429


def test_pin_needed_before_it_exists():
    with pytest.raises(HTTPException) as e:
        parental.check_pin(User(id=1, email="x@y.z"), "1234")
    assert e.value.status_code == 400


def test_password_or_pin_to_change_it():
    parental._failures.clear()
    user = User(id=98, email="p@q.r", parental_pin_hash=hash_password("1234"), hashed_password=hash_password("secreto1"))
    parental.check_pin_or_password(user, "1234", "1234")  # the PIN
    parental.check_pin_or_password(user, None, "secreto1")  # forgot the PIN: the password
    with pytest.raises(HTTPException) as err:
        parental.check_pin_or_password(user, "9999", "9999")
    assert err.value.status_code == 403
    assert len(parental._failures[98]) == 1  # one try = one failure
    with pytest.raises(HTTPException):
        parental.check_password(User(id=97, email="g@o.o"), "algo")  # Google-only: no password
    parental._failures.clear()


def test_adult_titles():
    from app.adult import adult_id_prefixes, is_adult_title

    prefixes = adult_id_prefixes(
        [
            ({"idPrefixes": ["tt"], "resources": ["stream"]}, False),
            ({"resources": [{"name": "meta", "idPrefixes": ["xh:", "tt"]}], "idPrefixes": ["ph:"]}, True),
            ({"idPrefixes": ["tmdb:"]}, True),
        ]
    )
    assert prefixes == {"xh:", "ph:"}  # tt is also served by a normal addon; tmdb: is everyone's
    assert is_adult_title("ph:123", "Algo", prefixes)
    assert is_adult_title("tt1", "Some XXX movie", prefixes)
    assert not is_adult_title("tt1", "Adult Swim Yule Log", prefixes)
    assert not is_adult_title("tmdb:5", "Monarca", prefixes)
