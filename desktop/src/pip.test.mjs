import assert from "node:assert/strict";
import test from "node:test";
import { createPip, pipBounds } from "./pip.mjs";

const area = { x: 0, y: 25, width: 1440, height: 875 };

function fakeWindow({ maximized = false, fullScreen = false } = {}) {
  const normal = { x: 10, y: 20, width: 1400, height: 900 };
  const w = { bounds: normal, top: false, min: [900, 600], maximized, fullScreen, listeners: {} };
  return Object.assign(w, {
    isDestroyed: () => false,
    isFullScreen: () => w.fullScreen,
    setFullScreen: (v) => setImmediate(() => { w.fullScreen = v; w.listeners["leave-full-screen"]?.(); }),
    once: (e, f) => { w.listeners[e] = f; },
    getNormalBounds: () => w.bounds,
    isMaximized: () => w.maximized,
    maximize: () => { w.maximized = true; },
    unmaximize: () => { w.maximized = false; },
    setMinimumSize: (...m) => { w.min = m; },
    setFullScreenable: () => {},
    setBounds: (b) => { w.bounds = b; },
    setAlwaysOnTop: (v) => { w.top = v; },
    setVisibleOnAllWorkspaces: () => {},
  });
}

test("goes to the corner on top and comes back as it was", async () => {
  const w = fakeWindow({ maximized: true });
  const before = w.bounds;
  const pip = createPip(w, { workArea: () => area });
  assert.equal(await pip.set(true), true);
  assert.deepEqual(w.bounds, pipBounds(area));
  assert.equal(w.top, true);
  assert.equal(w.maximized, false);
  assert.equal(await pip.set(true), true); // again: must not forget the original size
  assert.equal(await pip.set(false), false);
  assert.deepEqual(w.bounds, before);
  assert.deepEqual([w.top, w.maximized, w.min], [false, true, [900, 600]]);
});

test("leaves full screen first", async () => {
  const w = fakeWindow({ fullScreen: true });
  const pip = createPip(w, { workArea: () => area });
  await pip.set(true);
  assert.equal(w.fullScreen, false);
  assert.deepEqual(w.bounds, pipBounds(area));
});

test("turning off while still entering ends off", async () => {
  const w = fakeWindow({ fullScreen: true });
  const pip = createPip(w, { workArea: () => area });
  void pip.set(true);
  assert.equal(await pip.set(false), false);
  assert.equal(w.top, false);
});
