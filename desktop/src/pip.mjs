/**
 * Picture in picture: the whole window becomes a small one that stays on
 * top, instead of the browser's own PiP, which shows no subtitles.
 */
const WIDTH = 480;
const HEIGHT = 270;
const MARGIN = 24;

/** Bottom-right corner of the screen's usable area. */
export function pipBounds(area) {
  return { x: area.x + area.width - WIDTH - MARGIN, y: area.y + area.height - HEIGHT - MARGIN, width: WIDTH, height: HEIGHT };
}

export function createPip(win, { workArea, platform = process.platform, minimum = [900, 600] }) {
  // What to go back to; null = not in picture in picture.
  let saved = null;

  function leaveFullScreen() {
    if (!win.isFullScreen()) return Promise.resolve();
    // macOS animates it: resizing before it ends is ignored.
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
    await leaveFullScreen();
    if (saved || win.isDestroyed()) return;
    saved = { bounds: win.getNormalBounds(), maximized: win.isMaximized() };
    if (saved.maximized) win.unmaximize();
    win.setMinimumSize(320, 180);
    win.setFullScreenable(false);
    win.setBounds(pipBounds(workArea(win)));
    win.setAlwaysOnTop(true, "floating");
    // Over other apps in every desktop (Space), not only this one.
    if (platform === "darwin") win.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
  }

  function exit() {
    if (!saved || win.isDestroyed()) return;
    const { bounds, maximized } = saved;
    saved = null;
    if (platform === "darwin") win.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: true });
    win.setAlwaysOnTop(false);
    win.setFullScreenable(true);
    win.setMinimumSize(...minimum);
    win.setBounds(bounds);
    if (maximized) win.maximize();
  }

  // One change at a time: entering may wait for full screen to end.
  let queue = Promise.resolve();
  return {
    set(on) {
      queue = queue.then(() => (on ? enter() : exit())).catch((err) => console.warn("[pip]", err));
      return queue.then(() => saved !== null);
    },
    exit,
  };
}
