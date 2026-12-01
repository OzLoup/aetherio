/**
 * Keeps the window from being bigger than the monitor it's dragged to (the
 * default 1400 px don't fit a portrait monitor). macOS lets it hang over the
 * edge, and then its green button and dropdowns end up on the other monitor
 * or don't show at all.
 */

/** Bounds that fit `area`, or null when they already do. A window that fits
 * but sits across two monitors is left alone: that's the user's choice. */
export function fitBounds(b, area) {
  if (b.width <= area.width && b.height <= area.height) return null;
  const width = Math.min(b.width, area.width);
  const height = Math.min(b.height, area.height);
  return {
    x: Math.max(area.x, Math.min(b.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(b.y, area.y + area.height - height)),
    width,
    height,
  };
}

export function keepFitting(win, { workArea, delay = 350 }) {
  let timer;
  win.on("move", () => {
    clearTimeout(timer);
    // After the drag, not during it.
    timer = setTimeout(() => {
      if (win.isDestroyed() || win.isFullScreen() || win.isMaximized() || win.isMinimized()) return;
      const next = fitBounds(win.getBounds(), workArea(win));
      if (next) win.setBounds(next);
    }, delay);
  });
  win.on("closed", () => clearTimeout(timer));
}
