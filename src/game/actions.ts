import { C, T, reducedFlashing } from "./constants";
import { mobHealth } from "./difficulty";
import { pop, say, sayOnce } from "./narrator";
import { gainXp } from "./progression";
import { S } from "./state";
import type { Coffin, DamageSource, Enemy, EnemyType, Pop, Spawner } from "./types";
import { blocked, generalsLeft, openLifeDoor, solidAt } from "./world";

/**
 * Damage the player. Monster damage is scaled by armor and shows the red edge glow;
 * `raw` damage (drain, poison, reapers) ignores armor and adds no glow by itself.
 */
export function hurt(n: number, raw = false, source: DamageSource = raw ? "drain" : "grunt") {
  const p = S.p;
  if (!raw && p.dashT > 0) return;
  if (!raw && p.guardT > 0) n *= 0.5;
  const lost = raw ? n : n * p.st.armor;
  p.hp -= lost;
  S.hurtBy[source] = (S.hurtBy[source] ?? 0) + lost;
  if (raw) return;
  damagePop(n * p.st.armor);
  p.hurt = Math.min(1, p.hurt + n / 40);
  if (n >= 20) p.blink = 0.12;
}

let dmgPop: Pop | undefined, dmgTotal = 0;

/** One running damage label over the player: hits close together add to it instead of stacking new pops. */
function damagePop(n: number) {
  const p = S.p;
  if (dmgPop && dmgPop.t > 0.45 && S.pops.includes(dmgPop)) dmgTotal += n;
  else { dmgTotal = n; dmgPop = pop(p.x, p.y - 20, "", C.blood); }
  if (!dmgPop) return;
  dmgPop.text = `-${Math.ceil(dmgTotal)} health`;
}

const XP: Record<EnemyType, number> = { reaper: 15, lobber: 5, grunt: 3, biter: 1, boss: 80, archer: 6, shieldbearer: 6, summoner: 8, general: 30 };
const POINTS: Record<EnemyType, number> = { reaper: 250, lobber: 25, grunt: 10, biter: 5, boss: 1000, archer: 30, shieldbearer: 30, summoner: 50, general: 300 };

/** Champions and Generals soak potions instead of dying to them outright. */
const tough = (e: Enemy) => e.type === "boss" || e.type === "general";

export function killEnemy(e: Enemy) {
  if (e.dead) return;
  e.dead = true;
  S.kills++;
  if (e.type === "reaper") S.feedback.reapers++;
  // only notable kills get a label; a potion through a horde would otherwise stack dozens of pops
  if (e.type === "boss") pop(e.x, e.y - 12, "champion defeated", C.ink);
  else if (e.type === "reaper") pop(e.x, e.y - 12, "reaper defeated +250", C.wisp);
  if (e.type === "boss") {
    S.feedback.bosses++;
    S.bossDefeated = true;
    say("The champion falls. The area exit is open.");
  }
  if (e.type === "general") {
    S.generalKills++;
    pop(e.x, e.y - 12, "general slain +300", C.life);
    const left = generalsLeft();
    if (!S.lifeNeed) say("A General falls.");
    else if (left) say(`A General falls. ${left} more to break the life-force seal.`);
    else if (openLifeDoor()) say("The last General falls. The life-force door opens.");
  }
  // crypt: a third of grunts leave bones that rise again unless stomped
  if (e.type === "grunt" && S.area.style === "brick" && !e.risen && Math.random() < 0.35) S.bones.push({ x: e.x, y: e.y, t: 2.5 });
  gainXp(XP[e.type]);
  S.p.score += POINTS[e.type];
}

export function hitGen(g: Spawner, d: number) {
  if (!g.alive) return;
  g.hp -= d; g.hit = 0.12; S.p.score += 5;
  if (g.hp <= 0) {
    g.alive = false; S.p.score += 100; S.smashed++;
    if (S.p.ups.scavenger) {
      if (Math.random() < 0.3) S.pickups.push({ type: "F", x: g.x, y: g.y, alive: true });
    } else gainXp(10);
    pop(g.x, g.y, "+100", C.torch);
    const left = S.gens.filter((x) => x.alive).length;
    say(left ? `Spawner down. ${left} to go.` : "Every spawner is silent.");
  }
}

/** Crypt coffins: food 40%, gold 30%, an angry grunt 30%. */
export function hitCoffin(c: Coffin, d: number) {
  c.hp -= d; c.hit = 0.12;
  if (c.hp > 0) return;
  c.alive = false; S.p.score += 20;
  const r = Math.random();
  if (r < 0.4) { S.pickups.push({ type: "F", x: c.x, y: c.y, alive: true }); say("Something edible in that coffin."); }
  else if (r < 0.7) S.pickups.push({ type: "$", x: c.x, y: c.y, alive: true });
  else { S.enemies.push({ type: "grunt", r: 10, hp: mobHealth(2, S.depth), speed: 80, x: c.x, y: c.y, cd: 0.6, side: 1, dead: false }); say("That coffin was occupied."); }
}

/** Include a tile of padding for sprites that overlap the viewport edges. */
export const inView = (x: number, y: number) => {
  const c = S.cam;
  return !!c && x > c.x - T && x < c.x + c.w + T && y > c.y - T && y < c.y + c.h + T;
};

const SHOT_POTION_RADIUS = 150;
const POTION_RADIUS = SHOT_POTION_RADIUS * 2;

/** Potion: clears nearby enemies and hazards; only close spawners take damage. */
export function usePotion() {
  const p = S.p;
  if (p.potions <= 0) { say("No potions left."); return; }
  p.potions--;
  S.feedback.potions++;
  if (p.ups.alchemist) p.abilityCd = 0;
  S.flash = reducedFlashing() ? 0 : 0.45;
  const radius = POTION_RADIUS * (p.ups.alchemist ? 0.75 : 1);
  const inRange = (x: number, y: number) => Math.hypot(x - p.x, y - p.y) < radius;
  let n = 0, reaper = false, bossKilled = false, bossHit = false;
  for (const e of S.enemies) if (!e.dead && inRange(e.x, e.y)) {
    if (e.type === "reaper") reaper = true;
    if (tough(e)) {
      e.hp -= 25; e.hit = 0.12;
      if (e.hp <= 0) { killEnemy(e); if (e.type === "boss") bossKilled = true; }
      else if (e.type === "boss") bossHit = true;
    } else killEnemy(e);
    n++;
  }
  S.bombs = S.bombs.filter((b) => !inRange(b.tx, b.ty));
  S.balloons = S.balloons.filter((b) => !inRange(b.x, b.y));
  S.enemyShots = S.enemyShots.filter((s) => !inRange(s.x, s.y));
  S.clouds = S.clouds.filter((c) => !inRange(c.x, c.y));
  for (const g of S.gens) if (g.alive && Math.hypot(g.x - p.x, g.y - p.y) < SHOT_POTION_RADIUS) hitGen(g, 3);
  for (const c of S.coffins) if (c.alive && inRange(c.x, c.y)) hitCoffin(c, 3);
  S.bones = S.bones.filter((b) => !inRange(b.x, b.y));
  if (!bossKilled) say(bossHit ? "The champion staggers." : reaper ? "Death is undone." : n ? `The blast clears a path. ${n} down.` : "The blast fades.");
}

/** A shot potion on the floor goes off in a smaller radius. */
export function blast(x: number, y: number) {
  S.flash = reducedFlashing() ? 0 : 0.25;
  for (const e of S.enemies) if (!e.dead && Math.hypot(e.x - x, e.y - y) < SHOT_POTION_RADIUS) {
    if (tough(e)) {
      e.hp -= 15; e.hit = 0.12;
      if (e.hp <= 0) killEnemy(e);
    } else killEnemy(e);
  }
}

/** Spawn from a spawner onto a free neighbouring tile. Horde spawners send a biter pack every third spawn. */
export function spawnFrom(g: Spawner) {
  const opts: [number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    if (!solidAt(g.tx + dx, g.ty + dy)) opts.push([g.tx + dx, g.ty + dy]);
  }
  if (!opts.length) return;
  const [tx, ty] = opts[(Math.random() * opts.length) | 0];
  let list: EnemyType[];
  if (g.kind === "lobber") {
    if (S.enemies.filter((e) => e.den === g).length >= 3) return;
    list = ["lobber"];
  } else {
    const spawn = g.n++ % 6;
    list = spawn === 5 ? ["summoner"]
      : spawn === 4 ? ["shieldbearer"]
        : spawn % 3 === 2 ? (S.area.style === "desert" ? ["archer"] : ["biter", "biter", "biter"])
        : ["grunt"];
  }
  for (const type of list) {
    const base = type === "lobber" ? { r: 11, hp: 2, speed: 48, throwCd: 1 + Math.random() }
      : type === "archer" ? { r: 10, hp: 3, speed: 65, throwCd: 1 + Math.random() }
      : type === "biter" ? { r: 6, hp: 1, speed: 150 }
      : type === "shieldbearer" ? { r: 12, hp: 5, speed: 48 }
      : type === "summoner" ? { r: 11, hp: 3, speed: 46, summonCd: 2.5 }
      : { r: 10, hp: g.tier, speed: 62 + g.tier * 8 };
    const e: Enemy = {
      type, ...base, hp: mobHealth(base.hp, S.depth),
      x: tx * T + T / 2 + (Math.random() - 0.5) * 10, y: ty * T + T / 2 + (Math.random() - 0.5) * 10,
      cd: 0, side: Math.random() < 0.5 ? 1 : -1, dead: false, den: g,
    };
    if (type === "shieldbearer") {
      const dx = S.p.x - e.x, dy = S.p.y - e.y, d = Math.hypot(dx, dy) || 1;
      e.face = { x: dx / d, y: dy / d };
    }
    if (blocked(e)) continue;
    S.enemies.push(e);
    if (type === "biter") sayOnce("biter", "Ankle biters. Small, fast, and hungry.");
    if (type === "lobber") sayOnce("lobber", "Something is throwing from behind the walls.");
    if (type === "archer") sayOnce("archer", "Desert archers fire across quicksand. Keep moving.");
    if (type === "shieldbearer") sayOnce("shieldbearer", "Shieldbearers block frontal shots. Get around them.");
    if (type === "summoner") sayOnce("summoner", "Summoners call in grunts. Stop them before they finish.");
  }
}
