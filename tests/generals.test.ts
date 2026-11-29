import { afterEach, describe, expect, it, vi } from "vitest";
import { killEnemy, usePotion } from "../src/game/actions";
import { AREAS, T } from "../src/game/constants";
import { GENERAL, generalHealth, mobDamage, mobHealth } from "../src/game/difficulty";
import { updateEnemies } from "../src/game/enemies";
import { objectiveState } from "../src/game/hud";
import { makeGeneral, newFloor, settings } from "../src/game/state";
import type { Enemy } from "../src/game/types";
import { solidAt } from "../src/game/world";
import { LIFE_DOOR, lifeDoorNeed } from "../src/gen/generator";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn() }));

afterEach(() => { settings.startDepth = 1; settings.seed = null; vi.restoreAllMocks(); });

/** A real generated floor that has a life-force door. */
function doorFloor(depth: number) {
  settings.startDepth = depth;
  for (let seed = 1; seed < 200; seed++) {
    settings.seed = seed;
    const world = newFloor();
    if (world.lifeNeed) return world;
  }
  throw new Error(`no life-force door found at depth ${depth}`);
}

function openFloor(depth: number) {
  settings.startDepth = depth;
  const world = newFloor();
  world.state = "play";
  world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
  world.genAt.clear(); world.gens = []; world.coffinAt.clear(); world.coffins = [];
  world.enemies = []; world.pickups = []; world.levers = []; world.exit = null;
  world.traps = []; world.pools.clear(); world.spores.clear(); world.conveyors.clear();
  world.area = AREAS[0];
  world.p.x = 10.5 * T; world.p.y = 10.5 * T;
  return world;
}

const step = (seconds: number, dt = 0.02) => { for (let t = 0; t < seconds; t += dt) updateEnemies(dt); };
const lifeTiles = (grid: string[][]) => grid.flatMap((row, y) => row.flatMap((c, x) => (c === LIFE_DOOR ? [[x, y]] : [])));

describe("life-force door", () => {
  for (const depth of [4, 13, 27]) it(`needs ${lifeDoorNeed(depth)} General(s) slain on floor ${depth}`, () => {
    const world = doorFloor(depth), generals = world.enemies.filter((e) => e.type === "general");
    expect(world.lifeNeed).toBe(lifeDoorNeed(depth));
    expect(generals).toHaveLength(world.lifeNeed);
    const tiles = lifeTiles(world.grid);
    expect(tiles.length).toBeGreaterThan(0);
    for (const [x, y] of tiles) { expect(solidAt(x, y)).toBe(true); expect(solidAt(x, y, true)).toBe(true); }
    for (const e of generals.slice(0, -1)) killEnemy(e);
    expect(lifeTiles(world.grid)).toEqual(tiles);
    killEnemy(generals[generals.length - 1]);
    expect(world.generalKills).toBe(world.lifeNeed);
    expect(lifeTiles(world.grid)).toEqual([]);
    for (const [x, y] of tiles) expect(solidAt(x, y)).toBe(false);
  });

  it("reports the seal in the HUD gate status", () => {
    const world = doorFloor(13);
    expect(objectiveState(world).gates).toContain(`Life-force door: sealed, 0/${world.lifeNeed} Generals`);
    for (const e of world.enemies) if (e.type === "general") killEnemy(e);
    expect(objectiveState(world).gates).toContain("Life-force door: open");
  });

  it("gives floors without a door no Generals", () => {
    settings.startDepth = 2;
    const world = newFloor();
    expect(world.lifeNeed).toBe(0);
    expect(world.enemies.some((e) => e.type === "general")).toBe(false);
  });
});

describe("General", () => {
  const general = (depth: number, x: number, y: number): Enemy => makeGeneral(depth, x, y);

  it("is a single tough mob with depth-scaled health", () => {
    const e = general(13, 0, 0);
    expect(e.hp).toBeCloseTo(generalHealth(13));
    expect(e.hp).toBeGreaterThan(5 * mobHealth(5, 13)); // five shieldbearers' worth
    expect(e.awake).toBe(false);
  });

  it("notices the player from further away than other mobs", () => {
    const world = openFloor(6);
    const far = 18 * T;
    const g = general(6, world.p.x + far, world.p.y), grunt: Enemy = { type: "grunt", r: 10, hp: 5, speed: 70, x: world.p.x - far, y: world.p.y, cd: 0, side: 1, dead: false };
    world.enemies = [g, grunt];
    step(0.5);
    expect(g.awake).toBe(true);
    expect(g.x).toBeLessThan(world.p.x + far);
    expect(grunt.x).toBe(world.p.x - far); // grunts stay dormant past 16 tiles
  });

  it("stays asleep beyond its aggro range and gives up beyond its leash", () => {
    const world = openFloor(6);
    const g = general(6, world.p.x + (GENERAL.aggro + 1) * T, world.p.y);
    world.enemies = [g];
    step(0.3);
    expect(g.awake).toBe(false);
    g.x = world.p.x + (GENERAL.aggro - 1) * T;
    step(0.1);
    expect(g.awake).toBe(true);
    g.x = world.p.x + (GENERAL.leash + 1) * T;
    step(0.1);
    expect(g.awake).toBe(false);
  });

  it("hits hard on contact, attributed to the General", () => {
    const world = openFloor(6), g = general(6, world.p.x + 20, world.p.y);
    world.enemies = [g];
    const hp = world.p.hp;
    updateEnemies(0.01);
    expect(hp - world.p.hp).toBeCloseTo(mobDamage(GENERAL.contact, 6) * world.p.st.armor);
    expect(world.hurtBy.general).toBeCloseTo(hp - world.p.hp);
  });

  it("telegraphs a slam that misses a player who backs away", () => {
    const world = openFloor(6), g = general(6, world.p.x + 2 * T, world.p.y);
    g.slamCd = 0;
    world.enemies = [g];
    updateEnemies(0.02);
    expect(g.slamWind).toBeGreaterThan(0);
    world.p.x -= 4 * T;
    const hp = world.p.hp;
    step(GENERAL.slam.wind + 0.05);
    expect(g.slamWind).toBeUndefined();
    expect(world.p.hp).toBe(hp);
  });

  it("lands the slam on a player who stays close", () => {
    const world = openFloor(6), g = general(6, world.p.x + 2 * T, world.p.y);
    g.slamCd = 0;
    world.enemies = [g];
    const hp = world.p.hp;
    step(GENERAL.slam.wind + 0.05);
    expect(hp - world.p.hp).toBeCloseTo(mobDamage(GENERAL.slam.damage, 6) * world.p.st.armor);
  });

  it("survives a potion that clears the horde around it", () => {
    const world = openFloor(13), g = general(13, world.p.x + 3 * T, world.p.y);
    world.enemies = [g];
    world.p.potions = 1;
    usePotion();
    expect(g.dead).toBe(false);
    expect(g.hp).toBeCloseTo(generalHealth(13) - 25);
  });
});
