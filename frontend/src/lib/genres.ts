/**
 * Genres by meaning. Each addon names them its own way ("Horror" in
 * Cinemeta, "Terror" in TMDB in Spanish) and TMDB joins some for series
 * ("Action & Adventure"), so they're compared by these keys.
 */
const NAMES: Record<string, string[]> = {
  action: ["action", "accion", "acao"],
  adventure: ["adventure", "aventura"],
  animation: ["animation", "animacion", "animacao"],
  biography: ["biography", "biografia"],
  comedy: ["comedy", "comedia"],
  crime: ["crime", "crimen"],
  documentary: ["documentary", "documental", "documentario"],
  drama: ["drama"],
  family: ["family", "familia"],
  kids: ["kids", "infantil"],
  fantasy: ["fantasy", "fantasia"],
  history: ["history", "historia"],
  horror: ["horror", "terror"],
  music: ["music", "musica", "musical"],
  mystery: ["mystery", "misterio"],
  news: ["news", "noticias"],
  reality: ["reality", "reality-tv"],
  romance: ["romance"],
  scifi: ["sci-fi", "science fiction", "ciencia ficcion", "ficcao cientifica"],
  soap: ["soap", "telenovela", "novela"],
  sport: ["sport", "sports", "deporte", "deportes", "esporte"],
  talk: ["talk", "talk-show"],
  thriller: ["thriller", "suspense", "suspenso"],
  tvmovie: ["tv movie", "pelicula de tv", "cinema tv"],
  war: ["war", "belica", "belico", "guerra"],
  western: ["western", "faroeste"],
};
const KEY = new Map(Object.entries(NAMES).flatMap(([key, names]) => names.map((n) => [n, key] as const)));

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Language-independent keys of these genres, without repeats. An unknown
 * genre is its own key. */
export function genreKeys(genres: string[]): string[] {
  const parts = genres.flatMap((g) => fold(g).split(/\s*&\s*/)).filter(Boolean);
  return [...new Set(parts.map((p) => KEY.get(p) ?? p))];
}
