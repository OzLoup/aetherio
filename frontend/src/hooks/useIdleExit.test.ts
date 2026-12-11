import { describe, expect, it } from "vitest";
import { IDLE_PLAYING_MS, IDLE_STOPPED_MS, idleAction } from "./useIdleExit";

describe("idleAction", () => {
  it("leaves a stopped player after the idle time", () => {
    expect(idleAction(IDLE_STOPPED_MS - 1, true)).toBe("none");
    expect(idleAction(IDLE_STOPPED_MS, true)).toBe("exit");
  });
  it("asks only after hours of playing untouched", () => {
    expect(idleAction(IDLE_STOPPED_MS * 2, false)).toBe("none");
    expect(idleAction(IDLE_PLAYING_MS, false)).toBe("ask");
  });
});
