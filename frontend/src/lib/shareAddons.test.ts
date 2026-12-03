import { describe, expect, it } from "vitest";
import { isShareLink, readShare, shareable, shareLink } from "./shareAddons";

const b64 = (o: unknown) => btoa(JSON.stringify(o));
const comet = (o: unknown) => `https://comet.elfhosted.com/${b64(o)}/manifest.json`;
const cometConfig = (url: string) => JSON.parse(atob(new URL(url).pathname.split("/")[1]));

describe("shareable", () => {
  it("takes the debrid keys out of Torrentio, keeping its settings", () => {
    const r = shareable("https://torrentio.strem.fun/providers=yts,eztv|language=latino|realdebrid=SECRET123|premiumize=P2/manifest.json");
    expect(r).toEqual({ url: "https://torrentio.strem.fun/providers=yts,eztv|language=latino/manifest.json", keyRemoved: true, personal: false });
    expect(r.url).not.toContain("SECRET");
  });

  it("Torrentio with only the key: plain Torrentio", () => {
    expect(shareable("https://torrentio.strem.fun/realdebrid=SECRET123/manifest.json").url).toBe("https://torrentio.strem.fun/manifest.json");
  });

  it("takes the debrid keys and passwords out of Comet", () => {
    const r = shareable(
      comet({ maxResults: 5, debridServices: [{ service: "realdebrid", apiKey: "SECRET" }], debridStreamProxyPassword: "pw", languages: ["es"] }),
      { id: "comet.elfhosted.com" },
    );
    expect(r.keyRemoved).toBe(true);
    expect(r.url).not.toContain("/manifest.json/");
    const config = cometConfig(r.url!);
    expect(config).toEqual({ maxResults: 5, languages: ["es"], debridServices: [] });
    expect(new URL(r.url!).pathname.split("/")[1]).not.toContain("/");
  });

  it("older Comet configs fall back to torrents", () => {
    const config = cometConfig(shareable(comet({ debridService: "realdebrid", debridApiKey: "SECRET" })).url!);
    expect(config).toEqual({ debridService: "torrent", debridApiKey: "", debridServices: [] });
  });

  it("flags other addons whose URL carries a configuration", () => {
    expect(shareable("https://v3-cinemeta.strem.io/manifest.json").personal).toBe(false);
    expect(shareable("https://opensubtitles-v3.strem.io/manifest.json").personal).toBe(false);
    expect(shareable("https://example.com/eyJhcGlLZXkiOiJYWFhYWFhYWCJ9/manifest.json").personal).toBe(true);
    expect(shareable("https://example.com/lang=es/manifest.json").personal).toBe(true);
    expect(shareable("https://example.com/manifest.json?token=1").personal).toBe(true);
  });
});

describe("share link", () => {
  const addons = [{ u: "https://v3-cinemeta.strem.io/manifest.json", n: "Cinemeta", c: 0 as const }, { u: "https://torrentio.strem.fun/manifest.json", n: "Torrentío ñ" }];
  it("round-trips through the fragment", () => {
    const link = shareLink(addons);
    expect(link).toMatch(/\/addons\/import#[A-Za-z0-9_-]+$/);
    expect(readShare(link)).toEqual(addons);
    expect(isShareLink(link)).toBe(true);
  });
  it("rejects anything else", () => {
    expect(readShare("garbage")).toBeNull();
    expect(readShare(btoa(JSON.stringify({ v: 1, a: [{ u: "javascript:alert(1)", n: "x" }] })))).toBeNull();
    expect(isShareLink("https://torrentio.strem.fun/manifest.json")).toBe(false);
  });
});
