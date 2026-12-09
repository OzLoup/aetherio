import { desktop } from "@/lib/desktop";

/** Where a preview of the video can come from. */
export type PreviewSource =
  // Mac/Windows app: the local ffmpeg server makes a JPEG of the frame.
  | { kind: "desktop"; url: string; headers?: Record<string, string> }
  // Website: a second, hidden <video> of the same file jumps there.
  | { kind: "video"; url: string };

/** Frames are taken every this many seconds: the bar asks for the same ones
 * again and again, and nearby seconds look alike anyway. */
export const PREVIEW_STEP = 10;

export function previewSource(url: string, headers: Record<string, string> | undefined, opts: { hls: boolean; iosOrMkvOnly?: boolean }): PreviewSource | null {
  if (desktop) return { kind: "desktop", url, headers };
  // HLS needs hls.js, and addon headers can't be sent by a plain <video>.
  if (opts.hls || (headers && Object.keys(headers).length) || opts.iosOrMkvOnly) return null;
  return { kind: "video", url };
}

