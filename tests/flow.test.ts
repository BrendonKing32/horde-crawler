import { afterEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { bindScreens } from "../src/game/flow";
import { newFloor, settings } from "../src/game/state";

class Button extends EventTarget {
  dataset: { depth: string };
  pressed = "";

  constructor(depth: number) {
    super();
    this.dataset = { depth: String(depth) };
  }

  setAttribute(_name: string, value: string) { this.pressed = value; }
}

afterEach(() => {
  settings.startDepth = 1;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("testing area shortcuts", () => {
  it("are hidden in the initial markup without external font requests", () => {
    expect(html).toMatch(/id="testAreas"[^>]*\shidden/);
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
  });

  it.each([true, false])("only enable depth selection when DEV is %s", (dev) => {
    vi.stubEnv("DEV", dev);
    const areas = { hidden: true };
    const buttons = [new Button(1), new Button(46)];
    const controls = new EventTarget();
    vi.stubGlobal("document", {
      getElementById: (id: string) => id === "testAreas" ? areas : controls,
      querySelectorAll: (selector: string) => selector === ".chip" ? buttons : [],
    });

    bindScreens();
    expect(areas.hidden).toBe(!dev);
    if (dev) expect(buttons.map((button) => button.pressed)).toEqual(["true", "false"]);
    buttons[1].dispatchEvent(new Event("click"));
    expect(settings.startDepth).toBe(dev ? 46 : 1);
    expect(newFloor().depth).toBe(dev ? 46 : 1);
    if (dev) expect(buttons.map((button) => button.pressed)).toEqual(["false", "true"]);
  });

  it("reflects a custom starting depth without selecting an unrelated chip", () => {
    vi.stubEnv("DEV", true);
    settings.startDepth = 5;
    const buttons = [new Button(1), new Button(46)];
    vi.stubGlobal("document", {
      getElementById: () => ({ hidden: true, addEventListener: vi.fn() }),
      querySelectorAll: (selector: string) => selector === ".chip" ? buttons : [],
    });

    bindScreens();
    expect(buttons.map((button) => button.pressed)).toEqual(["false", "false"]);
    expect(newFloor().depth).toBe(5);
  });
});
