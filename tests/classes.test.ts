import { afterEach, describe, expect, it, vi } from "vitest";
import { MINE_ARM, MINE_LIMIT, NOVA_BOLTS, mineDamage, updateMines, useAbility } from "../src/game/abilities";
import { hurt } from "../src/game/actions";
import { ABILITIES, CLASSES, CLASS_ORDER, T, type ClassId } from "../src/game/constants";
import { input } from "../src/game/input";
import { applyUpgrade, upgradeById } from "../src/game/progression";
import { baseStats, newFloor, settings } from "../src/game/state";
import type { Enemy } from "../src/game/types";
import { update } from "../src/game/update";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn(), tipSeen: vi.fn() }));

afterEach(() => { input.keys.clear(); input.abilityReq = false; settings.cls = "warden"; vi.restoreAllMocks(); });

function enemy(x: number, y: number, type: Enemy["type"] = "biter", hp = 100): Enemy {
  return { type, x, y, r: 6, hp: type === "reaper" ? Infinity : hp, speed: 0, cd: 10, side: 1, dead: false };
}

function floorAs(cls: ClassId) {
  settings.cls = cls;
  const world = newFloor();
  world.state = "play";
  world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
  world.genAt.clear(); world.gens = []; world.coffinAt.clear(); world.coffins = [];
  world.pickups = []; world.enemies = []; world.levers = []; world.exit = null;
  world.traps = []; world.pools.clear(); world.spores.clear(); world.conveyors.clear();
  world.p.x = 10.5 * T; world.p.y = 10.5 * T;
  return world;
}

describe("class roster", () => {
  it("keeps the Warden and Ranger baselines unchanged", () => {
    expect(CLASSES.warden).toEqual({ hp: 500, speed: 140, armor: 0.7, dmg: 2, cd: 0.22, shotSpeed: 420, life: 0.7, abilityTime: 7, ability: "bulwark", color: "torch" });
    expect(CLASSES.ranger).toEqual({ hp: 420, speed: 205, armor: 1.3, dmg: 1, cd: 0.11, shotSpeed: 580, life: 0.85, abilityTime: 5, ability: "quickstep", color: "ranger" });
  });

  it("gives every class a distinct ability with HUD metadata and a start-screen key", () => {
    expect(CLASS_ORDER).toEqual(Object.keys(CLASSES));
    const abilities = CLASS_ORDER.map((c) => CLASSES[c].ability);
    expect(new Set(abilities).size).toBe(abilities.length);
    for (const c of CLASS_ORDER) {
      const st = CLASSES[c];
      expect(ABILITIES[st.ability].name).toBeTruthy();
      expect(st.hp).toBeGreaterThan(0);
      expect(st.armor).toBeGreaterThan(0);
      expect(st.abilityTime).toBeGreaterThan(0);
    }
  });

  it.each(CLASS_ORDER)("starts %s with its own stats and carries the class across floors", (cls) => {
    const world = floorAs(cls), p = world.p;
    expect(p.cls).toBe(CLASSES[cls]);
    expect(p.st).toEqual(baseStats(cls));
    expect(p.hp).toBe(CLASSES[cls].hp);
    const next = newFloor({ depth: 2, hp: p.hp, potions: p.potions, score: 0, time: 0, kills: 0, smashed: 0, st: p.st, level: 1, xp: 0, ups: p.ups, pending: 0 });
    expect(next.p.cls.ability).toBe(CLASSES[cls].ability);
  });

  it.each(CLASS_ORDER)("applies armor to monster damage and ignores it for raw damage as %s", (cls) => {
    const p = floorAs(cls).p, hp = p.hp;
    hurt(10);
    expect(p.hp).toBeCloseTo(hp - 10 * CLASSES[cls].armor);
    hurt(10, true);
    expect(p.hp).toBeCloseTo(hp - 10 * CLASSES[cls].armor - 10);
  });

  it.each(CLASS_ORDER)("uses the class cooldown and shared upgrades as %s", (cls) => {
    const world = floorAs(cls), p = world.p;
    p.ups = { spd: 2 };
    applyUpgrade(p, upgradeById("momentum")!);
    input.abilityReq = true;
    update(0.01);
    expect(p.abilityCd).toBeCloseTo(CLASSES[cls].abilityTime * 0.75);
    expect(useAbility(p)).toBe(false);
  });
});

describe("Arcanist nova", () => {
  it("fires a ring of piercing double-damage bolts", () => {
    const world = floorAs("arcanist"), p = world.p;
    useAbility(p);
    expect(world.shots).toHaveLength(NOVA_BOLTS);
    for (const s of world.shots) {
      expect(s.dmg).toBe(p.st.dmg * 2);
      expect(s.pierce).toBe(p.st.pierce + 1);
      expect(s.style).toBeUndefined();
    }
    const angles = new Set(world.shots.map((s) => Math.round(Math.atan2(s.vy, s.vx) * 100)));
    expect(angles.size).toBe(NOVA_BOLTS);
  });

  it("damages ordinary enemies but not reapers", () => {
    const world = floorAs("arcanist"), p = world.p;
    const grunt = enemy(p.x + 40, p.y), reaper = enemy(p.x - 40, p.y, "reaper");
    world.enemies = [grunt, reaper];
    useAbility(p);
    for (let i = 0; i < 10; i++) update(0.02);
    expect(grunt.hp).toBe(100 - p.st.dmg * 2);
    expect(reaper.hp).toBe(Infinity);
  });
});

describe("Sapper mines", () => {
  it("arms before it can trigger, then damages enemies and spawners but not the player or food", () => {
    const world = floorAs("sapper"), p = world.p, { x, y } = p;
    const g = { tx: 11, ty: 10, x: 11.5 * T, y: 10.5 * T, kind: "horde" as const, tier: 1, hp: 9, max: 9, t: 99, alive: true, hit: 0, n: 0 };
    world.gens = [g]; world.genAt.set(g.ty * world.cols + g.tx, g);
    world.pickups = [{ type: "F", x: x + 20, y, alive: true }];
    useAbility(p);
    expect(world.mines).toHaveLength(1);
    const close = enemy(x + 10, y), outside = enemy(x + 200, y), reaper = enemy(x - 10, y, "reaper");
    world.enemies = [close, outside, reaper];
    updateMines(MINE_ARM / 2);
    expect(close.hp).toBe(100);
    updateMines(MINE_ARM);
    expect(world.mines).toHaveLength(1);
    updateMines(0.01);
    expect(world.mines).toHaveLength(0);
    const dmg = mineDamage(p), hp = p.hp;
    expect(close.hp).toBe(100 - dmg);
    expect(outside.hp).toBe(100);
    expect(reaper.hp).toBe(Infinity);
    expect(g.hp).toBe(9 - Math.ceil(dmg / 2));
    expect(world.pickups[0].alive).toBe(true);
    expect(p.hp).toBe(hp);
  });

  it("is not set off by reapers or burrowed enemies and keeps at most three mines", () => {
    const world = floorAs("sapper"), p = world.p;
    for (let i = 0; i < MINE_LIMIT + 2; i++) { p.abilityCd = 0; useAbility(p); }
    expect(world.mines.filter((m) => !m.dead)).toHaveLength(MINE_LIMIT);
    updateMines(MINE_ARM + 0.1);
    world.enemies = [enemy(p.x, p.y, "reaper"), { ...enemy(p.x, p.y), under: true }];
    updateMines(0.01);
    expect(world.mines).toHaveLength(MINE_LIMIT);
  });

  it("deals normal damage to a champion", () => {
    const world = floorAs("sapper"), p = world.p;
    const boss: Enemy = { ...enemy(p.x + 5, p.y, "boss", 300), r: 17, maxHp: 300 };
    useAbility(p);
    updateMines(MINE_ARM);
    world.enemies = [boss];
    updateMines(0.01);
    expect(boss.hp).toBe(300 - mineDamage(p));
  });

  it("scales mine damage with Heavy shots", () => {
    const p = floorAs("sapper").p, before = mineDamage(p);
    applyUpgrade(p, upgradeById("dmg")!);
    expect(mineDamage(p)).toBe(before + 2);
  });
});
