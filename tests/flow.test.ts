import { afterEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { bindTestAreas } from "../src/game/flow";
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
  vi.unstubAllGlobals();
});

describe("testing area shortcuts", () => {
  it("are hidden in the initial markup without external font requests", () => {
    expect(html).toMatch(/id="testAreas"[^>]*\shidden/);
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
  });

  it.each([true, false])("only enable depth selection when DEV is %s", (dev) => {
    const areas = { hidden: true };
    const buttons = [new Button(1), new Button(46)];
    const controls = new EventTarget();
    vi.stubGlobal("document", {
      getElementById: (id: string) => id === "testAreas" ? areas : controls,
      querySelectorAll: (selector: string) => selector === ".chip[data-depth]" ? buttons : [],
    });

    bindTestAreas(dev);
    expect(areas.hidden).toBe(!dev);
    if (dev) expect(buttons.map((button) => button.pressed)).toEqual(["true", "false"]);
    buttons[1].dispatchEvent(new Event("click"));
    expect(settings.startDepth).toBe(dev ? 46 : 1);
    expect(newFloor().depth).toBe(dev ? 46 : 1);
    if (dev) expect(buttons.map((button) => button.pressed)).toEqual(["false", "true"]);
  });

  it("reflects a custom starting depth without selecting an unrelated chip", () => {
    settings.startDepth = 5;
    const buttons = [new Button(1), new Button(46)];
    vi.stubGlobal("document", {
      getElementById: () => ({ hidden: true, addEventListener: vi.fn() }),
      querySelectorAll: (selector: string) => selector === ".chip[data-depth]" ? buttons : [],
    });

    bindTestAreas(true);
    expect(buttons.map((button) => button.pressed)).toEqual(["false", "false"]);
    expect(newFloor().depth).toBe(5);
  });
});

describe("run type chips", () => {
  it("do not change the starting depth", () => {
    expect(html).toMatch(/class="chip"[^>]*data-challenge=/);
    // area shortcuts bind only chips that carry a depth, so Free / Daily / Weekly and Copy link leave it alone
    const buttons = [new Button(46)];
    const selectors: string[] = [];
    vi.stubGlobal("document", {
      getElementById: () => ({ hidden: true }),
      querySelectorAll: (selector: string) => { selectors.push(selector); return selector === ".chip[data-depth]" ? buttons : []; },
    });
    bindTestAreas(true);
    expect(selectors).toEqual([".chip[data-depth]"]);
  });
});
