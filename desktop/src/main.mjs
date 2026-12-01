import { app, BaseWindow, ipcMain, net, protocol, screen, shell, WebContentsView } from "electron";
import { appendFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ffprobe from "@ffprobe-installer/ffprobe";
import ffmpegStatic from "ffmpeg-static";
import { startCasting } from "./cast.mjs";
import { keepFitting } from "./fit.mjs";
import { startMediaServer } from "./media-server.mjs";
import { createPip, fill } from "./pip.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// Installed app: keep a log (~/Library/Logs/AetherIO/main.log) to diagnose
// casting/network issues — there's no terminal to read it from.
if (app.isPackaged) {
  const dir = app.getPath("logs");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "main.log");
  for (const level of ["info", "warn", "error", "log"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      try {
        const text = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
        appendFileSync(file, `${new Date().toISOString()} [${level}] ${text}\n`);
      } catch {
        // logging must never break the app
      }
    };
  }
}
// Binaries can't run from inside the asar archive; the build unpacks them.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

// The packaged UI is served from app://ui/ (a "standard" scheme, so the
// SPA's client-side routes and fetch() behave like on a website).
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const DEV_URL = process.env.DEV_URL ?? "http://localhost:5173";
const SCHEME = "aetherio";
let media;
let caster;
/** What's being cast: replayed on seek when the Mac re-packages it. */
let castSession = null;
let mainWindow = null;
/** The page. It lives in a view so it can move to the floating window. */
let mainView = null;
/** Send to the page, if there is one. */
const toPage = (...args) => mainView?.webContents.send(...args);
let pip = null;
let pendingAuth = null;

// aetherio:// links come back from the system browser after Google login.
if (process.defaultApp) {
  // Dev (`electron .`): register this Electron binary + our app folder.
  app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(SCHEME);
}

/** aetherio://auth/callback#token=… → hand the token (or error) to the UI. */
function handleDeepLink(url) {
  if (!url?.startsWith(`${SCHEME}://`)) return;
  const fragment = new URLSearchParams(url.split("#")[1] ?? "");
  const payload = { token: fragment.get("token"), error: fragment.get("error") };
  if (mainWindow) {
    toPage("desktop:auth", payload);
    pip?.exit(); // the main window is hidden while floating
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } else {
    pendingAuth = payload;
  }
}

// macOS delivers the link as an event (also when it launches the app).
app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

// Windows/Linux deliver it as an argument to a second instance.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    handleDeepLink(argv.find((a) => a.startsWith(`${SCHEME}://`)));
  });
}

function serveUi() {
  const uiDir = path.join(here, "..", "ui");
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    let file = path.normalize(path.join(uiDir, decodeURIComponent(pathname)));
    // Inside ui/ only (a bare prefix check would also let "ui-other/" through).
    if (file !== uiDir && !file.startsWith(uiDir + path.sep)) return new Response("Forbidden", { status: 403 });
    // Unknown paths are client-side routes: hand them the SPA.
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(uiDir, "index.html");
    return net.fetch(pathToFileURL(file).toString());
  });
}

function isAppUrl(url) {
  if (app.isPackaged) return url.startsWith("app://ui/");
  try {
    return new URL(url).origin === new URL(DEV_URL).origin;
  } catch {
    return false;
  }
}

function createWindow() {
  const win = (mainWindow = new BaseWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#15141c",
    title: "AetherIO",
  }));
  const view = (mainView = new WebContentsView({
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  }));
  view.setBackgroundColor("#15141c");
  win.contentView.addChildView(view);
  fill(win, view);
  // While floating, the view belongs to the other window.
  win.on("resize", () => win.contentView.children.includes(view) && fill(win, view));
  win.on("focus", () => win.contentView.children.includes(view) && view.webContents.focus());
  const workArea = (w) => screen.getDisplayMatching(w.getBounds()).workArea;
  pip = createPip(win, view, {
    createWindow: (options) => new BaseWindow(options),
    workArea,
    cursor: () => screen.getCursorScreenPoint(),
    onChange: (on) => !view.webContents.isDestroyed() && view.webContents.send("desktop:pip", on),
  });
  keepFitting(win, { workArea });
  win.on("closed", () => {
    // A view doesn't close with its window: without this the page (and the
    // video it's downloading) would stay alive.
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (mainWindow === win) mainWindow = mainView = pip = null;
  });
  // Reloading: the new page doesn't know it was floating. Not on "loaded",
  // which can arrive late and close a floating window just opened.
  view.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) pip?.exit();
  });
  view.webContents.on("did-finish-load", () => {
    if (pendingAuth) {
      view.webContents.send("desktop:auth", pendingAuth);
      pendingAuth = null;
    }
  });
  // Links meant for a new tab (Real-Debrid, addon config pages, YouTube)
  // open in the user's browser, not inside the app.
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  // The window only ever shows the app: any other page (a link that would
  // navigate away) goes to the browser. Otherwise that page would get the
  // app's bridge (local video server, casting).
  view.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  view.webContents.loadURL(app.isPackaged ? "app://ui/" : DEV_URL);
}

app.whenReady().then(async () => {
  media = await startMediaServer({
    ffmpegPath: unpacked(ffmpegStatic),
    ffprobePath: unpacked(ffprobe.path),
  });
  console.info("[desktop] media server on", media.base);
  // Opens a link in the user's browser (Google login can't run inside an
  // embedded browser window). Only web links.
  ipcMain.handle("desktop:open-external", (_event, url) => {
    if (typeof url === "string" && /^https?:\/\//.test(url)) return shell.openExternal(url);
  });
  // macOS → Privacy & Security → Local Network (where casting is allowed).
  ipcMain.handle("desktop:open-local-network-settings", () =>
    shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork"),
  );
  ipcMain.handle("desktop:pip", (_event, on) => pip?.set(on === true) ?? false);
  ipcMain.on("desktop:pip-drag", (_event, phase) => pip?.drag(phase));
  ipcMain.on("desktop:info", (event) => {
    event.returnValue = {
      mediaBase: media.base,
      mediaToken: media.token,
      platform: process.platform,
      version: app.getVersion(),
    };
  });
  // --- casting (Chromecast / DLNA), driven by the UI over IPC ---
  caster = startCasting({
    onDevices: (devices) => toPage("cast:devices", devices),
    onStatus: (status) =>
      toPage("cast:status", {
        ...status,
        // Re-packaged streams start at the seek point: report file time.
        currentTime: status.currentTime + (castSession?.offset ?? 0),
        duration: castSession?.media.duration ?? status.duration,
      }),
  });
  caster.refresh();

  /** Start (or restart at `start`) the cast described by the UI. */
  async function castPlay(deviceId, m, start) {
    const device = caster.list().find((d) => d.id === deviceId);
    if (!device) throw new Error("Ese dispositivo ya no está disponible");
    if (m.direct) {
      // The TV fetches the original link itself (simple MP4/AAC).
      const subs = m.vtt ? media.registerCast({ url: m.url, vtt: m.vtt }) : null;
      castSession = { deviceId, media: m, offset: 0 };
      return caster.play(deviceId, { url: m.url, title: m.title, type: m.contentType, startTime: start, subtitlesUrl: subs?.subtitlesUrl });
    }
    // The Mac re-packages it (MKV, AC3/DTS, chosen audio track, headers) and
    // the TV reads it over the LAN. Copied video starts on a keyframe.
    const offset = m.videoMode === "h264" ? start : await media.seekpoint(m.url, m.headers, start);
    const reg = media.registerCast({
      url: m.url,
      headers: m.headers,
      audio: m.audio ?? 0,
      start: offset,
      videoMode: m.videoMode ?? "copy",
      videoCodec: m.videoCodec,
      format: device.kind === "dlna" ? "mpegts" : "mp4",
      vtt: m.vtt,
    });
    castSession = { deviceId, media: m, offset };
    return caster.play(deviceId, { url: reg.url, title: m.title, type: reg.contentType, startTime: 0, subtitlesUrl: reg.subtitlesUrl });
  }

  ipcMain.handle("cast:list", () => caster.list());
  ipcMain.handle("cast:refresh", () => caster.refresh());
  ipcMain.handle("cast:play", (_e, deviceId, m) => castPlay(deviceId, m, m.start ?? 0));
  ipcMain.handle("cast:pause", () => caster.pause());
  ipcMain.handle("cast:resume", () => caster.resume());
  ipcMain.handle("cast:seek", async (_e, t) => {
    if (!castSession) return;
    if (castSession.media.direct) return caster.seek(t);
    return castPlay(castSession.deviceId, castSession.media, t);
  });
  ipcMain.handle("cast:stop", async () => {
    castSession = null;
    media.clearCasts();
    await caster.stop();
  });

  if (app.isPackaged) serveUi();
  createWindow();
  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });
});

// Window closed: stop everything that's reading a source right away, so
// services that count open sessions (e.g. Primer Latino) free it. On macOS
// the app stays in the Dock, so the local server keeps running for when
// the window opens again.
app.on("window-all-closed", () => {
  castSession = null;
  caster?.stop().catch(() => {});
  media?.stopAll();
  if (process.platform !== "darwin") app.quit();
});

// The floating window turns "close" into "go back": not when quitting.
app.on("before-quit", () => pip?.dispose());

app.on("will-quit", () => {
  caster?.destroy();
  media?.close();
});
