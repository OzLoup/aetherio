import assert from "node:assert/strict";
import test from "node:test";
import { fitBounds } from "./fit.mjs";

const portrait = { x: 3440, y: 114, width: 1080, height: 1890 };

test("a window wider than the monitor is brought inside it", () => {
  const inside = { x: 3440, y: 174, width: 1080, height: 900 };
  assert.deepEqual(fitBounds({ x: 3120, y: 174, width: 1400, height: 900 }, portrait), inside);
  assert.deepEqual(fitBounds({ x: 3500, y: 174, width: 1400, height: 900 }, portrait), inside);
});

test("a window that fits is left where it is", () => {
  assert.equal(fitBounds({ x: 3000, y: 174, width: 1000, height: 900 }, portrait), null);
});
