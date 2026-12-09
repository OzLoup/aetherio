/**
 * "Compartir mis addons": a link that installs your addons in another
 * account. Everything travels in the link's #fragment (never sent to any
 * server), and the debrid keys are taken out of the URLs first: whoever
 * installs them uses their own key (Ajustes → Servicio debrid puts it back
 * into Torrentio and Comet by itself).
 */
import { API_BASE_URL } from "@/api/client";
import type { Manifest } from "@/lib/stremio";

export interface SharedAddon {
  /** Manifest URL, without keys. */
  u: string;
  /** Name, shown if the addon can't be reached. */
  n: string;
  /** 0: its catalogs stay hidden ("Mostrar en Inicio y Descubrir" off). */
  c?: 0;
}

export const SHARE_PATH = "/addons/import";
const WEB_URL = "https://aetherio-2y3.pages.dev";

// Debrid services Torrentio takes in its URL (each value is an API key).
const TORRENTIO_KEYS = new Set(["realdebrid", "premiumize", "alldebrid", "debridlink", "easydebrid", "offcloud", "torbox", "putio"]);
// Any other setting whose name says it's a secret.
const SECRET_NAME = /key|token|pass|secret/i;

export type AddonKind = "torrentio" | "comet" | "peerflix" | null;

const PEERFLIX_ENCRYPTED = "enc_";

/** Same rule as the backend (app/debrid_addons.py). */
export function addonKind(url: string, manifest?: Pick<Manifest, "id">): AddonKind {
  if (manifest?.id === "com.stremio.torrentio.addon") return "torrentio";
  if (manifest?.id === "stremio.comet.fast" || manifest?.id === "comet.elfhosted.com") return "comet";
  if (manifest?.id === "com.keopps.peerflix") return "peerflix";
  if (manifest?.id) return null;
  const host = hostOf(url);
  if (host.includes("torrentio")) return "torrentio";
  if (host.includes("comet")) return "comet";
  if (host.includes("peerflix")) return "peerflix";
  return null;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** URL parts and the path segments before manifest.json. */
function split(url: string) {
  const parsed = new URL(url);
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.at(-1) === "manifest.json") segments.pop();
  return { parsed, segments };
}

/** By hand: URL's pathname setter would turn Torrentio's "|" into "%7C".
 * The query string is dropped: these addons don't use one, and it could
 * carry a key. */
function join(parsed: URL, segments: string[]) {
  return `${parsed.origin}/${[...segments, "manifest.json"].join("/")}`;
}

function withoutTorrentioKeys(url: string) {
  const { parsed, segments } = split(url);
  const last = segments.length ? decodeURIComponent(segments[segments.length - 1]) : "";
  if (!last.includes("=")) return join(parsed, segments);
  segments.pop();
  const kept = last.split("|").filter((item) => {
    const name = item.split("=")[0];
    return name && !TORRENTIO_KEYS.has(name) && !SECRET_NAME.test(name);
  });
  if (kept.length) segments.push(kept.join("|"));
  return join(parsed, segments);
}

function decodeBase64Json(segment: string): Record<string, unknown> | null {
  const text = decodeURIComponent(segment).replace(/-/g, "+").replace(/_/g, "/");
  try {
    const bytes = Uint8Array.from(atob(text + "=".repeat((4 - (text.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Standard base64 without "/": a "/" breaks Comet even percent-encoded, so
 * spaces after the JSON (still the same JSON) shift the bytes until none. */
function encodeCometConfig(config: Record<string, unknown>) {
  const raw = JSON.stringify(config);
  for (let spaces = 0; spaces < 12; spaces++) {
    const bytes = new TextEncoder().encode(raw + " ".repeat(spaces));
    const encoded = btoa(String.fromCharCode(...bytes));
    if (!encoded.includes("/")) return encoded;
  }
  return null;
}

function withoutCometKeys(url: string) {
  const { parsed, segments } = split(url);
  const config = segments.length ? decodeBase64Json(segments[segments.length - 1]) : null;
  if (!config) return join(parsed, segments);
  const clean: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(config)) {
    if (name === "debridServices" || (SECRET_NAME.test(name) && name !== "debridService")) continue;
    // A key under a name we don't know: any long token-like text.
    if (name !== "debridService" && typeof value === "string" && looksLikeToken(value)) continue;
    clean[name] = value;
  }
  clean.debridServices = [];
  if ("debridService" in config) {
    clean.debridService = "torrent";
    clean.debridApiKey = "";
  }
  const encoded = encodeCometConfig(clean);
  if (!encoded) return null;
  segments[segments.length - 1] = encoded;
  return join(parsed, segments);
}

/** Text that may be a key or token: long, or letters mixed with digits. */
function looksLikeToken(text: string) {
  return !/\s/.test(text) && (text.length >= 24 || (text.length >= 8 && /[a-z]/i.test(text) && /\d/.test(text)));
}

/** Looks like a personal configuration: a query string, or a path segment
 * with settings (k=v, |) or something token-like (base64, hex, ids, keys). */
function hasConfig(url: string) {
  const { parsed, segments } = split(url);
  if (parsed.search || parsed.username || parsed.password) return true;
  return segments.some((s) => /[=|]/.test(decodeURIComponent(s)) || looksLikeToken(s));
}

export interface Shareable {
  /** URL to share; null = it can't be shared safely. */
  url: string | null;
  /** Torrentio/Comet/Peerflix: the debrid key was taken out. */
  keyRemoved: boolean;
  /** Peerflix with its settings encrypted: shared plain, without them. */
  settingsDropped?: boolean;
  /** Has settings of its own that may hold keys or personal data: it can't
   * be shared (whoever wants it installs it from the addon's own page). */
  personal: boolean;
}

export function shareable(url: string, manifest?: Pick<Manifest, "id">): Shareable {
  try {
    const kind = addonKind(url, manifest);
    if (kind === "peerflix") {
      const { parsed, segments } = split(url);
      // Encrypted by Peerflix's page: nobody can read what's inside (the key
      // included), so it goes as a plain Peerflix.
      if (segments.some((s) => s.startsWith(PEERFLIX_ENCRYPTED))) {
        return { url: join(parsed, []), keyRemoved: true, settingsDropped: true, personal: false };
      }
    }
    if (kind) {
      const clean = kind === "comet" ? withoutCometKeys(url) : withoutTorrentioKeys(url);
      return { url: clean, keyRemoved: clean !== url, personal: false };
    }
    // The app's own catalogs (/stremio/tmdb/MX/…): nothing personal.
    if (url.startsWith(API_BASE_URL.replace(/\/+$/, "") + "/")) return { url, keyRemoved: false, personal: false };
    return { url, keyRemoved: false, personal: hasConfig(url) };
  } catch {
    return { url: null, keyRemoved: false, personal: true };
  }
}

function toBase64Url(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Where the link opens: this site, or the web app from the desktop app. */
function webOrigin() {
  if (typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)) return window.location.origin;
  return WEB_URL;
}

export function shareLink(addons: SharedAddon[]) {
  return `${webOrigin()}${SHARE_PATH}#${toBase64Url(JSON.stringify({ v: 1, a: addons }))}`;
}

/** The addons in a share link's fragment (or a whole pasted link); null if it isn't one. */
export function readShare(hashOrLink: string): SharedAddon[] | null {
  const fragment = hashOrLink.includes("#") ? hashOrLink.slice(hashOrLink.indexOf("#") + 1) : hashOrLink;
  const data = decodeBase64Json(fragment.trim());
  if (!data || data.v !== 1 || !Array.isArray(data.a)) return null;
  const out: SharedAddon[] = [];
  for (const item of data.a.slice(0, 50)) {
    if (!item || typeof item !== "object") continue;
    const { u, n, c } = item as Record<string, unknown>;
    if (typeof u !== "string" || !/^https?:\/\//i.test(u)) continue;
    out.push({ u, n: typeof n === "string" ? n.slice(0, 80) : u, ...(c === 0 ? { c: 0 as const } : {}) });
  }
  return out.length ? out : null;
}

/** A pasted "Compartir mis addons" link. */
export function isShareLink(text: string) {
  return text.includes(`${SHARE_PATH}#`) && readShare(text) !== null;
}
