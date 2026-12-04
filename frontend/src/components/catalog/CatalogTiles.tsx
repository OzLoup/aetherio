import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { CatalogGroup } from "@/lib/homeLayout";
import { typeLabel } from "@/lib/labels";
import { discoverHref } from "@/lib/routes";
import { getCatalog, type AddonRef } from "@/lib/stremio";
import { t } from "@/i18n";

type TileAddon = AddonRef & { id: number };

// The chart palette (index.css): a stable color per name.
const COLORS = 8;
function colorOf(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(--series-${(h % COLORS) + 1})`;
}

// Fanned like a hand of cards: left, right, then the front one in the
// middle. Plain `transform` (Tailwind's rotate-/translate- use the separate
// CSS properties, unknown to old TV WebViews).
const FAN: { className: string; transform: string }[] = [
  { className: "left-1/2 z-0", transform: "translateX(-118%) translateY(6%) rotate(-12deg)" },
  { className: "left-1/2 z-0", transform: "translateX(18%) translateY(6%) rotate(12deg)" },
  { className: "left-1/2 z-10", transform: "translateX(-50%)" },
];

/** Three posters of the group's first catalog, loaded when the tile comes near. */
function useTilePosters(group: CatalogGroup<TileAddon>) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [posters, setPosters] = useState<string[]>([]);
  const { addon, catalog } = group.entries[0];
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        getCatalog(addon, catalog.type, catalog.id)
          .then((metas) => {
            if (!cancelled) setPosters(metas.flatMap((m) => (m.poster ? [m.poster] : [])).slice(0, 3));
          })
          .catch(() => {});
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [addon, catalog.type, catalog.id]);
  return { ref, posters };
}

function Tile({ group, showAddon }: { group: CatalogGroup<TileAddon>; showAddon: boolean }) {
  const { ref, posters } = useTilePosters(group);
  const first = group.entries[0].catalog;
  const color = colorOf(group.name);
  return (
    <Link
      ref={ref}
      to={discoverHref(group.addon.id, first.type, first.id)}
      className="group relative flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-xl border border-border p-4 transition-transform hover:scale-[1.02] focus-visible:scale-[1.04] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
      style={{ backgroundColor: color }}
    >
      {/* Darkened toward the bottom for the text (no color-mix: old TV WebViews lack it). */}
      <span aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(160deg, rgba(0,0,0,.05), rgba(0,0,0,.45) 55%, rgba(0,0,0,.85))" }} />
      <span aria-hidden className="absolute inset-x-0 top-3 bottom-[4.75rem]">
        {posters.map((src, i) => (
          <img
            key={src}
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            className={`absolute top-0 aspect-[2/3] h-full rounded-md object-cover shadow-xl ring-1 ring-black/30 ${FAN[i].className}`}
            style={{ transform: FAN[i].transform }}
          />
        ))}
      </span>
      <span className="relative line-clamp-1 text-lg font-bold leading-tight text-white drop-shadow sm:text-xl">{group.name}</span>
      <span className="relative truncate text-xs text-white/80">
        {[...new Set(group.entries.map((e) => typeLabel(e.catalog.type)))].join(" · ")}
        {showAddon ? ` · ${group.addon.manifest.name}` : ""}
      </span>
      <ChevronRight className="absolute bottom-4 right-3 size-5 text-white/70 transition-transform group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5" />
    </Link>
  );
}

/** Home: one tile per catalog group (Netflix, Disney+…) → Discover. A grid
 * is a few presses away with a TV remote, a long page of rows wasn't. */
export function CatalogTiles<A extends TileAddon>({ groups }: { groups: CatalogGroup<A>[] }) {
  if (!groups.length) return null;
  const severalAddons = new Set(groups.map((g) => g.addon.id)).size > 1;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("Explorar catálogos")}</h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {groups.map((g) => (
          <li key={g.key}>
            <Tile group={g as CatalogGroup<TileAddon>} showAddon={severalAddons} />
          </li>
        ))}
      </ul>
    </section>
  );
}
