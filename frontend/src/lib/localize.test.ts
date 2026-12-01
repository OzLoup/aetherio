import { describe, expect, it } from "vitest";
import { withTexts } from "./localize";

const meta = {
  id: "tt1", type: "series", name: "Show", description: "English", genres: ["Crime"],
  videos: [
    { id: "tt1:1:1", season: 1, episode: 1, title: "Pilot", overview: "English" },
    { id: "tt1:1:2", season: 1, number: 2, title: "Two", overview: "English" },
  ],
};

describe("texts in the app's language", () => {
  it("replaces texts, keeps names, ids and what has no translation", () => {
    const out = withTexts(meta, {
      description: "Español", genres: ["Crimen"],
      videos: [
        { season: 1, episode: 1, title: "Piloto", overview: "Español" },
        { season: 1, episode: 2, title: "Episodio 2" },
      ],
    });
    expect(out).toMatchObject({ id: "tt1", name: "Show", description: "Español", genres: ["Crimen"] });
    expect(out.videos[0]).toMatchObject({ id: "tt1:1:1", title: "Piloto", overview: "Español" });
    expect(out.videos[1]).toMatchObject({ title: "Two", overview: "English" });
  });

  it("leaves the title alone without texts", () => {
    expect(withTexts(meta, null)).toBe(meta);
    expect(withTexts(meta, {}).description).toBe("English");
  });
});
