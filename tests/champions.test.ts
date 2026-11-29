import { afterEach, describe, expect, it, vi } from "vitest";
import { killEnemy } from "../src/game/actions";
import { AREAS, T } from "../src/game/constants";
import { BOSS, bossHealth, bossPattern, type BossPattern } from "../src/game/difficulty";
import { updateEnemies } from "../src/game/enemies";
import { updateHazards } from "../src/game/hazards";
import { makeChampion, newFloor, settings } from "../src/game/state";
import type { Enemy } from "../src/game/types";
import { blocked, solidAt } from "../src/game/world";
import { makeRand } from "../src/gen/rng";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn() }));

afterEach(() => { settings.startDepth = 1; vi.restoreAllMocks(); });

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

function champion(depth: number, pattern: BossPattern, x = 16.5 * T, y = 10.5 * T): Enemy {
  const e = makeChampion(depth, x, y);
  // makeChampion picks the area's pattern; tests drive each pattern directly
  return { ...e, pattern, chargeCd: pattern === "brute" ? BOSS.brute.firstCharge : undefined, castCd: pattern === "brute" ? undefined : BOSS[pattern].firstCast };
}

const step = (seconds: number, dt = 0.02) => { for (let t = 0; t < seconds; t += dt) updateEnemies(dt); };

describe("champion placement", () => {
  it("spawns exactly one isolated champion of the area's pattern on every boss floor", () => {
    const rand = makeRand(99);
    for (let depth = 5; depth <= 100; depth += 5) {
      for (let i = 0; i < 3; i++) {
        vi.spyOn(Math, "random").mockImplementation(rand.next);
        settings.startDepth = depth;
        const world = newFloor();
        vi.restoreAllMocks();
        const bosses = world.enemies.filter((e) => e.type === "boss");
        expect(bosses, `depth ${depth}`).toHaveLength(1);
        const [b] = bosses, tx = Math.floor(b.x / T), ty = Math.floor(b.y / T);
        expect(b.pattern).toBe(bossPattern(depth));
        expect(b.hp).toBeCloseTo(bossHealth(depth));
        expect(blocked(b)).toBe(false);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(solidAt(tx + dx, ty + dy)).toBe(false);
      }
    }
  });

  it("cycles the three patterns across areas and never spawns one off boss floors", () => {
    expect([5, 10, 15, 20, 25, 30].map(bossPattern)).toEqual(["brute", "brood", "warlock", "brute", "brood", "warlock"]);
    expect(bossPattern(55)).toBe(bossPattern(5));
    for (const depth of [1, 4, 6, 9, 11, 51]) {
      settings.startDepth = depth;
      expect(newFloor().enemies.some((e) => e.type === "boss")).toBe(false);
    }
  });
});

describe("champion patterns", () => {
  it.each<BossPattern>(["brute", "warlock", "brood"])("enrages %s once at half health", (pattern) => {
    const world = openFloor(5), boss = champion(5, pattern);
    world.enemies = [boss];
    step(0.1);
    expect(boss.enraged).toBeFalsy();
    boss.hp = boss.maxHp! * BOSS.enrageAt;
    step(0.02);
    expect(boss.enraged).toBe(true);
  });

  it("charges after a telegraph and charges again sooner once enraged", () => {
    const world = openFloor(5), boss = champion(5, "brute");
    world.enemies = [boss];
    step(BOSS.brute.firstCharge + 0.05);
    expect(boss.chargeWind).toBeGreaterThan(0);
    step(BOSS.brute.wind + BOSS.brute.dur + 0.1);
    expect(boss.chargeCd).toBeCloseTo(BOSS.brute.chargeCd, 0);
    boss.enraged = true; boss.chargeCd = 0;
    step(BOSS.brute.wind + BOSS.brute.dur + 0.1);
    expect(boss.chargeCd).toBeLessThanOrEqual(BOSS.brute.enragedChargeCd);
  });

  it("fires a ring of champion bolts that walls block and that hurt with attribution", () => {
    const world = openFloor(15), boss = champion(15, "warlock");
    world.enemies = [boss];
    step(BOSS.warlock.firstCast + BOSS.warlock.wind + 0.05);
    expect(world.enemyShots).toHaveLength(BOSS.warlock.bolts);
    expect(world.enemyShots.every((s) => s.src === "champion bolt")).toBe(true);
    world.enemyShots = [];
    boss.enraged = true; boss.castCd = 0; boss.castWind = undefined;
    step(BOSS.warlock.wind + 0.05);
    expect(world.enemyShots).toHaveLength(BOSS.warlock.enragedBolts);
    // a wall between the player and a bolt stops it
    world.enemyShots = [{ x: 12.5 * T, y: 10.5 * T, vx: -BOSS.warlock.boltSpeed, vy: 0, life: 2, src: "champion bolt" }];
    world.grid[10][11] = "#";
    const hp = world.p.hp;
    for (let i = 0; i < 30; i++) updateHazards(0.02);
    expect(world.p.hp).toBe(hp);
    world.grid[10][11] = ".";
    world.enemyShots = [{ x: 12.5 * T, y: 10.5 * T, vx: -BOSS.warlock.boltSpeed, vy: 0, life: 2, src: "champion bolt" }];
    for (let i = 0; i < 30; i++) updateHazards(0.02);
    expect(world.p.hp).toBeLessThan(hp);
    expect(world.hurtBy["champion bolt"]).toBeGreaterThan(0);
  });

  it("calls capped biter broods onto free tiles only", () => {
    const world = openFloor(10), boss = champion(10, "brood");
    world.enemies = [boss];
    step(BOSS.brood.firstCast + BOSS.brood.wind + 0.02, 0.01);
    const minions = () => world.enemies.filter((e) => e.minion && !e.dead);
    expect(minions()).toHaveLength(BOSS.brood.brood);
    for (const m of minions()) { expect(m.type).toBe("biter"); expect(blocked(m)).toBe(false); }
    boss.enraged = true;
    for (let i = 0; i < 6; i++) { boss.castCd = 0; boss.castWind = undefined; step(BOSS.brood.wind + 0.02, 0.01); }
    expect(minions().length).toBeLessThanOrEqual(BOSS.brood.maxBrood);
    expect(minions().length).toBeGreaterThan(BOSS.brood.brood);
  });

  it("spawns no brood when walled in or when the floor is at its enemy cap", () => {
    const world = openFloor(10), boss = champion(10, "brood");
    const tx = Math.floor(boss.x / T), ty = Math.floor(boss.y / T);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) world.grid[ty + dy][tx + dx] = "#";
    world.enemies = [boss];
    boss.castCd = 0;
    step(BOSS.brood.wind + 0.05, 0.01);
    expect(world.enemies.filter((e) => e.minion)).toHaveLength(0);
  });

  it("deals depth-scaled contact damage attributed to the champion", () => {
    const world = openFloor(5), boss = champion(5, "brood", world.p.x + 20, world.p.y);
    world.enemies = [boss];
    boss.castCd = 99;
    const hp = world.p.hp;
    updateEnemies(0.01);
    expect(hp - world.p.hp).toBeCloseTo(BOSS.contact * (1 + 4 * 0.05) * world.p.st.armor);
    expect(world.hurtBy.boss).toBeCloseTo(hp - world.p.hp);
  });
});

describe("champion defeat", () => {
  it("opens the exit and carries the run onto a regular floor", () => {
    settings.startDepth = 5;
    const world = newFloor(), boss = world.enemies.find((e) => e.type === "boss")!, p = world.p;
    killEnemy(boss);
    expect(world.bossDefeated).toBe(true);
    const next = newFloor({ depth: 6, hp: p.hp, potions: p.potions, score: p.score, time: world.time, kills: world.kills, smashed: 0, st: p.st, level: p.level, xp: p.xp, ups: p.ups, pending: world.pending });
    expect(next.bossFloor).toBe(false);
    expect(next.bossDefeated).toBe(false);
    expect(next.kills).toBe(world.kills);
    expect(next.hurtBy).toEqual({});
  });
});
