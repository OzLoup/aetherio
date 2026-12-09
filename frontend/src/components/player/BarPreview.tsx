import { useEffect, useRef, useState } from "react";
import { PREVIEW_STEP, type PreviewSource } from "@/lib/barPreview";
import { thumbnailUrl } from "@/lib/desktop";

/** The picture shown above the progress bar at second `time`. */
// Wait for the pointer to rest a moment (each frame downloads a bit of the file).
const SETTLE_MS = 120;

export function BarPreview({ source, time }: { source: PreviewSource; time: number }) {
  const at = Math.floor(time / PREVIEW_STEP) * PREVIEW_STEP;
  const [settled, setSettled] = useState(at);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(at), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [at]);

  if (source.kind === "desktop") return <DesktopFrame source={source} at={settled} />;
  return <VideoFrame src={source.url} at={settled} />;
}

const BOX = "block aspect-video w-40 rounded-md bg-black object-cover shadow-lg ring-1 ring-white/20 sm:w-48";

function DesktopFrame({ source, at }: { source: Extract<PreviewSource, { kind: "desktop" }>; at: number }) {
  // Keep showing the last frame until the new one arrives (no blinking).
  const [shown, setShown] = useState<string | null>(null);
  const next = thumbnailUrl(source.url, source.headers ?? {}, at);
  return (
    <span className="relative block">
      {shown ? <img src={shown} alt="" className={BOX} /> : <span className={BOX} />}
      {next !== shown && <img src={next} alt="" className="hidden" onLoad={() => setShown(next)} />}
    </span>
  );
}

function VideoFrame({ src, at }: { src: string; at: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.min(at, Math.max(0, video.duration - 1));
  }, [at, ready]);
  return (
    <video
      ref={ref}
      src={src}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={() => setReady(true)}
      className={BOX}
      aria-hidden
    />
  );
}
