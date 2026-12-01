"""The own catalogs as a Stremio addon: /stremio/tmdb/{country}/manifest.json

Installed like any other addon (one per profile, so each profile picks its
country). Public and read-only: only TMDB metadata, no user data.
"""

import re
from urllib.parse import parse_qsl

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app import tmdb

router = APIRouter(prefix="/stremio/tmdb", tags=["stremio"])

# Public routes: only well-formed values reach TMDB (an id is part of its URL).
IMDB_ID = re.compile(r"^tt\d{1,12}$")
QUERY_MAX = 100
EXTRA_MAX = 500


def _imdb(value: str) -> str:
    if not IMDB_ID.match(value):
        raise HTTPException(404, "Título no encontrado")
    return value

# Any app (Stremio too) may read it; cached by browsers/CDNs for an hour.
HEADERS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600"}


def _check(country: str) -> tuple[str, str]:
    if not tmdb.enabled():
        raise HTTPException(503, "Los catálogos propios no están activados (falta TMDB_API_KEY)")
    info = tmdb.country_info(country)
    if not info:
        raise HTTPException(404, "País no disponible")
    return info


@router.get("/countries.json")
def countries():
    """Countries the addon can be installed for (and whether it's on)."""
    return JSONResponse(
        {"enabled": tmdb.enabled(), "countries": [{"code": c, "name": n} for c, (n, _) in tmdb.COUNTRIES.items()]},
        headers=HEADERS,
    )


@router.get("/suggest.json")
async def suggest(q: str = "", lang: str = "es-419"):
    q = q[:QUERY_MAX]
    """Suggestions while typing in a search box. Empty when the catalogs are
    off or nothing matches (the box then just shows no list)."""
    if not tmdb.enabled():
        return JSONResponse({"metas": []}, headers={**HEADERS, "Cache-Control": "public, max-age=300"})
    try:
        metas = await tmdb.suggest(q, lang)
    except tmdb.TmdbError:
        metas = []
    return JSONResponse({"metas": metas}, headers={**HEADERS, "Cache-Control": "public, max-age=300"})


@router.get("/similar/{type_}/{imdb_id}.json")
async def similar(type_: str, imdb_id: str, lang: str = "es-419"):
    """"Títulos similares" on a detail page. Empty when the catalogs are off
    or TMDB doesn't know the title (the page then hides the row)."""
    if not tmdb.enabled():
        return JSONResponse({"metas": []}, headers=HEADERS)
    if not IMDB_ID.match(imdb_id):
        return JSONResponse({"metas": []}, headers=HEADERS)
    try:
        metas = await tmdb.similar(type_, imdb_id, lang)
    except tmdb.TmdbError:
        metas = []
    return JSONResponse({"metas": metas}, headers=HEADERS)


# Fixed list: the language is part of what's asked to (and cached from) TMDB.
TEXT_LANGUAGES = {"es-MX", "es-ES", "en-US"}


@router.get("/localized/{type_}/{imdb_id}.json")
async def localized(type_: str, imdb_id: str, lang: str = "es-MX", episodes: bool = False):
    """Description, genres and episode texts in the app's language, whichever
    addon the details came from. Empty when there's nothing to offer."""
    if not tmdb.enabled() or not IMDB_ID.match(imdb_id) or lang not in TEXT_LANGUAGES:
        return JSONResponse({"texts": None}, headers=HEADERS)
    try:
        texts = await tmdb.localized(type_, imdb_id, lang, episodes)
    except tmdb.TmdbError:
        # A passing failure must not stick in caches.
        return JSONResponse({"texts": None}, headers={**HEADERS, "Cache-Control": "no-store"})
    return JSONResponse({"texts": texts}, headers=HEADERS)


@router.get("/{country}/manifest.json")
async def manifest(country: str):
    name, language = _check(country)
    try:
        movie_genres = list(await tmdb.genres("movie", language))
        tv_genres = list(await tmdb.genres("tv", language))
    except tmdb.TmdbError as exc:
        raise HTTPException(502, str(exc)) from exc
    return JSONResponse(
        {
            "id": f"app.aetherio.tmdb.{country.lower()}",
            "version": "1.2.0",
            "name": f"Catálogos AetherIO ({name})",
            "description": (
                f"Qué hay en Netflix, Prime Video, Disney+, Max, Apple TV+ y Paramount+ en {name}, "
                "tendencias, estrenos, búsqueda y fichas en español. Datos de TMDB y JustWatch."
            ),
            "types": ["movie", "series"],
            "resources": ["catalog", {"name": "meta", "types": ["movie", "series"], "idPrefixes": ["tt"]}],
            "idPrefixes": ["tt"],
            # Interleaved by topic (Tendencias: movies, series; Estrenos: …),
            # so Home reads by topic instead of all movies, then all series.
            "catalogs": [c for pair in zip(tmdb.catalog_defs("movie", movie_genres), tmdb.catalog_defs("series", tv_genres)) for c in pair],
            "behaviorHints": {"configurable": False},
        },
        headers=HEADERS,
    )


async def _catalog(country: str, type_: str, catalog_id: str, extra: str = ""):
    _check(country)
    if len(extra) > EXTRA_MAX:
        raise HTTPException(400, "Parámetros demasiado largos")
    extras = dict(parse_qsl(extra, keep_blank_values=False))
    if "search" in extras:
        extras["search"] = extras["search"][:QUERY_MAX]
    try:
        metas = await tmdb.catalog(country, type_, catalog_id, extras)
    except tmdb.TmdbError as exc:
        raise HTTPException(502, str(exc)) from exc
    return JSONResponse({"metas": metas}, headers=HEADERS)


@router.get("/{country}/catalog/{type_}/{catalog_id}.json")
async def catalog(country: str, type_: str, catalog_id: str):
    return await _catalog(country, type_, catalog_id)


@router.get("/{country}/catalog/{type_}/{catalog_id}/{extra}.json")
async def catalog_extra(country: str, type_: str, catalog_id: str, extra: str, request: Request):
    # As sent, still encoded: in `extra` the "&" of "Action & Adventure" is
    # already decoded and would split the genre in two.
    raw = request.scope.get("raw_path")
    if raw:
        extra = raw.decode("ascii", "ignore").split("?")[0].rsplit("/", 1)[-1].removesuffix(".json")
    return await _catalog(country, type_, catalog_id, extra)


@router.get("/{country}/meta/{type_}/{meta_id}.json")
async def meta(country: str, type_: str, meta_id: str):
    _, language = _check(country)
    try:
        data = await tmdb.meta(type_, _imdb(meta_id), language)
    except tmdb.TmdbError as exc:
        raise HTTPException(502, str(exc)) from exc
    if data is None:
        # Not on TMDB: the app asks the next addon.
        raise HTTPException(404, "Título no encontrado")
    return JSONResponse({"meta": data}, headers=HEADERS)
