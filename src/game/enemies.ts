import { BALLOONS, T } from "./constants";
import { hurt } from "./actions";
import { BOSS, GENERAL, mobDamage, mobHealth } from "./difficulty";
import { say, sayOnce } from "./narrator";
import { S } from "./state";
import type { Enemy } from "./types";
import { blocked, move, solidAt } from "./world";
import { highTide, inAstralBeam } from "./area-mechanics";

/** Per-enemy context computed once per frame. */
interface Ctx { dt: number; dx: number; dy: number; d: number; ux: number; uy: number; sp: number }

export function updateEnemies(dt: number) {
  const p = S.p;
  for (const e of S.enemies) {
    if (e.dead) continue;
    e.cd -= dt;
    e.hit = Math.max(0, (e.hit || 0) - dt);
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    // dormant when far away; Generals notice the player from further off and chase until leashed
    if (d > (e.type === "general" ? (e.awake ? GENERAL.leash : GENERAL.aggro) : 16) * T) { if (e.type === "general") e.awake = false; continue; }
    const empowered = S.area.style === "observatory" && inAstralBeam(e.x, e.y, S.mw, S.mh, S.time);
    const drowned = S.area.style === "archive" && e.type === "grunt" && highTide(S.time);
    const c: Ctx = { dt, dx, dy, d, ux: dx / d, uy: dy / d, sp: e.speed * dt * (empowered ? 1.5 : drowned ? 1.25 : 1) };
    if (S.area.style === "hollow" && e.type !== "reaper" && e.type !== "boss" && e.type !== "general") {
      e.sporeCd = (e.sporeCd ?? 3) - dt;
      if (e.sporeCd <= 0) {
        e.sporeCd = 5;
        const tx = Math.floor(e.x / T), ty = Math.floor(e.y / T);
        const neighbours = [[1, 0], [0, 1], [-1, 0], [0, -1]];
        const spot = neighbours.find(([dx, dy]) =>
          S.grid[ty + dy]?.[tx + dx] === "." &&
          !solidAt(tx + dx, ty + dy) &&
          Math.hypot(S.p.x - (tx + dx + 0.5) * T, S.p.y - (ty + dy + 0.5) * T) >= T);
        if (spot) S.spores.add((ty + spot[1]) * S.cols + tx + spot[0]);
      }
    }
    if (e.type === "boss") boss(e, c);
    else if (e.type === "general") general(e, c);
    else if (e.type === "reaper") reaper(e, c);
    else if (e.type === "lobber") lobber(e, c);
    else if (e.type === "archer") archer(e, c);
    else if (e.type === "shieldbearer") shieldbearer(e, c);
    else if (e.type === "summoner") summoner(e, c);
    else if (e.type === "biter") biter(e, c);
    else grunt(e, c);
  }
  separate();
}

function archer(e: Enemy, c: Ctx) {
  const steps = Math.ceil(c.d / (T / 2));
  let clear = true;
  for (let i = 1; i < steps; i++) {
    const x = e.x + c.dx * i / steps, y = e.y + c.dy * i / steps;
    if (solidAt(Math.floor(x / T), Math.floor(y / T), true)) { clear = false; break; }
  }
  if (!clear || c.d > 11 * T) chaseStep(e, c);
  else if (c.d < 3 * T) {
    move(e, -c.ux * c.sp, 0);
    move(e, 0, -c.uy * c.sp);
  }
  e.throwCd = (e.throwCd ?? 1) - c.dt;
  e.wind = Math.max(0, (e.wind || 0) - c.dt);
  if (clear && c.d < 12 * T && e.throwCd <= 0) {
    e.throwCd = 2;
    e.wind = 0.25;
    S.enemyShots.push({ x: e.x + c.ux * (e.r + 4), y: e.y + c.uy * (e.r + 4), vx: c.ux * 260, vy: c.uy * 260, life: 1.6 });
  }
}

/** Champions: one shared contact hit and enrage phase, then a pattern-specific attack. */
function boss(e: Enemy, c: Ctx) {
  if (!e.enraged && e.hp <= (e.maxHp ?? e.hp) * BOSS.enrageAt) {
    e.enraged = true;
    S.booms.push({ x: e.x, y: e.y, t: 0.35 });
    sayOnce("enrage", "The champion is enraged. It attacks faster now.");
  }
  if (e.pattern === "warlock") warlock(e, c);
  else if (e.pattern === "brood") brood(e, c);
  else brute(e, c);
  const d = Math.hypot(S.p.x - e.x, S.p.y - e.y);
  if (d < e.r + S.p.r + 1 && e.cd <= 0) { hurt(mobDamage(BOSS.contact, S.depth), false, "boss"); e.cd = BOSS.contactCd; }
}

/** Single-spawn guardian of a life-force door: heavy contact hits plus a telegraphed ground slam up close. */
function general(e: Enemy, c: Ctx) {
  const k = GENERAL.slam;
  if (!e.awake) {
    e.awake = true;
    sayOnce("general", S.lifeNeed ? "A General has seen you. Its life force seals the warded door." : "A General has seen you.");
  }
  e.slamCd = (e.slamCd ?? k.firstCd) - c.dt;
  if (e.slamWind !== undefined) {
    e.slamWind -= c.dt;
    e.wind = Math.max(0, e.slamWind);
    if (e.slamWind <= 0) {
      e.slamWind = undefined;
      e.slamCd = k.cd;
      S.booms.push({ x: e.x, y: e.y, t: 0.35 });
      if (Math.hypot(S.p.x - e.x, S.p.y - e.y) < k.radius * T + S.p.r) hurt(mobDamage(k.damage, S.depth), false, "general");
    }
    return; // plants its feet while winding up
  }
  if (e.slamCd <= 0 && c.d < k.range * T) {
    e.slamWind = k.wind;
    sayOnce("slam", "The General raises its weapon. Back away before it lands.");
    return;
  }
  chaseStep(e, c);
  if (touching(e, c) && e.cd <= 0) { hurt(mobDamage(GENERAL.contact, S.depth), false, "general"); e.cd = GENERAL.contactCd; }
}

/** Telegraphed straight-line charge. */
function brute(e: Enemy, c: Ctx) {
  const k = BOSS.brute;
  e.chargeCd = (e.chargeCd ?? k.firstCharge) - c.dt;
  if (e.chargeWind !== undefined) {
    e.chargeWind -= c.dt;
    e.wind = Math.max(0, e.chargeWind);
    if (e.chargeWind <= 0) { e.chargeWind = undefined; e.chargeT = k.dur; }
  } else if ((e.chargeT || 0) > 0) {
    const v = (e.enraged ? k.enragedChargeSpeed : k.chargeSpeed) * c.dt;
    move(e, (e.chargeX || 0) * v, 0);
    move(e, 0, (e.chargeY || 0) * v);
    e.chargeT = (e.chargeT || 0) - c.dt;
    if (e.chargeT <= 0) e.chargeCd = e.enraged ? k.enragedChargeCd : k.chargeCd;
  } else if (e.chargeCd <= 0) {
    e.chargeWind = k.wind;
    e.chargeX = c.ux;
    e.chargeY = c.uy;
    sayOnce("boss", "The champion winds up a charge. Get clear.");
  } else {
    chaseStep(e, { ...c, sp: c.sp * 0.8 });
  }
}

/** Shared cast timer for ranged champions: count down, telegraph for `wind`, then fire `act`. */
function cast(e: Enemy, c: Ctx, k: { castCd: number; enragedCastCd: number; wind: number; firstCast: number }, act: () => void) {
  if (e.castWind !== undefined) {
    e.castWind -= c.dt;
    e.wind = Math.max(0, e.castWind);
    if (e.castWind <= 0) { e.castWind = undefined; act(); e.castCd = e.enraged ? k.enragedCastCd : k.castCd; }
    return true;
  }
  e.castCd = (e.castCd ?? k.firstCast) - c.dt;
  if (e.castCd <= 0) e.castWind = k.wind;
  return false;
}

/** Keeps four to seven tiles away and fires rings of bolts. Walls stop them, so cover works. */
function warlock(e: Enemy, c: Ctx) {
  const k = BOSS.warlock;
  const casting = cast(e, c, k, () => {
    const n = e.enraged ? k.enragedBolts : k.bolts, offset = Math.atan2(c.uy, c.ux) + (e.enraged ? Math.PI / n : 0);
    for (let i = 0; i < n; i++) {
      const a = offset + (i / n) * Math.PI * 2;
      S.enemyShots.push({ x: e.x + Math.cos(a) * (e.r + 4), y: e.y + Math.sin(a) * (e.r + 4), vx: Math.cos(a) * k.boltSpeed, vy: Math.sin(a) * k.boltSpeed, life: k.boltLife, src: "champion bolt" });
    }
  });
  if (e.castWind !== undefined) sayOnce("warlock", "The champion gathers a ring of bolts. Break line of sight.");
  if (casting) return;
  if (c.d > 7 * T) chaseStep(e, { ...c, sp: c.sp * 0.9 });
  else if (c.d < 4 * T) { move(e, -c.ux * c.sp, 0); move(e, 0, -c.uy * c.sp); }
  else { move(e, -c.uy * c.sp * e.side * 0.5, 0); if (!move(e, 0, c.ux * c.sp * e.side * 0.5)) e.side *= -1; }
}

/** Lumbers after the player and calls in capped biter broods. */
function brood(e: Enemy, c: Ctx) {
  const k = BOSS.brood;
  const casting = cast(e, c, k, () => {
    const live = S.enemies.filter((m) => !m.dead && m.minion).length;
    const n = Math.min(e.enraged ? k.enragedBrood : k.brood, k.maxBrood - live);
    for (let i = 0; i < n; i++) spawnMinion(e);
  });
  if (e.castWind !== undefined) sayOnce("brood", "The champion calls its brood. Thin them out.");
  if (!casting) chaseStep(e, { ...c, sp: c.sp * 0.7 });
}

/** A biter on a free tile next to the champion, never on the player. */
function spawnMinion(e: Enemy) {
  if (S.enemies.length >= 130) return;
  const tx = Math.floor(e.x / T), ty = Math.floor(e.y / T), spots: [number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const x = (tx + dx + 0.5) * T, y = (ty + dy + 0.5) * T;
    if (blocked({ x, y, r: 6 }) || Math.hypot(x - S.p.x, y - S.p.y) < 1.5 * T) continue;
    if (S.enemies.some((m) => !m.dead && Math.hypot(x - m.x, y - m.y) < 12)) continue;
    spots.push([x, y]);
  }
  if (!spots.length) return;
  const [x, y] = spots[(Math.random() * spots.length) | 0];
  S.enemies.push({ type: "biter", r: 6, hp: mobHealth(1, S.depth), speed: 150, x, y, cd: 0.4, side: 1, dead: false, minion: true, mode: "chase", mt: 1.2 });
  S.booms.push({ x, y, t: 0.2 });
}

const touching = (e: Enemy, c: Ctx) => c.d < e.r + S.p.r + 1;

function chaseStep(e: Enemy, c: Ctx) {
  const a = move(e, c.ux * c.sp, 0), b = move(e, 0, c.uy * c.sp);
  if (!a && !b) move(e, -c.uy * c.sp * e.side, c.ux * c.sp * e.side); // slide along walls
}

function grunt(e: Enemy, c: Ctx) {
  chaseStep(e, c);
  if (touching(e, c) && e.cd <= 0) { hurt(mobDamage(8, S.depth)); e.cd = 0.6; }
}

function shieldbearer(e: Enemy, c: Ctx) {
  const angle = Math.atan2(e.face?.y ?? c.uy, e.face?.x ?? c.ux);
  const target = Math.atan2(c.uy, c.ux);
  const delta = Math.atan2(Math.sin(target - angle), Math.cos(target - angle));
  const turned = angle + Math.max(-2.4 * c.dt, Math.min(2.4 * c.dt, delta));
  e.face = { x: Math.cos(turned), y: Math.sin(turned) };
  chaseStep(e, { ...c, sp: c.sp * 0.85 });
  if (touching(e, c) && e.cd <= 0) { hurt(mobDamage(7, S.depth), false, "shieldbearer"); e.cd = 0.8; }
}

function summoner(e: Enemy, c: Ctx) {
  if (c.d > 7 * T) chaseStep(e, { ...c, sp: c.sp * 0.75 });
  else if (c.d < 4 * T) {
    move(e, -c.ux * c.sp, 0);
    move(e, 0, -c.uy * c.sp);
  }

  if (e.summonWind !== undefined) {
    e.summonWind -= c.dt;
    if (e.summonWind <= 0) {
      summonGrunt(e);
      e.summonWind = undefined;
      e.summonCd = 4;
    }
  } else {
    e.summonCd = (e.summonCd ?? 3) - c.dt;
    if (e.summonCd <= 0) e.summonWind = 0.8;
  }
}

function summonGrunt(e: Enemy) {
  if (S.enemies.length >= 130 || S.enemies.filter((mob) => !mob.dead && mob.summoned).length >= 4) return;
  const tx = Math.floor(e.x / T), ty = Math.floor(e.y / T);
  const spots: [number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const x = (tx + dx + 0.5) * T, y = (ty + dy + 0.5) * T;
    if (blocked({ x, y, r: 10 }) || Math.hypot(x - S.p.x, y - S.p.y) < 2 * T) continue;
    if (S.enemies.some((mob) => !mob.dead && Math.hypot(x - mob.x, y - mob.y) < 18)) continue;
    spots.push([tx + dx, ty + dy]);
  }
  if (!spots.length) return;
  const [x, y] = spots[(Math.random() * spots.length) | 0];
  const grunt: Enemy = {
    type: "grunt", r: 8, hp: mobHealth(1, S.depth), speed: 68,
    x: (x + 0.5) * T, y: (y + 0.5) * T,
    cd: 0.5, side: 1, dead: false, summoned: true,
  };
  S.enemies.push(grunt);
  S.booms.push({ x: grunt.x, y: grunt.y, t: 0.25 });
}

/** Immune to shots; drains depth-scaled raw health 4x/sec, vanishes after feeding 180. Catacombs: drifts through walls. */
function reaper(e: Enemy, c: Ctx) {
  const p = S.p;
  e.ping = Math.max(0, (e.ping || 0) - c.dt);
  if (!e.awake) {
    if (c.d >= 8 * T) return;
    e.awake = true;
    sayOnce("reaper", S.area.style === "bone" ? "Death walks through walls here." : "Death is awake.");
  }
  if (S.area.style === "bone") {
    e.x = Math.max(T, Math.min(S.mw - T, e.x + c.ux * c.sp * 0.85));
    e.y = Math.max(T, Math.min(S.mh - T, e.y + c.uy * c.sp * 0.85));
    e.inWall = solidAt(Math.floor(e.x / T), Math.floor(e.y / T));
  } else chaseStep(e, c);
  if (touching(e, c) && e.cd <= 0) {
    const damage = mobDamage(15, S.depth);
    hurt(damage, true, "reaper");
    p.hurt = Math.min(1, p.hurt + 0.25);
    e.cd = 0.25;
    e.fed = (e.fed || 0) + damage;
    if (e.fed >= 180) { e.dead = true; S.booms.push({ x: e.x, y: e.y, t: 0.35 }); say("Death has had its fill. For now."); }
  }
}

/** Keeps 4-6 tiles away and throws over walls: bombs normally, homing balloons at the carnival. */
function lobber(e: Enemy, c: Ctx) {
  const p = S.p;
  let mx: number, my: number;
  if (c.d > 6 * T) { mx = c.ux; my = c.uy; }
  else if (c.d < 4 * T) { mx = -c.ux; my = -c.uy; }
  else { mx = -c.uy * e.side * 0.6; my = c.ux * e.side * 0.6; }
  if (!move(e, mx * c.sp, 0)) e.side *= -1;
  move(e, 0, my * c.sp);
  e.throwCd = (e.throwCd ?? 1) - c.dt;
  e.wind = Math.max(0, (e.wind || 0) - c.dt);
  if (e.throwCd <= 0 && c.d < 9 * T) {
    e.throwCd = 2.2 + Math.random() * 1.2;
    e.wind = 0.25;
    if (S.area.carnival) {
      S.balloons.push({ x: e.x, y: e.y - 4, vx: c.ux * 30, vy: c.uy * 30, t: 7, c: BALLOONS[(Math.random() * 4) | 0] });
      sayOnce("balloon", "Balloons. Pop them before they reach you.");
    } else S.bombs.push({ sx: e.x, sy: e.y, tx: p.x + (Math.random() - 0.5) * 30, ty: p.y + (Math.random() - 0.5) * 30, t: 0, dur: 1.15 });
  }
}

function biter(e: Enemy, c: Ctx) {
  if (S.area.carnival) return windUp(e, c);
  if (S.area.style === "rock") burrow(e, c);
  wanderChase(e, c);
}

/** Carnival: march in straight lines, bounce off walls, re-aim every couple of seconds. */
function windUp(e: Enemy, c: Ctx) {
  e.mt = (e.mt ?? Math.random() * 2) - c.dt;
  if (e.hd === undefined) e.hd = Math.random() * 6.283;
  if (e.mt <= 0) { e.mt = 2 + Math.random() * 1.5; e.hd = Math.atan2(c.dy, c.dx) + (Math.random() - 0.5) * 0.5; }
  const bs = c.sp * 0.8;
  if (!move(e, Math.cos(e.hd) * bs, 0)) e.hd = Math.PI - e.hd;
  if (!move(e, 0, Math.sin(e.hd) * bs)) e.hd = -e.hd;
  if (touching(e, c) && e.cd <= 0) { hurt(mobDamage(3, S.depth), false, "biter"); e.cd = 0.3; e.hd += Math.PI; }
  sayOnce("windup", "Wind-up toys. They march straight and bounce.");
}

/** Caverns: dig under the floor (can't be shot or bite), then pop up near the player. */
function burrow(e: Enemy, c: Ctx) {
  e.bt = (e.bt ?? 1 + Math.random() * 3) - c.dt;
  if (!e.under && e.bt <= 0 && c.d > 3 * T) {
    e.under = true; e.bt = 1.5 + Math.random() * 1.5; e.mode = "chase"; e.mt = e.bt;
    sayOnce("burrow", "Something is tunneling under the floor.");
  } else if (e.under && (e.bt <= 0 || c.d < 1.2 * T)) {
    e.under = false; e.bt = 2 + Math.random() * 3;
    S.booms.push({ x: e.x, y: e.y, t: 0.25 });
    e.mode = "chase"; e.mt = 0.8;
  }
}

/** Default biter mood cycle: wander -> notice and chase in a weaving rush -> scatter -> wander. */
function wanderChase(e: Enemy, c: Ctx) {
  const { dx, dy, d, dt } = c;
  e.mt = (e.mt ?? 0) - dt;
  if (e.mode === undefined) { e.mode = "wander"; e.hd = Math.random() * 6.283; }
  let hd = e.hd ?? 0;
  if (e.mode === "wander") {
    if (e.mt <= 0) {
      e.mt = 0.3 + Math.random() * 0.8;
      hd = d > 9 * T && Math.random() < 0.5 ? Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.6 : Math.random() * 6.283;
    }
    hd += (Math.random() - 0.5) * 4 * dt;
    if (d < 5 * T && Math.random() < dt * 1.2) { e.mode = "chase"; e.mt = 1 + Math.random() * 1.5; }
  } else if (e.mode === "chase") {
    hd = Math.atan2(dy, dx) + Math.sin(S.time * 9 + e.x * 0.1) * 0.5;
    if (e.mt <= 0) { e.mode = "scatter"; e.mt = 0.4 + Math.random() * 0.6; hd = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 1.5; }
  } else if (e.mt <= 0) { e.mode = "wander"; e.mt = 0; }
  const bs = c.sp * (e.mode === "wander" ? 0.55 : 1) * (e.under ? 1.25 : 1);
  const okx = move(e, Math.cos(hd) * bs, 0), oky = move(e, 0, Math.sin(hd) * bs);
  if (!okx || !oky) hd += Math.PI * (0.5 + Math.random());
  e.hd = hd;
  if (!e.under && touching(e, c) && e.cd <= 0) {
    hurt(mobDamage(3, S.depth), false, "biter"); e.cd = 0.3;
    if (Math.random() < 0.35) { e.mode = "scatter"; e.mt = 0.5 + Math.random() * 0.5; e.hd = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 1.2; }
  }
}

/** Push overlapping enemies apart and drop the dead. */
function separate() {
  const live = S.enemies.filter((e) => !e.dead);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const A = live[i], B = live[j];
    const dx = B.x - A.x, m = A.r + B.r - 2;
    if (Math.abs(dx) >= m) continue;
    const dy = B.y - A.y;
    if (Math.abs(dy) >= m) continue;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < m) { const k = (m - d) / 2 / d; move(A, -dx * k, -dy * k); move(B, dx * k, dy * k); }
  }
  S.enemies = live;
}
