import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { CatalogGroup } from "@/lib/homeLayout";
import { typeLabel } from "@/lib/labels";
import { discoverHref } from "@/lib/routes";
import { getCatalog, type AddonRef } from "@/lib/stremio";
import { t } from "@/i18n";

type TileAddon = AddonRef & { id: number };

// Fanned like a hand of cards: left, right, then the front one in the
// middle. Plain `transform` (Tailwind's rotate-/translate- use the separate
// CSS properties, unknown to old TV WebViews).
const FAN: { className: string; transform: string }[] = [
  { className: "left-1/2 z-0", transform: "translateX(-112%) translateY(5%) rotate(-10deg)" },
  { className: "left-1/2 z-0", transform: "translateX(12%) translateY(5%) rotate(10deg)" },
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
  // Grey cards in the same fan while the posters load (or if there are none).
  const cards: (string | null)[] = posters.length ? posters : [null, null, null];
  return (
    <Link
      ref={ref}
      to={discoverHref(group.addon.id, first.type, first.id)}
      className="group flex flex-col items-center gap-2 rounded-xl p-2 outline-none focus-visible:ring-4 focus-visible:ring-ring"
    >
      {/* Just the posters, fanned; they rise a little on hover/focus. */}
      <span
        aria-hidden
        className="relative block aspect-[16/9] w-full transition-transform duration-300 group-hover:[transform:translateY(-4px)_scale(1.03)] group-focus-visible:[transform:translateY(-6px)_scale(1.05)]"
      >
        {cards.map((src, i) =>
          src ? (
            <img
              key={src}
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              className={`absolute top-[4%] aspect-[2/3] h-[84%] rounded-md object-cover shadow-xl shadow-black/40 ring-1 ring-black/20 ${FAN[i].className}`}
              style={{ transform: FAN[i].transform }}
            />
          ) : (
            <span
              key={i}
              className={`absolute top-[4%] aspect-[2/3] h-[84%] rounded-md bg-muted shadow-md ${FAN[i].className}`}
              style={{ transform: FAN[i].transform }}
            />
          ),
        )}
      </span>
      <span className="flex max-w-full flex-col items-center text-center">
        <span className="line-clamp-1 text-base font-semibold group-hover:text-primary group-focus-visible:text-primary sm:text-lg">{group.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {[...new Set(group.entries.map((e) => typeLabel(e.catalog.type)))].join(" · ")}
          {showAddon ? ` · ${group.addon.manifest.name}` : ""}
        </span>
      </span>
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
      <ul className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {groups.map((g) => (
          <li key={g.key}>
            <Tile group={g as CatalogGroup<TileAddon>} showAddon={severalAddons} />
          </li>
        ))}
      </ul>
    </section>
  );
}
