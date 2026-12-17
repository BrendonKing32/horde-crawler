import { readFileSync } from "node:fs";
import axe from "axe-core";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { usePotion } from "../src/game/actions";
import { gameSettings } from "../src/game/settings";
import { newFloor } from "../src/game/state";

// read from disk: Vitest's CSS handling turns a `?raw` stylesheet import into an empty string
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn() }));

const OVERLAYS = ["ovStart", "ovPause", "ovLvl", "ovBoss", "ovEnd", "ovHistory", "ovAch"];

/** Run axe on the page with exactly one overlay showing. jsdom can't lay out or paint, so colour contrast is checked separately below. */
async function audit(overlay: string) {
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
  const doc = dom.window.document;
  // jsdom has no canvas backend; axe only probes it, so answer "no context" instead of logging an error
  dom.window.HTMLCanvasElement.prototype.getContext = (() => null) as never;
  for (const id of OVERLAYS) {
    const el = doc.getElementById(id)!;
    if (id === overlay) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
  }
  dom.window.eval(axe.source);
  const run = (dom.window as unknown as { axe: typeof axe }).axe.run;
  const result = await run(doc, { rules: { "color-contrast": { enabled: false } } });
  dom.window.close();
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

describe("accessibility checks", () => {
  it.each(OVERLAYS)("%s has no axe violations", async (overlay) => {
    expect(await audit(overlay)).toEqual([]);
  }, 20000);
});

/** WCAG relative-luminance contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));

describe("colour contrast", () => {
  const base = vars(css.match(/:root\{([^}]*)\}/g)!.find((b) => b.includes("--ink"))!);
  const high = { ...base, ...vars(css.match(/:root\.high-contrast\{([^}]*)\}/)![1]) };

  it.each([["default", base], ["high contrast", high]] as const)("%s text meets WCAG AA on every panel", (_name, v) => {
    for (const fg of ["ink", "dim"]) for (const bg of ["void", "stone", "stone-2"])
      expect(contrast(v[fg], v[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("high contrast raises secondary text and borders", () => {
    expect(contrast(high.dim, high.stone)).toBeGreaterThan(contrast(base.dim, base.stone));
    expect(contrast(high.edge, high.stone)).toBeGreaterThanOrEqual(3);
  });
});

describe("effect and text options", () => {
  afterEach(() => { gameSettings.reduceFlashing = false; gameSettings.reducedEffects = false; });

  it("a potion flashes the screen only when flashing and motion are allowed", () => {
    for (const [flashing, motion, expected] of [[false, false, 0.45], [true, false, 0], [false, true, 0]] as const) {
      gameSettings.reduceFlashing = flashing;
      gameSettings.reducedEffects = motion;
      const s = newFloor();
      usePotion();
      expect(s.flash).toBe(expected);
    }
  });

  it("every interface font size follows the text-size setting", () => {
    expect(css).not.toMatch(/font-size:\s*\d+(\.\d+)?px/);
    expect(css).toMatch(/--ts-user:1; --ts:var\(--ts-user\)/);
  });
});
