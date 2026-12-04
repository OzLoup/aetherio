import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { CatalogGroup } from "@/lib/homeLayout";
import { typeLabel } from "@/lib/labels";
import { discoverHref } from "@/lib/routes";
import { t } from "@/i18n";

interface TileAddon {
  id: number;
  manifest: { name: string };
}

// The chart palette (index.css): a stable color per name.
const COLORS = 8;
function colorOf(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(--series-${(h % COLORS) + 1})`;
}

/** Home: one tile per catalog group (Netflix, Disney+…) → Discover. A grid
 * is a few presses away with a TV remote, a long page of rows wasn't. */
export function CatalogTiles<A extends TileAddon>({ groups }: { groups: CatalogGroup<A>[] }) {
  if (!groups.length) return null;
  const severalAddons = new Set(groups.map((g) => g.addon.id)).size > 1;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("Explorar catálogos")}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {groups.map((g) => {
          const first = g.entries[0].catalog;
          const color = colorOf(g.name);
          return (
            <li key={g.key}>
              <Link
                to={discoverHref(g.addon.id, first.type, first.id)}
                className="group relative flex aspect-[2/1] flex-col justify-end overflow-hidden rounded-lg border border-border p-3 transition-transform focus-visible:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:scale-[1.02]"
                style={{ backgroundColor: color }}
              >
                {/* Darkened toward the corner (no color-mix: old TV WebViews lack it). */}
                <span aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(135deg, rgba(0,0,0,.15), rgba(0,0,0,.55) 60%, rgba(0,0,0,.75))" }} />
                <span className="relative line-clamp-2 text-base font-bold leading-tight text-white sm:text-lg">{g.name}</span>
                <span className="relative truncate text-xs text-white/80">
                  {[...new Set(g.entries.map((e) => typeLabel(e.catalog.type)))].join(" · ")}
                  {severalAddons ? ` · ${g.addon.manifest.name}` : ""}
                </span>
                <ChevronRight className="absolute right-2 top-2 size-4 text-white/70 transition-transform group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
