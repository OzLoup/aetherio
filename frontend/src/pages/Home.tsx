import { Loader2 } from "lucide-react";
import { CatalogRow } from "@/components/catalog/CatalogRow";
import { CatalogTiles } from "@/components/catalog/CatalogTiles";
import { MyListRow } from "@/components/catalog/MyListRow";
import { ForYouRow } from "@/components/catalog/ForYouRow";
import { ContinueWatching } from "@/components/catalog/ContinueWatching";
import { FeaturedHero } from "@/components/catalog/FeaturedHero";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { SuggestedAddons } from "@/components/catalog/SuggestedAddons";
import { useAddons } from "@/hooks/useAddons";
import { catalogTitle } from "@/lib/labels";
import { discoverHref } from "@/lib/routes";
import { homeLayout } from "@/lib/homeLayout";
import { browsableCatalogs } from "@/lib/stremio";

/** Personal rows, the first few catalogs as rows, then a tile per catalog
 * group (lib/homeLayout.ts), in addon priority order. */
export default function Home() {
  const { active, loading } = useAddons();
  const rows = active.flatMap((addon) =>
    browsableCatalogs(addon.manifest)
      // Live channels have their own page (TV en vivo).
      .filter((catalog) => catalog.type !== "tv")
      .map((catalog) => ({ addon, catalog })),
  );

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (rows.length === 0) return <SuggestedAddons />;
  const layout = homeLayout(rows);
  // Hero: Cinemeta's "Popular" movies, else our "Tendencias" (works without
  // Cinemeta), else the first movie catalog, else the first row.
  const movies = rows.filter((r) => r.catalog.type === "movie");
  const featured =
    movies.find((r) => r.catalog.id === "top") ??
    movies.find((r) => r.catalog.id === "aetherio.trending") ??
    movies[0] ??
    rows[0];

  return (
    <div className="flex flex-col gap-8">
      <FeaturedHero addon={featured.addon} type={featured.catalog.type} catalogId={featured.catalog.id} />
      <ScrollReveal>
        <ContinueWatching />
      </ScrollReveal>
      <ScrollReveal>
        <MyListRow />
      </ScrollReveal>
      <ScrollReveal>
        <ForYouRow />
      </ScrollReveal>
      {layout.rows.map(({ addon, catalog }) => (
        <ScrollReveal key={`${addon.id}|${catalog.type}|${catalog.id}`}>
        <CatalogRow
          key={`${addon.id}|${catalog.type}|${catalog.id}`}
          title={catalogTitle(catalog.name, catalog.id, catalog.type)}
          subtitle={addon.manifest.name}
          addon={addon}
          type={catalog.type}
          catalogId={catalog.id}
          seeAllHref={discoverHref(addon.id, catalog.type, catalog.id)}
        />
        </ScrollReveal>
      ))}
      <CatalogTiles groups={layout.groups} />
    </div>
  );
}
