import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hurt, killEnemy, usePotion } from "../src/game/actions";
import { T } from "../src/game/constants";
import { endRun, nextFloor, startRun } from "../src/game/flow";
import { input } from "../src/game/input";
import { forgetTips, say, tickNarrator, tipSeen, tutorial } from "../src/game/narrator";
import { S, settings } from "../src/game/state";
import { update } from "../src/game/update";

const elements = new Map<string, { textContent: string; hidden: boolean; classList: { add: () => void; remove: () => void }; focus: () => void }>();

beforeEach(() => {
  elements.clear();
  vi.stubGlobal("document", {
    getElementById: (id: string) => {
      if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false, classList: { add() {}, remove() {} }, focus() {} });
      return elements.get(id);
    },
  });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  settings.startDepth = 1;
  forgetTips();
});

afterEach(() => {
  input.keys.clear();
  settings.startDepth = 1;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("progressive guidance", () => {
  it("queues first encounters without action narration replacing them, and carries them across floors", () => {
    startRun();
    expect(elements.get("tutorial")?.textContent).toContain("Move");
    tutorial("gate", "Gate guidance");
    tutorial("gate", "Duplicate");
    say("Action feedback");
    expect(elements.get("tutorial")?.textContent).toContain("Move");
    tickNarrator(5);
    expect(elements.get("tutorial")?.textContent).toBe("Gate guidance");
    nextFloor();
    tutorial("gate", "Duplicate on another floor");
    expect(S.feedback.tipQueue).toEqual(["Gate guidance"]);
    tickNarrator(5);
    expect(elements.get("tutorial")?.hidden).toBe(true);
    startRun();
    expect(elements.get("tutorial")?.hidden).toBe(true);
    expect(S.feedback.tipQueue).toEqual([]);
  });

  it("only shows tips on the first run until they are forgotten", () => {
    startRun();
    expect(elements.get("tutorial")?.textContent).toContain("Move");
    endRun(false);
    startRun();
    expect(elements.get("tutorial")?.hidden).toBe(true);
    expect(tipSeen("move")).toBe(true);
    forgetTips();
    startRun();
    expect(elements.get("tutorial")?.textContent).toContain("Move");
  });

  it("introduces nearby mechanics and critical health without pausing play", () => {
    startRun();
    const p = S.p, x = p.x, y = p.y;
    S.grid = Array.from({ length: S.rows }, () => Array<string>(S.cols).fill("."));
    S.genAt.clear(); S.coffinAt.clear(); S.gens = []; S.traps = []; S.pools.clear();
    S.coffins = [{ x: x + 2 * T, y, tx: 0, ty: 0, hp: 3, alive: true, hit: 0 }];
    S.levers = [{ x: x + 2 * T, y, id: 0, on: false }];
    S.pickups = (["F", "K", "O"] as const).map((type, i) => ({ type, x: x + (i + 2) * T, y, alive: true }));
    S.enemies = [{ type: "reaper", x: x + 9 * T, y, r: 12, hp: Infinity, speed: 0, cd: 10, side: 1, dead: false }];
    S.exit = null;
    p.hp = 100;
    input.keys.add("d");
    update(0);
    expect(S.state).toBe("play");
    for (const key of ["move", "fire", "gate", "coffin", "food", "key", "potion", "reaper"]) expect(tipSeen(key), key).toBe(true);
    expect(elements.get("say")?.textContent).toContain("Critical health");
  });

  it("warns before a champion floor and reports meaningful actions at run end", () => {
    settings.startDepth = 4;
    startRun();
    nextFloor();
    expect(S.depth).toBe(5);
    expect(tipSeen("boss")).toBe(true);
    const p = S.p;
    S.coffins = []; S.gens = [];
    S.enemies = [
      { type: "reaper", x: p.x, y: p.y, r: 12, hp: Infinity, speed: 0, cd: 0, side: 1, dead: false },
      { type: "boss", x: p.x + 1000, y: p.y, r: 17, hp: 1, speed: 0, cd: 0, side: 1, dead: false },
    ];
    usePotion();
    killEnemy(S.enemies[1]);
    S.feedback.food = 2; S.feedback.foodLost = 1; S.feedback.keys = 1; S.feedback.gates = 1;
    endRun(true);
    expect(S.state).toBe("over");
    expect(elements.get("rRecap")?.textContent).toBe("Opened 1 gate and found 1 key. Ate 2 food and shot 1; used 1 potion, stopped 1 reaper, and defeated 1 champion.");
    expect(elements.get("tutorial")?.hidden).toBe(true);
  });

  it("counts actual food, key and lever interactions once across transitions", () => {
    startRun();
    const p = S.p, x = p.x, y = p.y;
    S.grid = Array.from({ length: S.rows }, () => Array<string>(S.cols).fill("."));
    S.genAt.clear(); S.coffinAt.clear(); S.gens = []; S.coffins = []; S.traps = [];
    S.pools.clear(); S.enemies = []; S.exit = null;
    S.levers = [{ x, y, id: 0, on: false }];
    S.pickups = [
      { type: "F", x, y, alive: true },
      { type: "K", x, y, alive: true },
      { type: "F", x: x + 2 * T, y, alive: true },
    ];
    S.shots = [{ x: x + 2 * T, y, vx: 0, vy: 0, life: 1, dmg: 1, pierce: 0, hits: new Set() }];
    update(0);
    update(0);
    expect(S.feedback).toMatchObject({ food: 1, foodLost: 1, keys: 1, gates: 1 });
    nextFloor();
    expect(S.feedback).toMatchObject({ food: 1, foodLost: 1, keys: 1, gates: 1 });
  });

  it("merges hits close together into one damage label and only labels notable kills", () => {
    startRun();
    const p = S.p;
    p.dashT = 0; p.guardT = 0; p.st.armor = 1;
    S.pops = [];
    hurt(10); hurt(5);
    expect(S.pops.map((q) => q.text)).toEqual(["-15 health"]);
    S.enemies = Array.from({ length: 5 }, () => ({ type: "grunt" as const, x: p.x, y: p.y, r: 12, hp: 1, speed: 0, cd: 10, side: 1, dead: false }));
    S.enemies.push({ type: "reaper", x: p.x, y: p.y, r: 12, hp: Infinity, speed: 0, cd: 10, side: 1, dead: false });
    S.enemies.forEach(killEnemy);
    expect(S.pops.map((q) => q.text)).toEqual(["-15 health", "reaper defeated +250"]);
  });
});
