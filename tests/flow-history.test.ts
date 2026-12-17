import { afterEach, describe, expect, it, vi } from "vitest";
import { endRun, nextFloor } from "../src/game/flow";
import { newFloor, settings } from "../src/game/state";
import { loadRuns } from "../src/game/storage";

vi.mock("../src/game/input", () => ({ releaseTouch: vi.fn(), releaseInput: vi.fn(), input: { keys: new Set() } }));
vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn() }));

afterEach(() => {
  settings.cls = "warden";
  settings.startDepth = 1;
  vi.unstubAllGlobals();
});

describe("completed run snapshots", () => {
  it.each([[false, "death"], [true, "victory"]] as const)("saves the %s end path once, with carried stats", (won, reason) => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    const elements = new Map<string, { textContent: string; hidden: boolean; focus: () => void }>();
    vi.stubGlobal("document", { getElementById: (id: string) => {
      if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false, focus: () => {} });
      return elements.get(id);
    } });
    settings.cls = "ranger";
    const world = newFloor();
    world.state = "play";
    world.p.score = 123;
    world.time = 62.5;
    world.kills = 7;
    world.smashed = 3;
    world.p.level = 4;
    world.p.ups.rate = 2;
    nextFloor();
    endRun(won);
    endRun(won);
    expect(loadRuns().runs.history).toEqual([{
      endedAt: expect.any(Number), score: 223, floor: 2, time: 62.5, kills: 7,
      spawners: 3, level: 4, cls: "ranger", upgrades: { rate: 2 }, reason,
    }]);
    expect(elements.get("rScore")?.textContent).toBe("223");
    expect(elements.get("rTime")?.textContent).toBe("1:02");
    expect(elements.get("saveNotice")?.hidden).toBe(true);
  });
});
