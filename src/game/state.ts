import { eventKindOf } from "../gen/events";
import { AREA, GENERAL as GENERAL_TILE, LEVERS, LIFE_DOOR, areaOf, buildFloor, lifeDoorNeed } from "../gen/generator";
import { AREAS, CLASSES, T, type ClassId } from "./constants";
import { BOSS, GENERAL, bossHealth, bossPattern, generalHealth } from "./difficulty";
import type { Challenge } from "./challenge";
import { HUNGER_DRAIN, type ModifierId, type TrailId } from "./meta";
import type { Carry, Coffin, Enemy, FloorEvent, Lever, Pickup, PickupType, PlayerStats, Spawner, Trap, Vec, World } from "./types";

/** The live floor. Reassigned by newFloor(); other modules read it through this live binding. */
export let S: World;

/** Pause only active play; other overlays own their state transitions. */
export function setPaused(paused: boolean): boolean {
  if (S.state !== (paused ? "play" : "paused")) return false;
  S.state = paused ? "paused" : "play";
  return true;
}

/** Choices made on the start screen. */
export const settings = {
  cls: "warden" as ClassId,
  /** Testing: which floor a fresh run starts on. */
  startDepth: 1,
  /** Seed for the next fresh run; null picks a random one. */
  seed: null as number | null,
  /** The seed of the run in progress. */
  runSeed: 0,
  /** Set while playing a daily or weekly challenge (always from floor 1). */
  challenge: null as Challenge | null,
  /** Opt-in starting modifier for this run (never set in challenge runs). */
  modifier: null as ModifierId | null,
  /** Cosmetic player trail; no effect on play. */
  trail: null as TrailId | null,
};

/** A fresh run's stats: the class's base stats, adjusted only by the run's (handicap) modifier. */
function freshStats(): PlayerStats {
  const st = baseStats(settings.cls);
  if (settings.modifier === "hunger") st.drain *= HUNGER_DRAIN;
  return st;
}

/** Fresh per-run stats for a class: its base stats plus upgrade-only defaults. */
export const baseStats = (cls: ClassId): PlayerStats => ({ ...CLASSES[cls], food: 100, drain: 1, split: 0, pierce: 0, blast: 48, bounces: 1 });

/** The floor's one champion. Its pattern comes from the area; health from the depth curve. */
export function makeChampion(depth: number, x: number, y: number): Enemy {
  const hp = bossHealth(depth), pattern = bossPattern(depth);
  const first = pattern === "brute" ? BOSS.brute.firstCharge : BOSS[pattern].firstCast;
  return {
    type: "boss", pattern, r: BOSS.radius, hp, maxHp: hp, speed: BOSS.speed, x, y, cd: 0, side: 1, dead: false,
    ...(pattern === "brute" ? { chargeCd: first } : { castCd: first }),
  };
}

/** A General: one per placed tile, asleep until the player comes within its aggro range. */
export function makeGeneral(depth: number, x: number, y: number): Enemy {
  const hp = generalHealth(depth);
  return { type: "general", r: GENERAL.radius, hp, maxHp: hp, speed: GENERAL.speed, x, y, cd: 0, side: 1, dead: false, awake: false, slamCd: GENERAL.slam.firstCd };
}

/** Build a floor. Without `carry` this starts a fresh run with a new seed. */
export function newFloor(carry?: Carry): World {
  const depth = carry ? carry.depth : settings.challenge ? 1 : settings.startDepth;
  if (!carry) settings.runSeed = settings.challenge?.seed ?? settings.seed ?? (Math.random() * 2 ** 31) >>> 0;
  const map = buildFloor((settings.runSeed + depth * 7919) >>> 0, depth);
  const rows = map.length, cols = map[0].length;
  const key = (x: number, y: number) => y * cols + x;

  const tentWall = new Set<number>(), tentFloor = new Set<number>();
  for (const [x0, y0, w, h] of map.tents ?? [])
    for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++)
      (x < x0 || x >= x0 + w || y < y0 || y >= y0 + h ? tentWall : tentFloor).add(key(x, y));

  const grid: string[][] = [], gens: Spawner[] = [], pickups: Pickup[] = [], reapers: Vec[] = [], generals: Vec[] = [];
  let lifeDoor = false;
  const levers: Lever[] = [], coffins: Coffin[] = [], traps: Trap[] = [], pools = new Set<number>();
  const conveyors = new Set<number>(), spores = new Set<number>(), hidden = new Set<number>();
  let start: Vec = { x: 48, y: 48 }, exit: Vec | null = null, event: FloorEvent | null = null;
  for (let y = 0; y < rows; y++) {
    const row: string[] = [], src = (map[y] || "").padEnd(cols, ".");
    for (let x = 0; x < cols; x++) {
      let c = src[x];
      if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) c = "#";
      const cx = x * T + T / 2, cy = y * T + T / 2;
      if (c === "P") { start = { x: cx, y: cy }; c = "."; }
      else if (c === "G" || c === "L") {
        const den = c === "L", tier = den ? 2 : 1 + ((x * 7 + y * 3) % 3);
        const delay = (0.5 + Math.random() * 2) * (areaOf(depth) === AREA.DESERT ? 0.45 : 1);
        gens.push({ tx: x, ty: y, x: cx, y: cy, kind: den ? "lobber" : "horde", tier, hp: tier * 3, max: tier * 3, t: delay, alive: true, hit: 0, n: 0 });
        c = ".";
      }
      else if (LEVERS.includes(c)) { levers.push({ id: LEVERS.indexOf(c), x: cx, y: cy, on: false }); c = "."; }
      else if (c === "S") { coffins.push({ tx: x, ty: y, x: cx, y: cy, hp: 3, alive: true, hit: 0 }); c = "."; }
      else if (c === "^") { traps.push({ tx: x, ty: y, x: cx, y: cy, hitE: new Set() }); c = "."; }
      else if (c === "~") { pools.add(key(x, y)); c = "."; }
      else if (c === "V") { conveyors.add(key(x, y)); c = "."; }
      else if (c === "M") { traps.push({ tx: x, ty: y, x: cx, y: cy, kind: "press", hitE: new Set() }); c = "."; }
      else if (c === "U") { spores.add(key(x, y)); c = "."; }
      else if (c === "H") { hidden.add(key(x, y)); }
      else if ("FOK$".includes(c)) { pickups.push({ type: c as PickupType, x: cx, y: cy, alive: true }); c = "."; }
      else if (c === "X") { exit = { x: cx, y: cy }; c = "."; }
      else if (c === "R") { reapers.push({ x: cx, y: cy }); c = "."; }
      else if (c === GENERAL_TILE) { generals.push({ x: cx, y: cy }); c = "."; }
      else if (c === LIFE_DOOR) lifeDoor = true;
      else if (eventKindOf(c)) { event = { kind: eventKindOf(c)!, tx: x, ty: y, x: cx, y: cy, used: false }; c = "."; }
      row.push(c);
    }
    grid.push(row);
  }

  // connected spike strips share one random phase so a strip rises together
  const tk = new Map(traps.map((t) => [key(t.tx, t.ty), t]));
  for (const t of traps) {
    if (t.ph !== undefined) continue;
    const ph = Math.random(), st = [t];
    t.ph = ph;
    while (st.length) {
      const a = st.pop()!;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = tk.get(key(a.tx + dx, a.ty + dy));
        if (n && n.ph === undefined) { n.ph = ph; st.push(n); }
      }
    }
  }

  const cls = CLASSES[settings.cls];
  S = {
    depth, area: AREAS[areaOf(depth)], cols, rows, mw: cols * T, mh: rows * T, grid,
    p: {
      x: start.x, y: start.y, r: 11,
      hp: carry ? carry.hp : cls.hp, maxHp: cls.hp, cls,
      st: carry ? carry.st : freshStats(),
      face: { x: 1, y: 0 }, cd: 0, keys: 0,
      potions: carry ? carry.potions : settings.modifier === "emptyFlask" ? 0 : 1, score: carry ? carry.score : 0,
      level: carry ? carry.level : 1, xp: carry ? carry.xp : 0, ups: carry ? carry.ups : {},
      hurt: 0, blink: 0, slowF: 1, cloudT: 0, poolT: 0,
      abilityCd: 0, guardT: 0, dashT: 0,
    },
    enemies: [
      ...reapers.map((r): Enemy => ({ type: "reaper", r: 12, hp: Infinity, speed: 72, x: r.x, y: r.y, cd: 0, side: 1, dead: false, fed: 0, awake: false })),
      ...generals.map((g) => makeGeneral(depth, g.x, g.y)),
    ],
    gens, genAt: new Map(gens.map((g) => [key(g.tx, g.ty), g])),
    pickups, levers, coffins, coffinAt: new Map(coffins.map((k) => [key(k.tx, k.ty), k])),
    traps, pools, conveyors, spores, hidden, tentWall, tentFloor, exit,
    shots: [], enemyShots: [], bombs: [], mines: [], balloons: [], clouds: [], rocks: [], bones: [], pops: [], booms: [], opening: [],
    cam: null, state: "ready",
    time: carry ? carry.time : 0, drain: 0, flash: 0,
    kills: carry ? carry.kills : 0, smashed: carry ? carry.smashed : 0, pending: carry ? carry.pending : 0,
    feedback: carry?.feedback ?? { tipQueue: [], tipTime: 0, food: 0, foodLost: 0, potions: 0, reapers: 0, gates: 0, keys: 0, bosses: 0 },
    said: {}, lockSay: 0, reaperTip: 0, rockT: 4, shelfT: 5, lightsT: 10, dark: false, flick: false,
    bossFloor: depth % 5 === 0, bossDefeated: false, hurtBy: {}, event, curse: false,
    lifeNeed: lifeDoor ? Math.min(lifeDoorNeed(depth), generals.length) : 0, generalKills: 0,
  };
  if (S.bossFloor && exit) {
    const tx = Math.floor(exit.x / T), ty = Math.floor(exit.y / T);
    const candidates: [number, number][] = [];
    for (let radius = 1; radius <= 3; radius++)
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === radius) candidates.push([tx + dx, ty + dy]);
    const [bx, by] = candidates.find(([x, y]) =>
      grid[y]?.[x] === "." &&
      [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) =>
        grid[y + dy]?.[x + dx] === "." &&
        !gens.some((g) => g.tx === x + dx && g.ty === y + dy) &&
        !coffins.some((c) => c.tx === x + dx && c.ty === y + dy) &&
        !traps.some((t) => t.tx === x + dx && t.ty === y + dy) &&
        !pools.has((y + dy) * cols + x + dx),
      )) &&
      !pickups.some((k) => Math.floor(k.x / T) === x && Math.floor(k.y / T) === y),
    ) ?? [tx, ty];
    S.enemies.push(makeChampion(depth, bx * T + T / 2, by * T + T / 2));
  }
  return S;
}
