/**
 * Home: a few catalog rows on top, then one tile per catalog group (the
 * same catalog name for movies and series, e.g. "Netflix") that opens it in
 * Discover. Long pages of rows were slow to walk with a TV remote.
 */
import type { CatalogDescriptor } from "@/lib/stremio";

/** Catalog rows shown before the tiles. */
export const HOME_ROWS = 4;

export interface HomeEntry<A> {
  addon: A;
  catalog: CatalogDescriptor;
}

export interface CatalogGroup<A> {
  key: string;
  name: string;
  addon: A;
  /** Same catalog per type, in the addon's order (first = where the tile goes). */
  entries: HomeEntry<A>[];
}

/** Rows: the first HOME_ROWS catalogs (addon priority order). Tiles: the
 * rest, grouped by addon + name. */
export function homeLayout<A extends { id: number }>(entries: HomeEntry<A>[]) {
  const rows = entries.slice(0, HOME_ROWS);
  const groups = new Map<string, CatalogGroup<A>>();
  for (const entry of entries.slice(HOME_ROWS)) {
    const name = (entry.catalog.name ?? entry.catalog.id).trim();
    const key = `${entry.addon.id}|${name.toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { key, name, addon: entry.addon, entries: [entry] });
  }
  return { rows, groups: [...groups.values()] };
}
