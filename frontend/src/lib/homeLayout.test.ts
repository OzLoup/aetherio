import { describe, expect, it } from "vitest";
import { HOME_ROWS, homeLayout } from "./homeLayout";

const a = { id: 1 };
const b = { id: 2 };
const cat = (type: string, id: string, name?: string) => ({ type, id, name });

describe("homeLayout", () => {
  it("keeps the first rows and groups the rest by addon and name", () => {
    const entries = [
      { addon: a, catalog: cat("movie", "trending", "Tendencias") },
      { addon: a, catalog: cat("series", "trending", "Tendencias") },
      { addon: a, catalog: cat("movie", "new", "Estrenos") },
      { addon: a, catalog: cat("series", "new", "Estrenos") },
      { addon: a, catalog: cat("movie", "netflix", "Netflix") },
      { addon: a, catalog: cat("series", "netflix", "Netflix") },
      { addon: b, catalog: cat("movie", "netflix", "Netflix") },
      { addon: b, catalog: cat("movie", "x") },
    ];
    const { rows, groups } = homeLayout(entries);
    expect(rows).toHaveLength(HOME_ROWS);
    expect(groups.map((g) => [g.addon.id, g.name, g.entries.map((e) => e.catalog.type)])).toEqual([
      [1, "Netflix", ["movie", "series"]],
      [2, "Netflix", ["movie"]],
      [2, "x", ["movie"]],
    ]);
  });

  it("few catalogs: only rows", () => {
    const { rows, groups } = homeLayout([{ addon: a, catalog: cat("movie", "top", "Popular") }]);
    expect(rows).toHaveLength(1);
    expect(groups).toEqual([]);
  });
});
