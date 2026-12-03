"""Parental control PIN checks, with a small brake on guessing: after 5
wrong PINs the account waits 5 minutes (per server instance)."""

import time

from fastapi import HTTPException

from app.auth import verify_password
from app.models import User

MAX_FAILURES = 5
LOCK_SECONDS = 300
_failures: dict[int, list[float]] = {}


def _recent(user_id: int) -> list[float]:
    now = time.monotonic()
    recent = [t for t in _failures.get(user_id, []) if now - t < LOCK_SECONDS]
    _failures[user_id] = recent
    return recent


def _check(user: User, tries: list[tuple[str | None, str | None]], wrong: str) -> None:
    """Passes when any (secret, hash) pair matches; one failure otherwise."""
    if len(_recent(user.id)) >= MAX_FAILURES:
        raise HTTPException(status_code=429, detail="Demasiados intentos. Espera unos minutos.")
    if not any(secret and hashed and verify_password(secret, hashed) for secret, hashed in tries):
        _failures.setdefault(user.id, []).append(time.monotonic())
        raise HTTPException(status_code=403, detail=wrong)
    _failures.pop(user.id, None)


def check_pin(user: User, pin: str | None) -> None:
    """403 unless `pin` is the account's parental PIN."""
    if not user.parental_pin_hash:
        raise HTTPException(status_code=400, detail="Primero crea un PIN de control parental")
    _check(user, [(pin, user.parental_pin_hash)], "PIN incorrecto")


def check_password(user: User, password: str | None) -> None:
    """403 unless `password` is the account password (same brake as the PIN)."""
    _check(user, [(password, user.hashed_password)], "La contraseña no es correcta")


def check_pin_or_password(user: User, pin: str | None, password: str | None) -> None:
    """Changing the PIN: the current one, or the account password if it was forgotten."""
    _check(user, [(pin, user.parental_pin_hash), (password, user.hashed_password)], "El PIN actual o la contraseña no son correctos")
