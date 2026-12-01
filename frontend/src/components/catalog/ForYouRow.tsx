import { BlossomCarousel } from "@blossom-carousel/react";
import { useEffect, useState } from "react";
import { getHistory, type ProgressEntry } from "@/api/progress";
import { useAddons } from "@/hooks/useAddons";
import { useLibrary } from "@/hooks/useLibrary";
import { useRatings } from "@/hooks/useRatings";
import { buildTaste, genresOf, hasEnoughSignals, rankForYou, topGenres, type Signal } from "@/lib/forYou";
import { genreKeys } from "@/lib/genres";
import { browsableCatalogs, genreOptions, getCatalog, getMeta, type MetaPreview } from "@/lib/stremio";
import { PosterCard } from "./PosterCard";
import { t } from "@/i18n";

// Catalogs asked per type (movies/series) and genre.
const CATALOGS = 3;
// How many recent watched/saved titles to look up for their genres.
const LOOKUPS = 12;

/** "Para ti": popular titles in the genres this profile likes (from its
 * ratings, what it watched and Mi lista), minus what it already knows.
 * Hidden until there's enough to go on. Everything runs on the device. */
export function ForYouRow() {
  const { active, loading } = useAddons();
  const { ratings } = useRatings();
  const { items: saved } = useLibrary();
  const [items, setItems] = useState<MetaPreview[] | null>(null);

  useEffect(() => {
    if (loading || ratings === null || saved === null) return;
    let cancelled = false;
    (async () => {
      const history = await getHistory().catch(() => [] as ProgressEntry[]);
      const rated = new Set(ratings.map((r) => r.meta_id));
      // Rated while the details carried no genres: look those up too.
      const bare = ratings.filter((r) => !r.genres.length).slice(0, LOOKUPS);

      // Genres of watched/saved titles that weren't rated (ratings carry theirs).
      const toLookUp = [
        ...history.filter((h) => h.watched).map((h) => ({ id: h.meta_id, type: h.type, kind: "watched" as const })),
        ...saved.map((s) => ({ id: s.meta_id, type: s.type, kind: "saved" as const })),
      ]
        .filter((x, i, all) => !rated.has(x.id) && all.findIndex((y) => y.id === x.id) === i)
        .slice(0, LOOKUPS);
      const looked = await Promise.all(
        toLookUp.map(async (x): Promise<Signal | null> => {
          const found = await getMeta(active, x.type, x.id).catch(() => null);
          return found ? { kind: x.kind, genres: genresOf(found.meta) } : null;
        }),
      );
      const lookedRatings = await Promise.all(
        bare.map(async (r): Promise<Signal | null> => {
          const found = await getMeta(active, r.type, r.meta_id).catch(() => null);
          return found ? { kind: "rating", rating: r.rating, genres: genresOf(found.meta) } : null;
        }),
      );
      const signals: Signal[] = [
        ...lookedRatings.filter((s): s is Signal => s !== null),
        ...ratings.filter((r) => r.genres.length).map((r): Signal => ({ kind: "rating", rating: r.rating, genres: r.genres })),
        ...looked.filter((s): s is Signal => s !== null),
      ];
      if (!hasEnoughSignals(signals)) {
        if (!cancelled) setItems([]);
        return;
      }

      const taste = buildTaste(signals);
      const genres = topGenres(taste, 3);
      // A few movie and series catalogs that can filter by those genres,
      // each with its own name for them ("Terror", "Horror").
      const requests = ["movie", "series"].flatMap((type) => {
        const sources = active.flatMap((addon) =>
          browsableCatalogs(addon.manifest)
            .filter((c) => c.type === type)
            .map((catalog) => ({ addon, catalog, options: genreOptions(catalog) })),
        );
        return genres.flatMap((g) =>
          sources
            .flatMap(({ addon, catalog, options }) => {
              const genre = options.find((o) => genreKeys([o]).includes(g));
              return genre ? [{ addon, catalog, genre }] : [];
            })
            .slice(0, CATALOGS)
            .map(({ addon, catalog, genre }) => getCatalog(addon, type, catalog.id, { genre }).catch(() => [] as MetaPreview[])),
        );
      });
      const candidates = (await Promise.all(requests)).flat();
      const exclude = new Set([...rated, ...history.map((h) => h.meta_id), ...saved.map((s) => s.meta_id)]);
      if (!cancelled) setItems(rankForYou(candidates, taste, exclude));
    })();
    return () => {
      cancelled = true;
    };
    // Recompute when tastes change (a new rating, something saved).
  }, [active, loading, ratings, saved]);

  if (!items?.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("Para ti")}</h2>
      <BlossomCarousel className="-mx-4 flex snap-x scroll-px-4 gap-3 px-4 pb-2 pt-1">
        {items.map((m) => (
          <div key={m.id} data-blossom-slide className="w-32 shrink-0 snap-start sm:w-40">
            <PosterCard meta={m} />
          </div>
        ))}
      </BlossomCarousel>
    </section>
  );
}
