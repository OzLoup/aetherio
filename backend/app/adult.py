"""Spotting adult (+18) addons and playlists by what they say about
themselves. Only explicit signals: the manifest's own `adult` flag, or words
like "xxx"/"porn"/"+18" in names, descriptions or catalog names. Mixed
sources (a general IPTV list with an adult group) aren't adult as a whole;
the app hides those groups per profile instead."""

import re

ADULT_WORDS = re.compile(
    r"(\bxxx\b|porn|\bnsfw\b|\b18\s*\+|\+\s*18\b|\badult(s|os|o|e|es)?\b|\bpara adultos\b|\berotic|\ber[oó]tic|\bhentai\b|\bsexy?\b|\bonlyfans\b)",
    re.IGNORECASE,
)


def is_adult_text(*texts: str | None) -> bool:
    return any(t and ADULT_WORDS.search(t) for t in texts)


def is_adult_manifest(raw: dict) -> bool:
    hints = raw.get("behaviorHints") or {}
    if isinstance(hints, dict) and hints.get("adult") is True:
        return True
    texts = [raw.get("name"), raw.get("description"), raw.get("id")]
    for catalog in raw.get("catalogs") or []:
        if isinstance(catalog, dict):
            texts += [catalog.get("name"), catalog.get("id")]
    return is_adult_text(*[t for t in texts if isinstance(t, str)])


# Titles (not addons): stricter, "adult" alone also names ordinary things
# ("Adult Swim", "young adult"). Same as ADULT_ITEM in lib/stremio/adult.ts.
ADULT_TITLE = re.compile(r"(\bxxx\b|porn|\bhentai\b|\ber[oó]tic|\bonlyfans\b)", re.IGNORECASE)
# Ids every kind of addon uses: never a sign of +18 by themselves.
SHARED_PREFIXES = {"tt", "tmdb:", "tvdb:", "kitsu:", "mal:", "anilist:", "imdb:"}


def _prefixes(manifest: dict) -> set[str]:
    found = set(manifest.get("idPrefixes") or [])
    for resource in manifest.get("resources") or []:
        if isinstance(resource, dict):
            found |= set(resource.get("idPrefixes") or [])
    return {p for p in found if isinstance(p, str) and p}


def adult_id_prefixes(addons: list[tuple[dict, bool]]) -> set[str]:
    """Ids only +18 addons serve, from (manifest, is_adult) pairs: a title
    with one of them was found through a +18 addon."""
    adult, other = set(), set()
    for manifest, is_adult in addons:
        (adult if is_adult else other).update(_prefixes(manifest or {}))
    return {p for p in adult - other - SHARED_PREFIXES if len(p) >= 2}


def is_adult_title(meta_id: str, name: str | None, prefixes: set[str]) -> bool:
    return any(meta_id.startswith(p) for p in prefixes) or bool(name and ADULT_TITLE.search(name))


def profile_adult_check(db, profile_id: int):
    """meta_id, name → is it +18? Uses every addon of the profile (+18 ones
    stay in the database while the profile has them hidden)."""
    from sqlalchemy import select

    from app.models import ProfileAddon

    rows = db.execute(select(ProfileAddon.manifest, ProfileAddon.adult).where(ProfileAddon.profile_id == profile_id)).all()
    prefixes = adult_id_prefixes([(m, a) for m, a in rows])
    return lambda meta_id, name: is_adult_title(meta_id, name, prefixes)
