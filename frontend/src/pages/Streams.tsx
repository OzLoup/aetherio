import { ArrowLeft, ChevronLeft, ChevronRight, ListVideo, Loader2, RotateCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useLeaveFlow } from "@/lib/backNav";
import { DownloadDialog } from "@/components/debrid/DownloadDialog";
import { StreamCard } from "@/components/streams/StreamCard";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useProfiles } from "@/context/ProfileContext";
import { useAddons } from "@/hooks/useAddons";
import { useAdjacentEpisodes } from "@/hooks/useNextEpisode";
import { useTorrentStatus } from "@/hooks/useTorrentStatus";
import { getDebridAccount } from "@/api/debrid";
import { languageInfo } from "@/lib/languages";
import { getVideoProgress, resumePoint, type ProgressContext } from "@/api/progress";
import { episodesPath, playerPath, progressContextFrom } from "@/lib/routes";
import { android } from "@/lib/android";
import { mediaSupport } from "@/lib/browser";
import { openInVlc, vlcAvailable } from "@/lib/vlc";
import { gaveShortClip, isDebridStream, isDubbedFor, isLocked, isMultiAudio, isPlayable, isReady, parseStream, sortStreams, toAlt, torrentRef, type AltStream, type ParsedStream, type Quality } from "@/lib/streams";
import type { StreamLang } from "@/lib/languages";
import { desktop, probeMedia, verifiedLanguages } from "@/lib/desktop";
import { addonsFor, getStreams, type AddonResult, type Stream } from "@/lib/stremio";
import { isWebUrl } from "@/lib/utils";
import { t } from "@/i18n";

export interface PlayerState {
  stream: Stream;
  title: string;
  /** The stream already has the profile's language as audio (dubbed). */
  dubbed: boolean;
  /** Audio languages detected for this stream. */
  languages: StreamLang[];
  /** Other playable streams of the same title, best first (language switch). */
  alternatives: AltStream[];
  /** Resume here (seconds), when switching streams mid-playback. */
  startAt?: number;
  /** Send it straight to the TV (switched to a TV-friendly stream while casting). */
  castOnStart?: boolean;
  /** For saving progress (Continuar viendo, history, watched marks). */
  progress?: ProgressContext;
  /** Resuming a previous session: show "Continuando desde…". */
  resumed?: boolean;
}

const MAX_ALTERNATIVES = 60;
// How many ready streams the macOS app checks for their real audio tracks.
const VERIFY_LIMIT = 8;

const QUALITIES: Quality[] = ["4K", "1080p", "720p", "480p"];

export default function Streams() {
  const { type = "", id = "" } = useParams();
  const [params] = useSearchParams();
  const title = params.get("title") ?? "";
  const progress = useMemo(() => progressContextFrom(params, type, id), [params, type, id]);
  // "?from=0": "Desde el inicio" on the detail page.
  const forceStart = params.get("from") === "0";
  // "?auto=1": "Siguiente episodio" in the player, start the best ready source.
  const [auto, setAuto] = useState(params.get("auto") === "1");
  const navigate = useNavigate();
  const leave = useLeaveFlow();
  const { active, loading: addonsLoading } = useAddons();
  const { current } = useProfiles();
  const language = current?.language ?? "es-419";
  const langLabel = t(languageInfo(language).label);

  const sources = useMemo(() => addonsFor(active, "stream", type, id), [active, type, id]);
  // Series: jump to the episode before/after without going back to the list.
  const adjacent = useAdjacentEpisodes(active, type, progress);
  const episodeList = episodesPath(type, progress);
  const [results, setResults] = useState<AddonResult<Stream>[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [onlyMyLanguage, setOnlyMyLanguage] = useState<boolean | null>(null);
  const [quality, setQuality] = useState<Quality | "">("");
  const [onlyCached, setOnlyCached] = useState(false);
  const [confirmUncached, setConfirmUncached] = useState<ParsedStream | null>(null);
  // iPhone/iPad: MKV files can't play in any browser there, so they're hidden.
  const [showIncompatible, setShowIncompatible] = useState(false);

  useEffect(() => {
    if (addonsLoading) return;
    let cancelled = false;
    setResults([]);
    getStreams(sources, type, id, (r) => {
      if (!cancelled) setResults((prev) => [...prev.filter((p) => p.addon !== r.addon), r]);
    });
    return () => {
      cancelled = true;
    };
  }, [sources, addonsLoading, type, id, attempt]);

  // macOS app: real audio languages of the first ready streams (by URL).
  // `verified` updates live (badges); `applied` re-sorts once per batch so
  // the list doesn't jump around while you're about to click.
  const [verified, setVerified] = useState<Record<string, StreamLang[] | null>>({});
  const [applied, setApplied] = useState<Record<string, StreamLang[] | null>>({});

  const parsed = useMemo(() => {
    const list = results.flatMap((r) =>
      r.items.map((s, i) => parseStream(s, r.addon, sources.indexOf(r.addon), i, mediaSupport())).filter((s): s is ParsedStream => s !== null),
    );
    const withVerified = list.map((s) => {
      const real = s.stream.url ? applied[s.stream.url] : undefined;
      // Read from the file itself (Mac/Windows app): confirmed.
      return real && real.length ? { ...s, languages: real, unconfirmedLanguages: [] } : s;
    });
    return sortStreams(withVerified, language, { desktop: Boolean(desktop || android), maxQuality: current?.max_quality });
  }, [results, sources, language, applied, current?.max_quality]);

  const allAnswered = sources.length > 0 && sources.every((a) => results.some((r) => r.addon === a));
  const probed = useRef(new Set<string>());
  useEffect(() => {
    if (!desktop || !allAnswered) return;
    // Only streams that are ready: probing an uncached one would make the
    // debrid start downloading something you may never watch.
    const candidates = parsed
      .filter((s) => isPlayable(s) && isReady(s) && s.stream.url && !probed.current.has(s.stream.url))
      .slice(0, Math.max(0, VERIFY_LIMIT - probed.current.size));
    if (!candidates.length) return;
    candidates.forEach((s) => probed.current.add(s.stream.url!));
    let cancelled = false;
    const found: Record<string, StreamLang[] | null> = {};
    (async () => {
      const queue = [...candidates];
      const worker = async () => {
        for (let s = queue.shift(); s; s = queue.shift()) {
          const url = s.stream.url!;
          let langs: StreamLang[] | null = null;
          try {
            langs = verifiedLanguages(await probeMedia(url, s.stream.behaviorHints?.proxyHeaders?.request));
          } catch {
            langs = null;
          }
          found[url] = langs;
          if (!cancelled) setVerified((v) => ({ ...v, [url]: langs }));
        }
      };
      await Promise.all([worker(), worker()]);
      if (!cancelled) setApplied((a) => ({ ...a, ...found }));
    })();
    return () => {
      cancelled = true;
      // Interrupted (e.g. React's dev double-mount): let the next run retry
      // whatever didn't finish (the local server caches finished probes).
      candidates.forEach((c) => {
        if (!(c.stream.url! in found)) probed.current.delete(c.stream.url!);
      });
    };
  }, [allAnswered, parsed]);

  // Exact language only: a Latino profile filtering "latino" shouldn't get
  // Castellano (that's only a fallback in the ordering).
  const hasMyLanguage = parsed.some((s) => isDubbedFor(s.languages, language));
  // Default the language filter on once we know there's something in it.
  const myLanguageFilter = onlyMyLanguage ?? hasMyLanguage;
  const visible = parsed.filter(
    (s) =>
      (!myLanguageFilter || isDubbedFor(s.languages, language)) &&
      (!quality || s.quality === quality) &&
      (!onlyCached || s.cached === true) &&
      (showIncompatible || vlcAvailable() || !s.incompatible),
  );
  const incompatibleCount = parsed.filter((s) => s.incompatible).length;
  const readyAlternative = parsed.find(
    (s) => s.cached === true && (s.kind === "direct" || s.kind === "hls") && (!hasMyLanguage || isDubbedFor(s.languages, language)),
  );
  // Sources the debrid still has to download: their live % in the list.
  // Debrid ones the addon calls ready too: Comet guesses its ⚡ from other
  // users, so one may still be downloading in this account.
  const hashOf = useMemo(() => {
    const out: Record<string, string> = {};
    for (const s of parsed) {
      if (s.cached !== false && s.kind !== "torrent" && !isDebridStream(s.stream)) continue;
      const ref = torrentRef(s.stream);
      if (ref) out[s.key] = ref.infohash;
    }
    return out;
  }, [parsed]);
  const [statusBump, setStatusBump] = useState(0);
  const torrents = useTorrentStatus(Object.values(hashOf), statusBump);
  // With a Real-Debrid key saved, bare torrents can be downloaded there too.
  const [debridReady, setDebridReady] = useState(false);
  useEffect(() => {
    getDebridAccount()
      .then((a) => setDebridReady(a.connected && a.valid !== false))
      .catch(() => setDebridReady(false));
  }, []);
  const pending = sources.filter((a) => !results.some((r) => r.addon === a));
  const failed = results.filter((r) => r.error);

  // Auto-play once every addon has answered: the list is sorted best first
  // (profile language, quality, ready). Nothing ready → show the list.
  useEffect(() => {
    if (!auto || !allAnswered) return;
    setAuto(false);
    const best = parsed.find(
      (s) =>
        (s.kind === "direct" || s.kind === "hls") &&
        s.cached !== false &&
        !s.incompatible &&
        // Premium-only sources and ones that gave a short clip this session
        // would just show a notice instead of the episode.
        !isLocked(s.stream) &&
        !gaveShortClip(s.stream) &&
        !stillDownloading(s) &&
        (!hasMyLanguage || isDubbedFor(s.languages, language)),
    );
    if (best) void play(best, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, allAnswered]);

  /** `url`: a direct link to the file (a download finished in the debrid). */
  async function play(s: ParsedStream, opts: { replace?: boolean; url?: string } = {}) {
    // Picked up on another device or earlier: resume there.
    const saved = forceStart ? null : await getVideoProgress(id).catch(() => null);
    const startAt = resumePoint(saved);
    const state: PlayerState = {
      stream: opts.url ? { ...s.stream, url: opts.url } : s.stream,
      title,
      progress,
      startAt: startAt || undefined,
      resumed: startAt > 0,
      // A multi-audio file may well play its original track.
      dubbed: isDubbedFor(s.languages, language) && !isMultiAudio(s.languages),
      languages: (s.stream.url && verified[s.stream.url]?.length ? verified[s.stream.url] : null) ?? s.languages,
      alternatives: parsed.filter((p) => isPlayable(p) && !p.incompatible).slice(0, MAX_ALTERNATIVES).map(toAlt),
    };
    navigate(playerPath(type, id), { state, replace: opts.replace });
  }

  /** Streams Safari can't open go straight to VLC (iPhone/iPad). */
  function start(s: ParsedStream) {
    if (s.incompatible && vlcAvailable() && s.stream.url) void openInVlc(s.stream.url);
    else play(s);
  }

  /** In the account but not finished (whatever the addon says). */
  function stillDownloading(s: ParsedStream) {
    const live = hashOf[s.key] ? torrents[hashOf[s.key]] : undefined;
    return Boolean(live && !live.ready);
  }

  /** A debrid source whose torrent is already in the account (ready or
   * not): the app plays it with Real-Debrid's own link, so it doesn't
   * depend on the addon (Comet may keep giving its "downloading" clip). */
  function inAccount(s: ParsedStream) {
    return Boolean(debridReady && isDebridStream(s.stream) && hashOf[s.key] && torrents[hashOf[s.key]]);
  }

  function handleSelect(s: ParsedStream) {
    if (
      ((s.kind === "direct" || s.kind === "hls") && (s.cached === false || stillDownloading(s) || inAccount(s))) ||
      (s.kind === "torrent" && debridReady)
    ) {
      setConfirmUncached(s);
    } else if (s.kind === "youtube") {
      window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(s.stream.ytId!)}`, "_blank", "noreferrer");
    } else if (s.kind === "external") {
      // Addon-provided: only real web links (never javascript:, data:…).
      if (isWebUrl(s.stream.externalUrl)) window.open(s.stream.externalUrl, "_blank", "noreferrer");
    } else if (s.kind === "direct" || s.kind === "hls") {
      start(s);
    }
  }

  if (auto) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
        <Loader2 className="size-10 animate-spin text-muted-foreground" />
        <p className="text-lg font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{t("Buscando la mejor fuente…")}</p>
        <Button variant="outline" onClick={() => setAuto(false)}>
          {t("Elegir yo")}
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Button variant="ghost" size="sm" className="w-fit" onClick={leave}>
          <ArrowLeft />
          {t("Volver")}
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{title || "Elegir stream"}</h1>
        {episodeList && (
          <nav className="flex flex-wrap gap-2" aria-label={t("Capítulos")}>
            {adjacent?.previous && (
              // replace: "Volver" still goes back to the series page.
              <Link to={adjacent.previous.href} replace className={buttonVariants({ variant: "outline", size: "sm" })} title={adjacent.previous.title}>
                <ChevronLeft />
                {t("Anterior")}
                <span className="text-muted-foreground">{adjacent.previous.code}</span>
              </Link>
            )}
            <Link to={episodeList} replace className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ListVideo />
              {t("Lista de capítulos")}
            </Link>
            {adjacent?.next && (
              <Link to={adjacent.next.href} replace className={buttonVariants({ variant: "outline", size: "sm" })} title={adjacent.next.title}>
                {t("Siguiente")}
                <span className="text-muted-foreground">{adjacent.next.code}</span>
                <ChevronRight />
              </Link>
            )}
          </nav>
        )}
      </div>

      {!addonsLoading && sources.length === 0 ? (
        <NoStreamAddons />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-4 rounded-lg border border-border p-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={myLanguageFilter} onCheckedChange={setOnlyMyLanguage} />
              {t("Solo {lang}", { lang: langLabel.toLowerCase() })}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={onlyCached} onCheckedChange={setOnlyCached} />
              {t("Solo listos para ver")}
            </label>
            <div className="ml-auto flex items-center gap-2">
              <Label htmlFor="q">{t("Calidad")}</Label>
              <NativeSelect id="q" value={quality} onChange={(e) => setQuality(e.target.value as Quality | "")} className="w-28">
                <option value="">{t("Todas")}</option>
                {QUALITIES.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          {pending.length > 0 && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("Buscando en {addons}…", { addons: pending.map((a) => a.manifest.name).join(", ") })}
            </p>
          )}
          {failed.length > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-warning">
              {failed.map((r) => `${r.addon.manifest.name} ${r.error}`).join(" · ")}
              <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                <RotateCw />
                {t("Reintentar")}
              </Button>
            </p>
          )}
          {!hasMyLanguage && pending.length === 0 && parsed.length > 0 && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              {t("No encontramos streams en {lang}. Se muestran todos (los más cercanos a tu idioma primero) y los subtítulos en tu idioma se activarán solos.", { lang: langLabel.toLowerCase() })}
            </p>
          )}

          {incompatibleCount > 0 && vlcAvailable() && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              {t("En iPhone los MKV se abren en VLC. Cualquier otro stream también: usa el botón VLC de su derecha (no guarda por dónde vas).")}
            </p>
          )}
          {incompatibleCount > 0 && !vlcAvailable() && (
            <p className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              <span className="flex-1">
                {showIncompatible
                  ? t("Los streams MKV no se reproducen en el navegador de iPhone/iPad (en ningún navegador: todos usan el motor de Safari).")
                  : t("Ocultamos {n} streams MKV: el navegador de iPhone/iPad no puede reproducirlos. Sirven los MP4 y los HLS.", { n: incompatibleCount })}
              </span>
              <Button variant="outline" size="sm" onClick={() => setShowIncompatible((v) => !v)}>
                {showIncompatible ? t("Ocultar") : t("Mostrar igual")}
              </Button>
            </p>
          )}

          {visible.length > 0 ? (
            // TV remote: the page starts on the first source.
            <ul className="flex flex-col gap-2" data-remote-start>
              {visible.map((s) => (
                <StreamCard
                  key={s.key}
                  s={s}
                  onSelect={handleSelect}
                  download={hashOf[s.key] ? torrents[hashOf[s.key]] : undefined}
                  canDownload={debridReady}
                  verified={s.stream.url ? verified[s.stream.url] : undefined}
                  verifying={Boolean(desktop && s.stream.url && probed.current.has(s.stream.url) && !(s.stream.url in verified))}
                />
              ))}
            </ul>
          ) : (
            pending.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {parsed.length ? t("Ningún stream coincide con estos filtros.") : t("No se encontraron streams para este título.")}
              </p>
            )
          )}
        </>
      )}

      <DownloadDialog
        stream={confirmUncached}
        videoId={id}
        context={progress}
        alreadyThere={Boolean(confirmUncached && hashOf[confirmUncached.key] && torrents[hashOf[confirmUncached.key]])}
        readyAlternative={readyAlternative}
        onClose={() => {
          setConfirmUncached(null);
          setStatusBump((n) => n + 1);
        }}
        onPlay={(url) => {
          const s = confirmUncached;
          setConfirmUncached(null);
          if (s) void play(s, { url });
        }}
        onLegacy={(s) => {
          setConfirmUncached(null);
          start(s);
        }}
        onPlayAlternative={(s) => {
          setConfirmUncached(null);
          void play(s);
        }}
      />
    </div>
  );
}

function NoStreamAddons() {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6 text-sm">
      <p className="text-base font-semibold">{t("Ningún addon de este perfil trae streams")}</p>
      <p className="text-muted-foreground">
        {t("Instala un addon de streams pegando la URL de su manifest en")}{" "}
        <Link to="/addons" className="text-primary underline">
          {t("Addons → Instalar addon")}
        </Link>
        . {t("AetherIO no provee ni recomienda fuentes de contenido: cada usuario elige las suyas.")}
      </p>
    </div>
  );
}
