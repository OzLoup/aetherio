import { describe, expect, it } from "vitest";
import { genreKeys } from "./genres";
import { buildTaste, genresOf, hasEnoughSignals, rankForYou, topGenres, type Signal } from "./forYou";

const signals: Signal[] = [
  { kind: "rating", rating: 2, genres: ["Drama", "Romance"] },
  { kind: "rating", rating: 1, genres: ["Drama"] },
  { kind: "watched", genres: ["Comedy"] },
  { kind: "rating", rating: -1, genres: ["Horror"] },
  { kind: "rating", rating: -1, genres: ["Horror"] },
];
const meta = (id: string, genre: string[], imdbRating = "7") => ({ id, type: "movie", name: id, genre, imdbRating });

describe("Para ti", () => {
  it("learns favourite genres and dislikes", () => {
    const taste = buildTaste(signals);
    expect(topGenres(taste)).toEqual(["drama", "romance", "comedy"]);
    expect(taste.get("horror")).toBeLessThan(-1);
    expect(hasEnoughSignals(signals)).toBe(true);
    expect(hasEnoughSignals(signals.slice(3))).toBe(false);
  });

  it("ranks by fit, skips excluded, duplicates and disliked genres", () => {
    const taste = buildTaste(signals);
    const ranked = rankForYou(
      [
        meta("comedy", ["Comedy"], "8"),
        meta("drama", ["Drama", "Romance"]),
        meta("seen", ["Drama"]),
        meta("drama", ["Drama", "Romance"]),
        meta("scary", ["Horror", "Drama"], "9"),
      ],
      taste,
      new Set(["seen"]),
    );
    expect(ranked.map((m) => m.id)).toEqual(["drama", "comedy"]);
  });

  it("matches genres across languages", () => {
    expect(genreKeys(["Acción", "Ciencia ficción", "Suspense"])).toEqual(genreKeys(["Action", "Sci-Fi", "Thriller"]));
    expect(genreKeys(["Action & Adventure", "War & Politics"])).toEqual(["action", "adventure", "war", "politics"]);
    const taste = buildTaste([
      { kind: "rating", rating: 2, genres: ["Crime"] },
      { kind: "rating", rating: -1, genres: ["Horror"] },
    ]);
    const ranked = rankForYou([meta("b", ["Comedia"], "9"), meta("a", ["Crimen"])], taste, new Set());
    expect(ranked[0].id).toBe("a");
    expect(rankForYou([meta("t", ["Terror"])], buildTaste(signals), new Set())).toEqual([]);
  });

  it("reads genres sent as links", () => {
    expect(genresOf({ links: [{ name: "Drama", category: "Genres", url: "" }] })).toEqual(["Drama"]);
  });
});
