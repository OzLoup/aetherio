import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createPip, pipBounds } from "./pip.mjs";

const area = { x: 0, y: 25, width: 1440, height: 875 };

class FakeWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    Object.assign(this, { options, bounds: options, visible: false, destroyed: false, fullScreen: false, top: false });
    this.contentView = { addChildView: (v) => { v.parent = this; } };
  }
  getContentSize() { return [this.bounds.width, this.bounds.height]; }
  getBounds() { return this.bounds; }
  setBounds(b) { this.bounds = b; }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  isFullScreen() { return this.fullScreen; }
  setFullScreen(v) { setImmediate(() => { this.fullScreen = v; this.emit("leave-full-screen"); }); }
  setAlwaysOnTop(v) { this.top = v; }
  setVisibleOnAllWorkspaces() {}
}

function setup() {
  const win = new FakeWindow({ x: 10, y: 20, width: 1400, height: 900 });
  win.show();
  const view = { parent: win, setBounds(b) { this.bounds = b; }, webContents: { focus() {} } };
  const changes = [];
  const opened = [];
  const mouse = { x: 0, y: 0 };
  const pip = createPip(win, view, {
    createWindow: (o) => { const w = new FakeWindow(o); opened.push(w); return w; },
    workArea: () => area,
    cursor: () => ({ ...mouse }),
    onChange: (on) => changes.push(on),
  });
  return { win, view, changes, opened, mouse, pip };
}

test("moves the page to a frameless window on top, and back", async () => {
  const { win, view, changes, opened, pip } = setup();
  assert.equal(await pip.set(true), true);
  assert.equal(await pip.set(true), true); // again: not a second window
  assert.equal(opened.length, 1);
  const [small] = opened;
  assert.equal(small.options.frame, false);
  assert.deepEqual([view.parent, small.top, small.visible, win.visible], [small, true, true, false]);
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 480, height: 270 });
  assert.equal(await pip.set(false), false);
  assert.deepEqual([view.parent, win.visible, small.destroyed], [win, true, true]);
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1400, height: 900 });
  assert.deepEqual(changes, [true, false]);
});

test("leaves full screen first", async () => {
  const { win, opened, pip } = setup();
  win.fullScreen = true;
  await pip.set(true);
  assert.equal(win.fullScreen, false);
  assert.equal(opened.length, 1);
});

test("turning off while still entering ends off", async () => {
  const { win, view, pip } = setup();
  win.fullScreen = true;
  void pip.set(true);
  assert.equal(await pip.set(false), false);
  assert.equal(view.parent, win);
});

test("closing the floating window goes back instead", async () => {
  const { win, view, changes, opened, pip } = setup();
  await pip.set(true);
  let prevented = false;
  opened[0].emit("close", { preventDefault: () => { prevented = true; } });
  assert.deepEqual([prevented, view.parent, win.visible, changes.at(-1)], [true, win, true, false]);
});

test("dragging moves it and keeps its size", async () => {
  const { opened, mouse, pip } = setup();
  await pip.set(true);
  const from = pipBounds(area);
  pip.drag("move"); // no start: ignored
  assert.deepEqual({ x: opened[0].bounds.x, y: opened[0].bounds.y }, { x: from.x, y: from.y });
  pip.drag("start");
  Object.assign(mouse, { x: -100, y: -40 });
  pip.drag("move");
  assert.deepEqual(opened[0].bounds, { ...opened[0].options, x: from.x - 100, y: from.y - 40 });
  pip.drag("end");
  Object.assign(mouse, { x: 5, y: 5 });
  pip.drag("move");
  assert.equal(opened[0].bounds.x, from.x - 100);
});
