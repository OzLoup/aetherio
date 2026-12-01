/**
 * Texts of a title in the app's language. Addons answer in their own
 * (Cinemeta only has English), so description, genres and episode texts are
 * asked to our backend (TMDB) and put over whatever the addon sent. Names
 * and ids stay the addon's.
 */
import { API_BASE_URL } from "@/api/client";
import { getLanguage } from "@/i18n";
import { episodeNumber } from "@/lib/meta";
import { fetchResource, type MetaPreview, type Video } from "@/lib/stremio";

export interface LocalizedTexts {
  description?: string;
  genres?: string[];
  videos?: { season: number; episode: number; title?: string; overview?: string }[];
}

/** App language + profile's Spanish → TMDB language. */
export function textLanguage(profileLanguage?: string) {
  if (getLanguage() === "en") return "en-US";
  return profileLanguage === "es-ES" ? "es-ES" : "es-MX";
}

export async function getTexts(type: string, id: string, lang: string, episodes = false): Promise<LocalizedTexts | null> {
  if (!/^tt\d+$/.test(id) || (type !== "movie" && type !== "series")) return null;
  const url = `${API_BASE_URL}/stremio/tmdb/localized/${type}/${id}.json?lang=${lang}&episodes=${episodes}`;
  const data = await fetchResource<{ texts: LocalizedTexts | null }>(url).catch(() => null);
  return data?.texts ?? null;
}

// TMDB's stand-in when an episode has no title in that language.
const GENERIC = /^(episodio|episode)\s+\d+$/i;

export function withTexts<T extends MetaPreview & { videos?: Video[] }>(meta: T, texts: LocalizedTexts | null): T {
  if (!texts) return meta;
  const out = { ...meta };
  if (texts.description) out.description = texts.description;
  if (texts.genres?.length) out.genres = texts.genres;
  if (meta.videos && texts.videos?.length) {
    const byCode = new Map(texts.videos.map((v) => [`${v.season}:${v.episode}`, v]));
    out.videos = meta.videos.map((v) => {
      const found = byCode.get(`${v.season}:${episodeNumber(v)}`);
      if (!found) return v;
      const title = found.title && !GENERIC.test(found.title) ? found.title : undefined;
      return { ...v, ...(title && { title }), ...(found.overview && { overview: found.overview }) };
    });
  }
  return out;
}
