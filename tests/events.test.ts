import { afterEach, describe, expect, it, vi } from "vitest";
import { T } from "../src/game/constants";
import { EVENT_COST, updateEvent } from "../src/game/floor-events";
import { input } from "../src/game/input";
import { newFloor, settings } from "../src/game/state";
import { update } from "../src/game/update";
import { EVENTS, EVENT_CHARS, EVENT_KINDS, EVENT_MIN_DIST, placeEvent, type EventKind } from "../src/gen/events";
import { areaOf, buildFloor, generate, type FloorMap } from "../src/gen/generator";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn(), tipSeen: vi.fn() }));

afterEach(() => { settings.seed = null; settings.startDepth = 1; input.keys.clear(); vi.restoreAllMocks(); });

/** What buildFloor produced before events existed: the first attempt that passes. */
function baseFloor(seed: number, depth: number): FloorMap {
  for (let k = 0; k < 150; k++) { const m = generate(seed + k * 101, depth, areaOf(depth)); if (m) return m; }
  throw new Error("no floor");
}

const events = (m: string[]) => m.flatMap((row, y) => [...row].flatMap((c, x) => (EVENT_CHARS.includes(c) ? [{ c, x, y }] : [])));

/** Walking distance from start, treating doors, gates, life-force doors, hidden passages and solids as closed. */
function walk(m: string[]) {
  const W = m[0].length, D = new Map<number, number>();
  const sy = m.findIndex((r) => r.includes("P")), sx = m[sy].indexOf("P"), q: [number, number][] = [[sx, sy]];
  D.set(sy * W + sx, 0);
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, c = m[ny]?.[nx];
      if (!c || "#tGLSHQDabcW".includes(c) || D.has(ny * W + nx)) continue;
      D.set(ny * W + nx, D.get(y * W + x)! + 1); q.push([nx, ny]);
    }
  }
  return (x: number, y: number) => D.get(y * W + x);
}

describe("floor event placement", () => {
  it("leaves the base layout of every seed unchanged", () => {
    for (let s = 0; s < 60; s++) {
      const depth = 1 + (s % 50), seed = s * 7919 + depth;
      const withEvent = buildFloor(seed, depth).map((row) => row.replace(/[&+%]/g, "."));
      expect(withEvent, `seed ${seed}`).toEqual([...baseFloor(seed, depth)]);
    }
  });

  it("places at most one event, on open floor reachable before any door or gate, away from the start", () => {
    let placed = 0;
    const kinds = new Set<string>();
    for (let s = 0; s < 200; s++) {
      const depth = 1 + (s % 50), m = buildFloor(s * 131 + depth, depth), found = events(m);
      expect(found.length).toBeLessThanOrEqual(1);
      if (depth % 5 === 0) { expect(found).toHaveLength(0); continue; }
      if (!found.length) continue;
      placed++;
      const [{ c, x, y }] = found, dist = walk(m)(x, y);
      kinds.add(c);
      expect(dist, `seed ${s * 131 + depth}`).toBeGreaterThanOrEqual(EVENT_MIN_DIST);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) expect(m[y + dy][x + dx]).toBe(".");
    }
    // roughly the configured share of the 160 regular floors, and every kind shows up
    expect(placed).toBeGreaterThan(60);
    expect(placed).toBeLessThan(140);
    expect(kinds.size).toBe(EVENT_KINDS.length);
  }, 30_000); // builds 200 floors; like the generator suite, it can pass 5s on a loaded CI runner

  it("is deterministic for a seed and leaves tents intact", () => {
    for (const depth of [3, 22, 47]) {
      const a = buildFloor(555, depth), b = buildFloor(555, depth);
      expect(a).toEqual(b);
      expect(a.tents).toEqual(baseFloor(555, depth).tents);
    }
  });

  it("adds nothing when no tile qualifies", () => {
    const m = ["#####", "#P..#", "#####"] as FloorMap;
    for (let seed = 0; seed < 20; seed++) expect(placeEvent(m, seed, 1)).toBe(m);
  });
});

describe("seeded runs", () => {
  it("reproduces the same floors from a chosen seed", () => {
    settings.seed = 4242;
    const a = newFloor().grid.map((r) => r.join(""));
    settings.seed = 4242;
    const b = newFloor().grid.map((r) => r.join(""));
    expect(settings.runSeed).toBe(4242);
    expect(a).toEqual(b);
    settings.seed = 4243;
    expect(newFloor().grid.map((r) => r.join(""))).not.toEqual(a);
  });
});

function eventFloor(kind: EventKind) {
  const world = newFloor();
  world.state = "play";
  world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
  world.genAt.clear(); world.gens = []; world.coffinAt.clear(); world.coffins = [];
  world.enemies = []; world.pickups = []; world.levers = []; world.exit = null; world.traps = [];
  world.p.x = 5.5 * T; world.p.y = 5.5 * T;
  world.event = { kind, tx: 8, ty: 5, x: 8.5 * T, y: 5.5 * T, used: false };
  return world;
}

describe("floor events in play", () => {
  it("parses the event tile into floor state and clears the tile", () => {
    for (let s = 0; s < 40; s++) {
      settings.seed = s * 17;
      const world = newFloor();
      if (!world.event) continue;
      expect(world.grid[world.event.ty][world.event.tx]).toBe(".");
      expect(world.grid.some((r) => r.some((c) => EVENT_CHARS.includes(c)))).toBe(false);
      return;
    }
    throw new Error("no seed produced an event");
  });

  it("does nothing until the player steps on it, and only once", () => {
    const world = eventFloor("cache"), p = world.p;
    p.hp = 200; p.potions = 1;
    updateEvent();
    expect(world.event!.used).toBe(false);
    p.x = world.event!.x;
    updateEvent();
    expect(world.event!.used).toBe(true);
    expect(p.hp).toBe(200 + EVENT_COST.cacheHeal);
    expect(p.potions).toBe(2);
    updateEvent();
    expect(p.potions).toBe(2);
  });

  it("trades health for a level-up at a blood shrine, but only with health to spare", () => {
    const world = eventFloor("shrine"), p = world.p;
    p.x = world.event!.x;
    p.hp = EVENT_COST.shrine;
    updateEvent();
    expect(world.event!.used).toBe(false);
    expect(world.pending).toBe(0);
    p.hp = 400;
    updateEvent();
    expect(world.event!.used).toBe(true);
    expect(p.hp).toBe(400 - EVENT_COST.shrine);
    expect(world.pending).toBe(1);
    expect(world.hurtBy.shrine).toBe(EVENT_COST.shrine);
  });

  it("pays out treasure at a cursed idol and speeds up spawners for the floor", () => {
    const world = eventFloor("idol"), p = world.p;
    const g = { tx: 20, ty: 5, x: 20.5 * T, y: 5.5 * T, kind: "horde" as const, tier: 1, hp: 3, max: 3, t: 0, alive: true, hit: 0, n: 0 };
    world.gens = [g]; world.genAt.set(g.ty * world.cols + g.tx, g);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    update(0.01);
    const normal = g.t;
    p.x = world.event!.x;
    const score = p.score;
    update(0.01);
    expect(world.curse).toBe(true);
    expect(p.score).toBe(score + EVENT_COST.idolScore);
    g.t = 0;
    update(0.01);
    expect(g.t).toBeCloseTo(normal * EVENT_COST.curseRate, 5);
  });

  it("never blocks movement", () => {
    const world = eventFloor("idol"), p = world.p;
    input.keys.add("d");
    for (let i = 0; i < 60; i++) update(1 / 30);
    expect(p.x).toBeGreaterThan(world.event!.x + T);
  });

  it("maps every event char to a kind", () => {
    expect(EVENT_CHARS).toHaveLength(EVENT_KINDS.length);
    for (const k of EVENT_KINDS) expect(EVENTS[k]).toHaveLength(1);
  });
});
