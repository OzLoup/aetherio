/**
 * Old WebViews (TV boxes: Chrome < 111) don't know oklch()/lab(). The theme
 * colors are CSS variables written in oklch (with the profile's hue in
 * --accent-h), so there every background, button, border and focus ring
 * came out transparent or white. Here, only on those browsers, the
 * variables are worked out to rgb() and set on <html>, again whenever the
 * theme (class) or the profile color (data-accent) changes.
 */

type Rgb = [number, number, number];

const MODERN = /\b(oklch|oklab|lab|lch)\(/i;

function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

function linearToSrgb(c: number) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function toRgbString([r, g, b]: Rgb, alpha: number) {
  const [R, G, B] = [r, g, b].map((c) => Math.round(clamp01(linearToSrgb(c)) * 255));
  return alpha < 1 ? `rgba(${R}, ${G}, ${B}, ${+alpha.toFixed(3)})` : `rgb(${R}, ${G}, ${B})`;
}

/** OKLab → linear sRGB (Björn Ottosson's matrices). */
function oklabToLinear(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** CIE Lab (D50, as CSS lab()) → linear sRGB. */
function labToLinear(L: number, a: number, b: number): Rgb {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const e = 216 / 24389;
  const k = 24389 / 27;
  const f = (t: number) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  const X = f(fx) * 0.3457 / 0.3585;
  const Y = L > k * e ? fy ** 3 : L / k;
  const Z = f(fz) * (1 - 0.3457 - 0.3585) / 0.3585;
  // D50 → linear sRGB (D65), Bradford-adapted.
  return [
    3.1341359569958707 * X - 1.6173863321612538 * Y - 0.4906619460083532 * Z,
    -0.978795502912089 * X + 1.916254567259524 * Y + 0.03344273116131949 * Z,
    0.07195537988411677 * X - 0.2289768264158322 * Y + 1.405386058324125 * Z,
  ];
}

function num(token: string, percentOf = 1) {
  return token.endsWith("%") ? (parseFloat(token) / 100) * percentOf : parseFloat(token);
}

/** "oklch(0.58 0.2 251 / 50%)" (and oklab/lab/lch) → "rgba(…)"; null if not one. */
export function modernColorToRgb(value: string): string | null {
  const m = value.trim().match(/^(oklch|oklab|lab|lch)\(\s*([^)]*)\)$/i);
  if (!m) return null;
  const [main, alphaPart] = m[2].split("/");
  const parts = main.trim().split(/[\s,]+/).map((p) => (p === "none" ? "0" : p));
  if (parts.length < 3 || parts.some((p) => Number.isNaN(parseFloat(p)))) return null;
  const alpha = alphaPart ? clamp01(num(alphaPart.trim())) : 1;
  const fn = m[1].toLowerCase();
  let rgb: Rgb;
  if (fn === "oklch" || fn === "oklab") {
    const L = num(parts[0]);
    let a: number;
    let b: number;
    if (fn === "oklch") {
      const C = num(parts[1], 0.4);
      const h = (parseFloat(parts[2]) * Math.PI) / 180;
      a = C * Math.cos(h);
      b = C * Math.sin(h);
    } else {
      a = num(parts[1], 0.4);
      b = num(parts[2], 0.4);
    }
    rgb = oklabToLinear(L, a, b);
  } else {
    const L = num(parts[0], 100);
    let a: number;
    let b: number;
    if (fn === "lch") {
      const C = num(parts[1], 150);
      const h = (parseFloat(parts[2]) * Math.PI) / 180;
      a = C * Math.cos(h);
      b = C * Math.sin(h);
    } else {
      a = num(parts[1], 125);
      b = num(parts[2], 125);
    }
    rgb = labToLinear(L, a, b);
  }
  return toRgbString(rgb, alpha);
}

/** Every custom property some stylesheet sets to a modern color. */
function themeVariables() {
  const names = new Set<string>();
  const walk = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        for (const name of rule.style) {
          if (name.startsWith("--") && MODERN.test(rule.style.getPropertyValue(name))) names.add(name);
        }
      }
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner) walk(inner);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch {
      // another origin's sheet
    }
  }
  return [...names];
}

let applied: string[] = [];

function apply() {
  const root = document.documentElement;
  for (const name of applied) root.style.removeProperty(name);
  applied = [];
  const computed = getComputedStyle(root);
  for (const name of themeVariables()) {
    const rgb = modernColorToRgb(computed.getPropertyValue(name));
    if (rgb) {
      root.style.setProperty(name, rgb);
      applied.push(name);
    }
  }
}

export function installLegacyColors() {
  if (typeof CSS === "undefined" || CSS.supports("color", "oklch(0.5 0.1 200)")) return;
  apply();
  // Theme (class "dark") and profile color (data-accent) live on <html>;
  // style sheets can arrive later (lazy pages).
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });
  new MutationObserver(apply).observe(document.head, { childList: true });
}
