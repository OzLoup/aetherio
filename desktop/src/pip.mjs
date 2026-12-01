/**
 * Picture in picture: the page (with the video playing) moves to a small
 * frameless window that stays on top, and back. The browser's own PiP shows
 * no subtitles, and a window's title bar can't be taken off once it's open.
 * Moving the view doesn't reload it, so the video just goes on.
 */
const WIDTH = 480;
const HEIGHT = 270;
const MARGIN = 24;

/** Bottom-right corner of the screen's usable area. */
export function pipBounds(area) {
  return { x: area.x + area.width - WIDTH - MARGIN, y: area.y + area.height - HEIGHT - MARGIN, width: WIDTH, height: HEIGHT };
}

/** Make the view fill its window. */
export function fill(win, view) {
  const [width, height] = win.getContentSize();
  view.setBounds({ x: 0, y: 0, width, height });
}

/**
 * `createWindow(options)` opens the floating window, `cursor()` is the mouse
 * position on screen, `onChange(on)` tells the page.
 */
export function createPip(win, view, { createWindow, workArea, cursor, onChange = () => {}, platform = process.platform }) {
  let floating = null; // null = not in picture in picture
  let drag = null;

  function leaveFullScreen() {
    if (!win.isFullScreen()) return Promise.resolve();
    // macOS animates it: hiding the window before it ends leaves an empty space.
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 2000);
      win.once("leave-full-screen", done);
      win.setFullScreen(false);
    });
  }

  async function enter() {
    if (floating) return;
    await leaveFullScreen();
    if (win.isDestroyed()) return;
    const small = createWindow({
      ...pipBounds(workArea(win)),
      minWidth: 320,
      minHeight: 180,
      frame: false,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      show: false,
      title: "AetherIO",
      backgroundColor: "#000000",
    });
    floating = small;
    small.on("resize", () => fill(small, view));
    // Closing it (Cmd+W, Alt+F4) means going back to the normal window.
    small.on("close", (event) => {
      if (floating !== small) return;
      event.preventDefault();
      exit();
    });
    small.setAlwaysOnTop(true, "floating");
    // Over other apps in every desktop (Space), not only this one.
    if (platform === "darwin") small.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
    small.contentView.addChildView(view);
    fill(small, view);
    small.show();
    win.hide();
    view.webContents.focus();
    onChange(true);
  }

  function exit() {
    if (!floating) return;
    const small = floating;
    floating = drag = null;
    if (!win.isDestroyed()) {
      win.contentView.addChildView(view);
      fill(win, view);
      win.show();
      view.webContents.focus();
    }
    small.destroy();
    onChange(false);
  }

  // One change at a time: entering may wait for full screen to end.
  let queue = Promise.resolve();
  return {
    set(on) {
      queue = queue.then(() => (on ? enter() : exit())).catch((err) => console.warn("[pip]", err));
      return queue.then(() => floating !== null);
    },
    exit,
    /** Dragging the video moves the window (there's no title bar to grab). */
    drag(phase) {
      if (!floating) return;
      const at = cursor();
      if (phase === "start") drag = { at, bounds: floating.getBounds() };
      else if (phase === "end") drag = null;
      else if (drag) {
        // With its size: on Windows, moving alone makes it grow on scaled screens.
        floating.setBounds({ ...drag.bounds, x: drag.bounds.x + at.x - drag.at.x, y: drag.bounds.y + at.y - drag.at.y });
      }
    },
    /** Quitting: let the window go. */
    dispose() {
      const small = floating;
      floating = drag = null;
      if (small && !small.isDestroyed()) small.destroy();
    },
  };
}
