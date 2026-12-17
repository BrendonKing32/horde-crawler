import { afterEach, describe, expect, it, vi } from "vitest";
import { blast, hitCoffin, hitGen, killEnemy, spawnFrom, usePotion } from "../src/game/actions";
import { AREAS, T } from "../src/game/constants";
import { updateEnemies } from "../src/game/enemies";
import { updateHazards } from "../src/game/hazards";
import { pauseRun, resumeRun } from "../src/game/flow";
import { bindInput, input, releaseInput } from "../src/game/input";
import { eligibleUpgrades, UPGRADES } from "../src/game/progression";
import { DEFAULT_SETTINGS, gameSettings } from "../src/game/settings";
import type { Enemy, GameState } from "../src/game/types";
import { update } from "../src/game/update";
import { blocked } from "../src/game/world";
import { newFloor, setPaused, settings } from "../src/game/state";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn(), tipSeen: vi.fn() }));

afterEach(() => {
  input.keys.clear();
  input.joy = null; input.aimJoy = null; input.aim = null; input.aimDirection = null;
  Object.assign(gameSettings, DEFAULT_SETTINGS);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function enemy(x: number, y: number, type: Enemy["type"] = "biter"): Enemy {
  return { type, x, y, r: 6, hp: type === "reaper" ? Infinity : 100, speed: 0, cd: 10, side: 1, dead: false };
}

describe("input preferences", () => {
  it("changes movement and aim joystick sensitivity", () => {
    const world = combatFloor(1);
    input.joy = { id: 1, ox: 0, oy: 0, x: 15, y: 0 };
    input.aimJoy = { id: 2, ox: 0, oy: 0, x: 0, y: 10 };
    gameSettings.touchSensitivity = "low";
    const start = world.p.x;
    update(0.01);
    expect(world.p.x).toBe(start);
    expect(input.aimDirection).toBeNull();
    gameSettings.touchSensitivity = "high";
    update(0.01);
    expect(world.p.x).toBeGreaterThan(start);
    expect(input.aimDirection).toEqual({ x: 0, y: 1 });
    expect(world.p.face).toEqual({ x: 0, y: 1 });
  });

  it("aims in the movement direction when selected, ignoring pointer aim", () => {
    const world = combatFloor(1);
    gameSettings.aimStyle = "movement";
    input.aim = { x: world.p.x, y: world.p.y + 100 };
    input.aimJoy = { id: 2, ox: 0, oy: 0, x: 0, y: 50 };
    input.keys.add("d");
    update(0.01);
    expect(world.p.face).toEqual({ x: 1, y: 0 });
  });

  it("suppresses potion flashes under reduced motion without changing their effects", () => {
    const world = combatFloor(1);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    gameSettings.reducedEffects = true;
    world.enemies = [enemy(world.p.x + 10, world.p.y)];
    usePotion();
    expect(world.flash).toBe(0);
    expect(world.enemies[0].dead).toBe(true);
    expect(world.p.potions).toBe(0);
  });
});

function combatFloor(depth: number) {
  const previousDepth = settings.startDepth;
  settings.startDepth = depth;
  try {
    const world = newFloor();
    world.state = "play";
    world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
    world.genAt.clear(); world.coffinAt.clear(); world.coffins = [];
    world.enemies = []; world.pickups = []; world.levers = []; world.exit = null;
    world.traps = []; world.pools.clear(); world.spores.clear(); world.conveyors.clear();
    world.area = AREAS[0];
    world.p.x = 5.5 * T; world.p.y = 5.5 * T;
    return world;
  } finally {
    settings.startDepth = previousDepth;
  }
}

describe("run pause", () => {
  it("starts each new floor ready", () => {
    expect(newFloor().state).toBe("ready");
  });

  it.each(["ready", "levelup", "bossclear", "over"] as const)(
    "does not replace the %s state with pause or play",
    (state) => {
      const world = combatFloor(1);
      world.state = state;
      expect(setPaused(true)).toBe(false);
      expect(setPaused(false)).toBe(false);
      pauseRun();
      resumeRun();
      expect(world.state).toBe(state);
    },
  );

  it.each<GameState>(["ready", "paused", "levelup", "bossclear", "over"])(
    "does not advance any simulation or pending upgrade in %s",
    (state) => {
      const world = combatFloor(1), { x, y } = world.p;
      world.state = state;
      world.pending = 1;
      world.drain = 0.9;
      world.p.abilityCd = 3; world.p.guardT = 1; world.p.dashT = 0.2;
      world.p.hurt = 0.5; world.p.blink = 0.5;
      world.p.cloudT = 0.8; world.p.poolT = 0.8;
      world.enemies = [{ ...enemy(x, y), speed: 50, cd: 0, hit: 0.2 }];
      world.gens[0].t = 0; world.gens[0].hit = 0.3;
      world.coffins = [{ x, y, tx: 5, ty: 5, hp: 3, alive: true, hit: 0.3 }];
      world.shots = [{ x, y, vx: 100, vy: 0, life: 1, dmg: 1, pierce: 0, hits: new Set() }];
      world.enemyShots = [{ x, y, vx: 100, vy: 0, life: 1 }];
      world.bombs = [{ sx: x, sy: y, tx: x, ty: y, t: 0.9, dur: 1 }];
      world.balloons = [{ x, y, vx: 100, vy: 0, t: 1, c: "red" }];
      world.clouds = [{ x, y, r: 40, t: 1, seed: 0 }];
      world.rocks = [{ x, y, t: 0.9, dur: 1 }];
      world.bones = [{ x, y, t: 0.1 }];
      world.traps = [{ x, y, tx: 5, ty: 5, ph: 0, hitE: new Set() }];
      world.pools.add(5 * world.cols + 5);
      world.pops = [{ x, y, text: "test", color: "red", t: 1 }];
      world.booms = [{ x, y, t: 1 }];
      world.opening = [{ tx: 5, ty: 5, id: 0, t: 0.6 }];
      world.flash = 0.5;
      input.keys.add("d");
      const before = structuredClone(world);
      update(10);
      expect(world).toEqual(before);
    },
  );

  it("resumes the same world and advances timers only by the next simulation step", () => {
    const world = combatFloor(1), { x, y } = world.p;
    world.gens = [];
    world.drain = 0.9;
    world.p.abilityCd = 3;
    world.enemies = [enemy(x + 100, y)];
    world.clouds = [{ x: x + 100, y, r: 10, t: 2, seed: 0 }];
    world.booms = [{ x, y, t: 1 }];
    const hp = world.p.hp;
    expect(setPaused(true)).toBe(true);
    expect(setPaused(true)).toBe(false);
    const before = structuredClone(world);
    update(60);
    expect(world).toEqual(before);
    expect(setPaused(false)).toBe(true);
    expect(setPaused(false)).toBe(false);
    update(0.2);
    expect(world.state).toBe("play");
    expect(world.time).toBeCloseTo(0.2);
    expect(world.p.hp).toBe(hp - 1);
    expect(world.drain).toBeCloseTo(0.1);
    expect(world.p.abilityCd).toBeCloseTo(2.8);
    expect(world.enemies[0].cd).toBeCloseTo(9.8);
    expect(world.clouds[0].t).toBeCloseTo(1.8);
    expect(world.booms[0].t).toBeCloseTo(0.8);
  });

  it("clears held input, requires visible resume, and returns focus to the game", () => {
    const world = combatFloor(1);
    const elements = {
      bFire: { classList: { remove: vi.fn() } },
      ovPause: { hidden: true },
      goResume: { focus: vi.fn() },
      stage: { focus: vi.fn() },
    };
    const doc = { hidden: false, getElementById: (id: string) => elements[id as keyof typeof elements] };
    vi.stubGlobal("document", doc);
    input.keys.add("d"); input.fireTouch = true; input.fireMouse = true;
    input.potionReq = true; input.abilityReq = true;
    input.joy = { id: 1, ox: 0, oy: 0, x: 50, y: 0 };
    pauseRun();
    expect(world.state).toBe("paused");
    expect(elements.ovPause.hidden).toBe(false);
    expect(elements.goResume.focus).toHaveBeenCalledOnce();
    expect(input.keys.size).toBe(0);
    expect(input.joy).toBeNull();
    expect(input.fireTouch || input.fireMouse || input.potionReq || input.abilityReq).toBe(false);
    doc.hidden = true;
    resumeRun();
    expect(world.state).toBe("paused");
    expect(elements.stage.focus).not.toHaveBeenCalled();
    doc.hidden = false;
    resumeRun();
    expect(world.state).toBe("play");
    expect(elements.ovPause.hidden).toBe(true);
    expect(elements.stage.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("requires fresh key presses after pause and suppresses repeated button activation", () => {
    const world = combatFloor(1);
    const handlers = new Map<string, (event: KeyboardEvent) => void>();
    vi.stubGlobal("addEventListener", (type: string, handler: (event: KeyboardEvent) => void) => handlers.set(type, handler));
    const element = { addEventListener: vi.fn(), classList: { remove: vi.fn() } };
    vi.stubGlobal("document", { getElementById: () => element });
    bindInput(element as unknown as HTMLElement, { isPlaying: () => world.state === "play", onKey: () => false });
    const keydown = (key: string, repeat = false) => {
      const event = { key, repeat, preventDefault: vi.fn() };
      handlers.get("keydown")!(event as unknown as KeyboardEvent);
      return event;
    };
    keydown("d");
    keydown(" ");
    setPaused(true);
    releaseInput();
    expect(keydown("Enter", true).preventDefault).toHaveBeenCalled();
    setPaused(false);
    expect(keydown("d", true).preventDefault).toHaveBeenCalled();
    expect(keydown(" ", true).preventDefault).toHaveBeenCalled();
    expect(input.keys.size).toBe(0);
    keydown("d");
    expect(input.keys.has("d")).toBe(true);
    keydown("d", true);
    expect(input.keys.has("d")).toBe(true);
  });
});

describe("mob difficulty scaling", () => {
  it.each([[1, 1, 1], [11, 2, 1.5], [51, 6, 3.5]])(
    "scales spawned health and attack damage on floor %i",
    (depth, healthScale, damageScale) => {
      const world = combatFloor(depth);
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const template = world.gens[0];
      for (const [kind, n, tier, hp] of [
        ["horde", 0, 1, 1], ["horde", 0, 3, 3],
        ["horde", 2, 1, 1], ["lobber", 0, 2, 2],
      ] as const) {
        world.enemies = [];
        spawnFrom({ ...template, kind, n, tier, tx: 8, ty: 8 });
        expect(world.enemies).toHaveLength(n === 2 ? 3 : 1);
        for (const e of world.enemies) expect(e.hp).toBeCloseTo(hp * healthScale);
      }

      for (const [type, base] of [["grunt", 8], ["biter", 3], ["boss", 12], ["reaper", 15]] as const) {
        const e = { ...enemy(world.p.x, world.p.y, type), cd: 0 };
        world.enemies = [e];
        const hp = world.p.hp;
        updateEnemies(0.01);
        expect(hp - world.p.hp).toBeCloseTo(base * damageScale * (type === "reaper" ? 1 : world.p.st.armor));
        if (type === "reaper") {
          expect(e.hp).toBe(Infinity);
          expect(e.fed).toBeCloseTo(base * damageScale);
        }
      }
      world.area = AREAS[4];
      world.enemies = [{ ...enemy(world.p.x, world.p.y), cd: 0 }];
      const hp = world.p.hp;
      updateEnemies(0.01);
      expect(hp - world.p.hp).toBeCloseTo(3 * damageScale * world.p.st.armor);

      world.area = AREAS[0];
      world.enemies = [];
      const { x, y } = world.p;
      world.enemyShots = [{ x, y, vx: 0, vy: 0, life: 1 }];
      world.bombs = [{ sx: x, sy: y, tx: x, ty: y, t: 1, dur: 1 }];
      world.balloons = [{ x, y, vx: 0, vy: 0, t: 1, c: "red" }];
      const beforeRanged = world.p.hp;
      updateHazards(0.01);
      expect(beforeRanged - world.p.hp).toBeCloseTo((14 + 28 + 15) * damageScale * world.p.st.armor);
    },
  );

  it("blocks scaled bombs with Blast shield but still takes scaled arrow damage", () => {
    const world = combatFloor(51);
    const { x, y } = world.p;
    world.p.ups.blastShield = 1;
    world.bombs = [{ sx: x, sy: y, tx: x, ty: y, t: 1, dur: 1 }];
    const hp = world.p.hp;
    updateHazards(0.01);
    expect(world.p.hp).toBe(hp);
    expect(world.bombs).toHaveLength(0);
    world.enemyShots = [{ x, y, vx: 0, vy: 0, life: 1 }];
    updateHazards(0.01);
    expect(hp - world.p.hp).toBeCloseTo(14 * 3.5 * world.p.st.armor);
  });

  it("scales coffin and resurrected grunts in later area cycles", () => {
    const world = combatFloor(51);
    const { x, y } = world.p;
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    hitCoffin({ x: x + 3 * T, y, tx: 8, ty: 5, hp: 3, alive: true, hit: 0 }, 3);
    expect(world.enemies[0].hp).toBeCloseTo(12);
    world.bones = [{ x: x + 3 * T, y, t: 0 }];
    updateHazards(0.01);
    expect(world.enemies[1].risen).toBe(true);
    expect(world.enemies[1].hp).toBeCloseTo(6);
  });

  it("makes later grunts survive shots that kill floor-one grunts", () => {
    const world = combatFloor(11);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    spawnFrom({ ...world.gens[0], kind: "horde", n: 0, tier: 2, tx: 8, ty: 8 });
    const target = world.enemies[0];
    target.speed = 0; target.cd = 10;
    world.gens = [];
    const shot = () => world.shots.push({ x: target.x, y: target.y, vx: 0, vy: 0, life: 1, dmg: 2, pierce: 0, hits: new Set() });
    shot();
    update(0);
    expect(target.hp).toBeCloseTo(2);
    expect(target.dead).toBe(false);
    shot();
    update(0);
    expect(target.dead).toBe(true);
  });

  it("leaves environmental damage unchanged on deep floors", () => {
    const world = combatFloor(51);
    world.gens = [];
    const { x, y } = world.p;
    world.traps = [{ x, y, tx: 5, ty: 5, ph: 0, hitE: new Set() }];
    world.clouds = [{ x, y, r: 30, t: 2, seed: 0 }];
    world.pools.add(5 * world.cols + 5);
    const hp = world.p.hp;
    updateHazards(0.5);
    expect(hp - world.p.hp).toBeCloseTo(12 * world.p.st.armor + 3 + 1);
  });
});

describe("potion balance", () => {
  it("uses twice the shot blast radius, independent of the camera", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const world = newFloor();
    world.coffins = [];
    const { x, y } = world.p;
    const distances = [149, 150, 299, 300, 400];
    world.enemies = distances.map((d) => enemy(x + d, y, "reaper"));
    blast(x, y);
    expect(world.enemies.map((e) => e.dead)).toEqual([true, false, false, false, false]);

    world.enemies = distances.map((d) => enemy(x, y + d, "reaper"));
    // No camera is needed for a local blast.
    expect(world.cam).toBeNull();
    usePotion();
    expect(world.enemies.map((e) => e.dead)).toEqual([true, true, true, false, false]);
    expect(world.p.potions).toBe(0);
  });

  it("damages only close generators and keeps boss damage unchanged", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const world = newFloor();
    world.coffins = [];
    const { x, y } = world.p;
    const template = world.gens[0];
    world.gens = [149, 150, 299].map((d) => ({ ...template, x: x + d, y, hp: 9 }));
    world.enemies = [enemy(x + 299, y, "boss"), enemy(x + 300, y, "boss")];
    usePotion();
    expect(world.gens.map((g) => g.hp)).toEqual([6, 9, 9]);
    expect(world.enemies.map((e) => e.hp)).toEqual([75, 100]);
  });

  it("clears hazards, bones and coffins only inside the local radius", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const world = newFloor();
    const points = [299, 300].map((d) => ({ x: world.p.x + d, y: world.p.y }));
    world.bombs = points.map(({ x, y }) => ({ sx: x, sy: y, tx: x, ty: y, t: 0, dur: 1 }));
    world.balloons = points.map((p) => ({ ...p, vx: 0, vy: 0, t: 1, c: "red" }));
    world.enemyShots = points.map((p) => ({ ...p, vx: 0, vy: 0, life: 1 }));
    world.clouds = points.map((p) => ({ ...p, r: 20, t: 1, seed: 0 }));
    world.bones = points.map((p) => ({ ...p, t: 1 }));
    world.coffins = points.map((p) => ({ ...p, tx: 0, ty: 0, hp: 6, hit: 0, alive: true }));
    usePotion();
    expect(world.bombs.map((b) => b.tx)).toEqual([points[1].x]);
    for (const hazards of [world.balloons, world.enemyShots, world.clouds, world.bones])
      expect(hazards.map((h) => h.x)).toEqual([points[1].x]);
    expect(world.coffins.map((c) => c.hp)).toEqual([3, 6]);
  });

  it("does nothing without a potion", () => {
    const world = newFloor();
    world.p.potions = 0;
    world.enemies = [enemy(world.p.x, world.p.y)];
    usePotion();
    expect(world.enemies[0].dead).toBe(false);
    expect(world.flash).toBe(0);
  });
});

describe("spawner balance", () => {
  it.each(["horde", "lobber"] as const)("shortens %s cooldowns by 35 percent at every tier", (kind) => {
    const world = newFloor();
    world.state = "play";
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
    world.genAt.clear(); world.coffinAt.clear(); world.coffins = [];
    world.pickups = []; world.levers = []; world.exit = null;
    world.p.x = 5.5 * T; world.p.y = 5.5 * T;
    const template = world.gens[0];
    for (const tier of [1, 2, 3]) {
      const gen = { ...template, kind, tier, x: 8.5 * T, y: 5.5 * T, tx: 8, ty: 5, t: 0, n: 0 };
      world.gens = [gen]; world.enemies = [];
      update(0.01);
      expect(world.enemies).toHaveLength(1);
      expect(gen.t).toBeCloseTo((2.8 - tier * 0.5) * 0.65);
      update(gen.t - 0.001);
      expect(world.enemies).toHaveLength(1);
      update(0.002);
      expect(world.enemies).toHaveLength(2);
    }
  });
});

describe("enemy separation", () => {
  it("avoids distance calculations for a dispersed horde", () => {
    const world = combatFloor(1);
    world.p.x = 16; world.p.y = 16;
    world.enemies = Array.from({ length: 130 }, (_, i) => ({
      ...enemy(650 + (i % 13) * 40, 450 + Math.floor(i / 13) * 40, "grunt"),
      r: 10,
    }));
    const hypot = vi.spyOn(Math, "hypot");
    updateEnemies(0);
    expect(hypot.mock.calls.length).toBeLessThan(260);
  });

  it("preserves ordered pushes, touching and coincident pairs, and dead-enemy removal", () => {
    const world = combatFloor(1);
    world.p.x = 16; world.p.y = 16;
    world.enemies = [700, 716, 734, 800, 818, 870, 870].map((x) => ({
      ...enemy(x, 500, "grunt"), r: 10,
    }));
    world.enemies.push({ ...enemy(700, 500, "grunt"), r: 10, dead: true });

    updateEnemies(0);

    expect(world.enemies.map((e) => e.x)).toEqual([699, 716.5, 734.5, 800, 818, 870, 870]);
    expect(world.enemies.every((e) => e.y === 500 && !e.dead)).toBe(true);
  });

  it("does not push an overlapping enemy through a wall", () => {
    const world = combatFloor(1);
    world.p.x = 16; world.p.y = 16;
    world.grid[15][21] = "#";
    world.enemies = [646, 662].map((x) => ({ ...enemy(x, 496, "grunt"), r: 10 }));

    updateEnemies(0);

    expect(world.enemies.map((e) => e.x)).toEqual([645, 662]);
  });
});

describe("new horde enemies", () => {
  it("adds shieldbearers and summoners to the horde spawn cycle", () => {
    const world = combatFloor(1);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const den = { ...world.gens[0], kind: "horde" as const, tx: 8, ty: 8 };
    spawnFrom({ ...den, n: 4 });
    expect(world.enemies[0].type).toBe("shieldbearer");
    expect(world.enemies[0].face).toBeDefined();

    world.enemies = [];
    spawnFrom({ ...den, n: 5 });
    expect(world.enemies).toHaveLength(1);
    expect(world.enemies[0].type).toBe("summoner");
    expect(world.enemies[0].hp).toBe(3);
    const xp = world.p.xp;
    killEnemy(world.enemies[0]);
    expect(world.p.xp - xp).toBe(8);
  });

  it("blocks shieldbearer shots from the front but not from behind", () => {
    const world = combatFloor(1);
    const target = { ...enemy(world.p.x + 80, world.p.y, "shieldbearer"), face: { x: -1, y: 0 } };
    world.enemies = [target];
    world.shots = [{ x: target.x - 8, y: target.y, vx: 100, vy: 0, life: 1, dmg: 1, pierce: 0, hits: new Set() }];
    update(0);
    expect(target.hp).toBe(100);
    expect(world.shots).toHaveLength(0);

    world.shots = [{ x: target.x + 8, y: target.y, vx: -100, vy: 0, life: 1, dmg: 1, pierce: 0, hits: new Set() }];
    update(0);
    expect(target.hp).toBe(99);
  });

  it("telegraphs summoning, then creates a capped summoned grunt", () => {
    const world = combatFloor(1);
    const caster = { ...enemy(world.p.x + 6 * T, world.p.y, "summoner"), summonCd: 0.05 };
    world.enemies = [caster];
    updateEnemies(0.1);
    expect(caster.summonWind).toBeCloseTo(0.8);
    updateEnemies(0.79);
    expect(world.enemies).toHaveLength(1);
    updateEnemies(0.02);
    expect(world.enemies).toHaveLength(2);
    expect(world.enemies[1].type).toBe("grunt");
    expect(world.enemies[1].summoned).toBe(true);

    world.enemies.push(...Array.from({ length: 3 }, (_, i) => ({
      ...enemy(world.p.x + (8 + i) * T, world.p.y),
      summoned: true,
    })));
    caster.summonCd = 0;
    caster.summonWind = 0;
    updateEnemies(0.01);
    expect(world.enemies.filter((mob) => mob.summoned)).toHaveLength(4);
  });
});

describe("area champions", () => {
  it("spawns one unblocked champion on each fifth floor only", () => {
    const previousDepth = settings.startDepth;
    try {
      settings.startDepth = 5;
      const bossFloor = newFloor();
      const bosses = bossFloor.enemies.filter((enemy) => enemy.type === "boss");
      expect(bossFloor.bossFloor).toBe(true);
      expect(bossFloor.bossDefeated).toBe(false);
      expect(bosses).toHaveLength(1);
      expect(blocked(bosses[0])).toBe(false);
      expect(bosses[0].hp).toBeCloseTo(126);
      expect(bosses[0].maxHp).toBe(bosses[0].hp);

      settings.startDepth = 55;
      const laterBoss = newFloor().enemies.find((enemy) => enemy.type === "boss")!;
      expect(laterBoss.hp).toBeCloseTo(576);
      expect(laterBoss.maxHp).toBe(laterBoss.hp);

      settings.startDepth = 6;
      const regularFloor = newFloor();
      expect(regularFloor.bossFloor).toBe(false);
      expect(regularFloor.enemies.some((enemy) => enemy.type === "boss")).toBe(false);
    } finally {
      settings.startDepth = previousDepth;
    }
  });

  describe("build-changing upgrades", () => {
    function emptyWorld() {
      const world = newFloor();
      world.state = "play";
      world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
      world.genAt.clear(); world.gens = []; world.coffinAt.clear(); world.coffins = [];
      world.pickups = []; world.enemies = []; world.levers = []; world.exit = null;
      world.p.x = 5.5 * T; world.p.y = 5.5 * T;
      return world;
    }

    it("offers mutually exclusive shot styles and preserves the choice across floors", () => {
      const world = emptyWorld();
      expect(eligibleUpgrades(world.p).map((u) => u.id)).toEqual(expect.arrayContaining(["explosive", "ricochet"]));
      world.p.ups.explosive = 1;
      expect(eligibleUpgrades(world.p).some((u) => u.id === "ricochet" || u.id === "pierce")).toBe(false);
      const p = world.p;
      const next = newFloor({ depth: 2, hp: p.hp, potions: p.potions, score: p.score, time: 0, kills: 0, smashed: 0, st: p.st, level: p.level, xp: p.xp, ups: p.ups, pending: 0 });
      expect(next.p.ups.explosive).toBe(1);
      expect(eligibleUpgrades(next.p).some((u) => u.id === "ricochet")).toBe(false);
      next.p.ups = { ricochet: 1 };
      expect(eligibleUpgrades(next.p).some((u) => u.id === "explosive")).toBe(false);
    });

    it("applies the shot-style tradeoffs when firing", () => {
      const world = emptyWorld(), p = world.p;
      const explosive = UPGRADES.find((u) => u.id === "explosive")!;
      const baseCd = p.st.cd;
      p.ups.explosive = 1; explosive.apply(p.st, p);
      input.keys.add(" ");
      update(0.01);
      expect(p.cd).toBeCloseTo(baseCd * 1.35);
      expect(world.shots[0].style).toBe("explosive");
      world.shots = []; p.ups = { ricochet: 1 }; p.cd = 0;
      update(0.01);
      expect(world.shots[0].style).toBe("ricochet");
      expect(world.shots[0].dmg).toBe(p.st.dmg * 0.75);
    });

    it("explodes once, damages nearby enemies and food, but not reapers or burrowed enemies", () => {
      const world = emptyWorld();
      const x = 400, y = 400;
      world.enemies = [enemy(x, y), enemy(x + 40, y), enemy(x + 100, y), enemy(x + 20, y, "reaper"), { ...enemy(x + 10, y), under: true }];
      world.pickups = [{ type: "F", x: x + 20, y, alive: true }, { type: "F", x: x + 80, y, alive: true }];
      world.shots = [{ x, y, vx: 0, vy: 0, life: 1, dmg: 4, pierce: 2, hits: new Set(), style: "explosive" }];
      update(0.01);
      expect(world.enemies.map((e) => e.hp)).toEqual([96, 96, 100, Infinity, 100]);
      expect(world.pickups.map((p) => p.alive)).toEqual([false, true]);
      expect(world.shots).toHaveLength(0);
    });

    it("reflects a ricochet shot once off a wall", () => {
      const world = emptyWorld();
      world.grid[8][9] = "#";
      world.shots = [{ x: 8.5 * T, y: 8.5 * T, vx: 160, vy: 0, life: 2, dmg: 1, pierce: 0, hits: new Set(), style: "ricochet", bounces: 1 }];
      update(0.2);
      expect(world.shots).toHaveLength(1);
      expect(world.shots[0].vx).toBe(-160);
      expect(world.shots[0].bounces).toBe(0);
      expect(world.shots[0].x).toBeLessThan(9 * T);
      world.grid[8][7] = "#";
      update(0.2);
      expect(world.shots).toHaveLength(0);
    });

    it("detects fast shots hitting enemies and ricochets hitting enemies on their return", () => {
      const world = emptyWorld(), y = 8.5 * T;
      world.enemies = [enemy(8 * T, y)];
      world.shots = [{ x: 7.5 * T, y, vx: 580, vy: 0, life: 1, dmg: 4, pierce: 0, hits: new Set(), style: "explosive" }];
      update(0.05);
      expect(world.enemies[0].hp).toBe(96);
      world.enemies = [enemy(7.5 * T, y)];
      world.grid[8][9] = "#";
      world.shots = [{ x: 8.5 * T, y, vx: 320, vy: 0, life: 1, dmg: 3, pierce: 0, hits: new Set(), style: "ricochet", bounces: 1 }];
      update(0.2);
      expect(world.enemies[0].hp).toBe(97);
      expect(world.shots).toHaveLength(0);
    });

    it("does not destroy food spawned by the spawner an explosive shot just broke", () => {
      const world = emptyWorld();
      const g = { tx: 9, ty: 8, x: 9.5 * T, y: 8.5 * T, kind: "horde" as const, tier: 1, hp: 1, max: 1, t: 10, alive: true, hit: 0, n: 0 };
      world.gens = [g]; world.genAt.set(g.ty * world.cols + g.tx, g);
      world.p.ups.scavenger = 1;
      vi.spyOn(Math, "random").mockReturnValue(0.1);
      world.shots = [{ x: 8.5 * T, y: g.y, vx: 160, vy: 0, life: 1, dmg: 2, pierce: 0, hits: new Set(), style: "explosive" }];
      update(0.2);
      expect(g.alive).toBe(false);
      expect(world.pickups.some((k) => k.type === "F" && k.alive)).toBe(true);
    });

    it("protects only against the specified hazards while health drain remains", () => {
      const world = emptyWorld(), p = world.p, { x, y } = p;
      world.area = AREAS[1]; world.rockT = 100;
      world.p.ups = { surefooted: 1, antitoxin: 1, blastShield: 1 };
      world.pools.add(Math.floor(y / T) * world.cols + Math.floor(x / T));
      world.clouds = [{ x, y, t: 5, r: 40, seed: 0 }];
      world.traps = [{ x, y, tx: 5, ty: 5, hitE: new Set() }, { x, y, tx: 5, ty: 5, kind: "press", hitE: new Set() }];
      world.bombs = [{ sx: x, sy: y, tx: x, ty: y, t: 1, dur: 1 }];
      world.rocks = [{ x, y, t: 1, dur: 1 }];
      const hp = p.hp;
      updateHazards(0.5);
      expect(p.hp).toBe(hp);
      expect(p.slowF).toBe(1);
      world.enemyShots = [{ x, y, vx: 0, vy: 0, life: 1 }];
      updateHazards(0.01);
      expect(p.hp).toBeLessThan(hp);
      world.enemyShots = [];
      const beforeDrain = p.hp;
      update(1);
      expect(p.hp).toBe(beforeDrain - 1);
    });

    it("trades spawner XP for a chance of food and recharges ability only on potion use", () => {
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      const world = newFloor(), p = world.p, g = world.gens[0];
      vi.spyOn(Math, "random").mockReturnValue(0.1);
      p.ups.scavenger = 1; g.hp = 1;
      hitGen(g, 1);
      expect(p.xp).toBe(0);
      expect(world.pickups.some((k) => k.type === "F" && k.x === g.x && k.y === g.y)).toBe(true);
      world.coffins = []; world.gens = [];
      world.enemies = [enemy(p.x + 224, p.y, "reaper"), enemy(p.x + 225, p.y, "reaper")];
      p.ups.alchemist = 1; p.abilityCd = 4;
      usePotion();
      expect(p.abilityCd).toBe(0);
      expect(world.enemies.map((e) => e.dead)).toEqual([true, false]);
      p.abilityCd = 4; p.potions = 0;
      usePotion();
      expect(p.abilityCd).toBe(4);
    });
  });
});
