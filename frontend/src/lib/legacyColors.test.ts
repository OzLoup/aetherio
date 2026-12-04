import { describe, expect, it } from "vitest";
import { modernColorToRgb } from "./legacyColors";

describe("modernColorToRgb", () => {
  it("converts oklch, oklab and lab", () => {
    expect(modernColorToRgb("oklch(0.6279 0.2577 29.23)")).toBe("rgb(255, 0, 0)");
    expect(modernColorToRgb("oklch(1 0 0)")).toBe("rgb(255, 255, 255)");
    expect(modernColorToRgb("oklch(0 0 0 / 50%)")).toBe("rgba(0, 0, 0, 0.5)");
    expect(modernColorToRgb("oklab(0.6279 0.2249 0.1258)")).toBe("rgb(255, 0, 0)");
    expect(modernColorToRgb("lab(54.29% 80.8 69.89)")).toBe("rgb(255, 0, 0)");
  });

  it("leaves other values alone", () => {
    expect(modernColorToRgb("#fff")).toBeNull();
    expect(modernColorToRgb("oklch(0.5 0.1 var(--h))")).toBeNull();
  });
});
