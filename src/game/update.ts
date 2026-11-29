import { GATES, LIFE_DOOR } from "../gen/generator";
import { BOSS_TIP, C, HP_CRIT, HP_LOW, PAIR, T } from "./constants";
import { updateMines, useAbility } from "./abilities";
import { blast, hitCoffin, hitGen, hurt, killEnemy, spawnFrom, usePotion } from "./actions";
import { updateEnemies } from "./enemies";
import { EVENT_COST, updateEvent } from "./floor-events";
import { bossClear, nextFloor, endRun } from "./flow";
import { updateHazards } from "./hazards";
import { input, touchAim, touchRadius } from "./input";
import { pop, say, sayOnce, tickNarrator, tipSeen, tutorial } from "./narrator";
import { openLevelUp } from "./progression";
import { gameSettings } from "./settings";
import { S } from "./state";
import type { Shot } from "./types";
import { movePlayer, solidAt } from "./world";

/** Advance the game by dt seconds only during active play. */
export function update(dt: number) {
  if (S.state !== "play") return;
  if (S.pending > 0) { openLevelUp(); return; }
  const p = S.p;
  S.time += dt;

  // health is the clock: 1/sec, ignores armor (Slow burn upgrade lowers it)
  S.drain += dt * p.st.drain;
  while (S.drain >= 1) { S.drain -= 1; hurt(1, true); }

  updatePlayer(dt);
  encounterTips();
  updateShots(dt);
  updateMines(dt);
  for (const c of S.coffins) c.hit = Math.max(0, c.hit - dt);
  updateSpawners(dt);
  updateEnemies(dt);
  updateHazards(dt);
  updateLeversAndPickups();
  updateEvent();
  healthWarnings();
  updateEffects(dt);

  if (S.exit && Math.hypot(S.exit.x - p.x, S.exit.y - p.y) < 18) {
    if (S.bossFloor) {
      if (S.bossDefeated) { bossClear(); return; }
    } else { nextFloor(); return; }
  }
  if (p.hp <= 0) { p.hp = 0; endRun(false); }
}

function updatePlayer(dt: number) {
  const p = S.p, k = input.keys;
  let ix = 0, iy = 0;
  if (k.has("d") || k.has("arrowright")) ix++;
  if (k.has("a") || k.has("arrowleft")) ix--;
  if (k.has("s") || k.has("arrowdown")) iy++;
  if (k.has("w") || k.has("arrowup")) iy--;
  if (input.joy) { ix += (input.joy.x - input.joy.ox) / touchRadius(); iy += (input.joy.y - input.joy.oy) / touchRadius(); }
  input.aimDirection = gameSettings.aimStyle === "pointer" ? touchAim(input.aimJoy) : null;
  const L = Math.hypot(ix, iy);
  if (L > 0.25) {
    tutorial("fire", "Aim with the mouse or right touch drag. Fire with Space, J, mouse, or FIRE.");
    const n = Math.min(L, 1);
    ix /= L; iy /= L;
    if (gameSettings.aimStyle === "movement" || (!input.aim && !input.aimDirection)) p.face = { x: ix, y: iy };
    const sp = p.st.speed * p.slowF * n * dt;
    movePlayer(ix * sp, 0);
    movePlayer(0, iy * sp);
  }
  if (input.aimDirection) p.face = input.aimDirection;
  else if (gameSettings.aimStyle === "pointer" && input.aim) {
    const ax = input.aim.x - p.x, ay = input.aim.y - p.y, m = Math.hypot(ax, ay);
    if (m > 1) p.face = { x: ax / m, y: ay / m };
  }
  p.abilityCd = Math.max(0, p.abilityCd - dt);
  p.guardT = Math.max(0, p.guardT - dt);
  p.dashT = Math.max(0, p.dashT - dt);
  if (input.abilityReq) {
    input.abilityReq = false;
    useAbility(p);
  }
  p.cd -= dt;
  const firing = k.has(" ") || k.has("j") || input.fireTouch || input.fireMouse;
  if (firing && p.cd <= 0) {
    const s = p.st;
    p.cd = s.cd;
    const base = Math.atan2(p.face.y, p.face.x);
    for (let i = -s.split; i <= s.split; i++) {
      const a = base + i * 0.16, cx = Math.cos(a), cy = Math.sin(a);
      const style = p.ups.explosive ? "explosive" : p.ups.ricochet ? "ricochet" : undefined;
      S.shots.push({ x: p.x + cx * 13, y: p.y + cy * 13, vx: cx * s.shotSpeed, vy: cy * s.shotSpeed, life: s.life, dmg: s.dmg * (style === "ricochet" ? 0.75 : 1), pierce: s.pierce, hits: new Set(), style, bounces: style === "ricochet" ? s.bounces : 0 });
    }
  }
  if (input.potionReq) { input.potionReq = false; usePotion(); }
  p.hurt = Math.max(0, p.hurt - dt * 1.5);
  p.blink = Math.max(0, p.blink - dt);
}

function encounterTips() {
  const p = S.p;
  const near = (x: number, y: number, distance = 5 * T) => Math.hypot(x - p.x, y - p.y) < distance;
  const px = Math.floor(p.x / T), py = Math.floor(p.y / T);
  let gateNearby = false, lifeNearby = false;
  const gateTip = !tipSeen("gate"), lifeTip = S.lifeNeed > 0 && !tipSeen("lifedoor");
  if (gateTip || lifeTip) {
    for (let y = py - 5; y <= py + 5; y++) for (let x = px - 5; x <= px + 5; x++) {
      const tile = S.grid[y]?.[x];
      if (!tile || !near((x + 0.5) * T, (y + 0.5) * T)) continue;
      if (gateTip && GATES.includes(tile)) gateNearby = true;
      if (lifeTip && tile === LIFE_DOOR) lifeNearby = true;
    }
  }
  if (S.gens.some((g) => g.alive && near(g.x, g.y)))
    tutorial("spawner", "Shoot spawners to stop the monsters they produce.");
  if (S.coffins.some((c) => c.alive && near(c.x, c.y)))
    tutorial("coffin", "Shoot coffins for supplies, but beware what may emerge.");
  if (gateNearby || S.levers.some((l) => !l.on && near(l.x, l.y)))
    tutorial("gate", "Walk over a lever to open its matching numbered gate.");
  if (S.pickups.some((k) => k.alive && k.type === "F" && near(k.x, k.y)))
    tutorial("food", "Walk over food to restore health. Shots destroy it.");
  if (S.pickups.some((k) => k.alive && k.type === "K" && near(k.x, k.y)))
    tutorial("key", "Collect keys and walk into locked doors to spend them.");
  if (S.pickups.some((k) => k.alive && k.type === "O" && near(k.x, k.y)))
    tutorial("potion", "Press K or POT to blast nearby enemies and hazards. Shooting a potion triggers a smaller blast.");
  if (S.enemies.some((e) => !e.dead && e.type === "reaper" && near(e.x, e.y, 10 * T)))
    tutorial("reaper", "Reapers ignore shots and drain health. Press K or POT when one is near.");
  if (lifeNearby)
    tutorial("lifedoor", "Life-force doors open only once enough of the floor's Generals are slain.");
  if (S.enemies.some((e) => !e.dead && e.type === "general" && e.awake))
    tutorial("general", "Generals hit hard and soak potions. Back off when one raises its weapon.");
  if (S.enemies.some((e) => !e.dead && e.type === "boss" && near(e.x, e.y, 12 * T)))
    tutorial("boss", BOSS_TIP);
}

function updateShots(dt: number) {
  for (const s of S.shots) {
    s.life -= dt;
    if (s.life <= 0) { s.dead = true; continue; }
    const steps = s.style ? Math.max(1, Math.ceil(Math.hypot(s.vx, s.vy) * dt / 8)) : 1;
    for (let i = 0; i < steps && !s.dead; i++) {
      const nx = s.x + s.vx * dt / steps, ny = s.y + s.vy * dt / steps;
      const tx = Math.floor(nx / T), ty = Math.floor(ny / T);
      if (s.style === "ricochet" && s.bounces && solidAt(tx, ty, true)) {
        const c = S.grid[ty]?.[tx];
        if (c && "#tH".includes(c)) {
          const hitX = solidAt(tx, Math.floor(s.y / T), true);
          const hitY = solidAt(Math.floor(s.x / T), ty, true);
          if (hitX || !hitY) s.vx = -s.vx;
          if (hitY || !hitX) s.vy = -s.vy;
          s.bounces--;
          continue;
        }
      }
      s.x = nx; s.y = ny;
      hitShot(s);
    }
  }
  S.shots = S.shots.filter((s) => !s.dead);
}

function hitShot(s: Shot) {
  const tx = Math.floor(s.x / T), ty = Math.floor(s.y / T);
  if (solidAt(tx, ty, true)) {
    const key = ty * S.cols + tx;
    if (s.style === "explosive") explodeShot(s);
    const g = S.genAt.get(key); if (g && g.alive) hitGen(g, s.dmg);
    const cf = S.coffinAt.get(key); if (cf && cf.alive) hitCoffin(cf, s.dmg);
    s.dead = true;
    return;
  }
  // friendly fire on pickups: food is destroyed, potions go off
  for (const k of S.pickups) {
    if (!k.alive || (k.type !== "F" && k.type !== "O")) continue;
    if (Math.hypot(k.x - s.x, k.y - s.y) >= 12) continue;
    if (s.style === "explosive") { explodeShot(s); s.dead = true; break; }
    k.alive = false; s.dead = true;
    if (k.type === "F") { S.feedback.foodLost++; say("Food destroyed! Find another before health runs out."); pop(k.x, k.y, "food lost", C.blood); }
    else { blast(k.x, k.y); say("Shot a potion. It went off anyway."); }
    break;
  }
  if (s.dead) return;
  for (const b of S.balloons)
    if (!b.dead && Math.hypot(b.x - s.x, b.y - s.y) < 11) { b.dead = true; s.dead = true; S.p.score += 2; S.booms.push({ x: b.x, y: b.y, t: 0.2 }); if (s.style === "explosive") explodeShot(s); break; }
  if (s.dead) return;
  for (const e of S.enemies) {
    if (e.dead || Math.hypot(e.x - s.x, e.y - s.y) >= e.r + 3) continue;
    if (e.under) continue;
    if (s.hits.has(e)) continue;
    if (s.style === "explosive") {
      if (e.type === "reaper" && S.time > S.reaperTip) { S.reaperTip = S.time + 6; say("Shots won't touch it. Use a potion."); }
      explodeShot(s); s.dead = true; break;
    }
    if (e.type === "reaper") {
      e.ping = 0.2; s.dead = true;
      if (S.time > S.reaperTip) { S.reaperTip = S.time + 6; say("Shots won't touch it. Use a potion."); }
      break;
    }
    if (e.type === "shieldbearer") {
      const dx = S.p.x - e.x, dy = S.p.y - e.y, d = Math.hypot(dx, dy) || 1;
      const face = e.face ?? { x: dx / d, y: dy / d };
      const speed = Math.hypot(s.vx, s.vy) || 1;
      if ((face.x * -s.vx + face.y * -s.vy) / speed > 0.5) {
        e.hit = 0.08;
        s.dead = true;
        break;
      }
    }
    s.hits.add(e);
    e.hp -= s.dmg; e.hit = 0.08;
    if (s.pierce > 0) s.pierce--; else s.dead = true;
    if (e.hp <= 0) killEnemy(e);
    if (s.dead) break;
  }
}

function explodeShot(s: Shot) {
  const radius = S.p.st.blast;
  S.booms.push({ x: s.x, y: s.y, t: 0.25 });
  for (const e of S.enemies) {
    if (e.dead || e.under || e.type === "reaper" || Math.hypot(e.x - s.x, e.y - s.y) >= radius + e.r) continue;
    e.hp -= s.dmg; e.hit = 0.08;
    if (e.hp <= 0) killEnemy(e);
  }
  for (const k of S.pickups) {
    if (!k.alive || (k.type !== "F" && k.type !== "O") || Math.hypot(k.x - s.x, k.y - s.y) >= radius) continue;
    k.alive = false;
    if (k.type === "F") { S.feedback.foodLost++; say("Food destroyed! Find another before health runs out."); pop(k.x, k.y, "food lost", C.blood); }
    else { blast(k.x, k.y); say("Shot a potion. It went off anyway."); }
  }
}

/** Spawners only work while the player is within 11 tiles; tier sets the pace. */
function updateSpawners(dt: number) {
  const p = S.p;
  for (const g of S.gens) {
    if (!g.alive) continue;
    g.hit = Math.max(0, g.hit - dt);
    g.t -= dt;
    if (g.t > 0) continue;
    g.t = (2.8 - g.tier * 0.5) * 0.65 * (0.7 + Math.random() * 0.6) * (S.area.style === "desert" ? 0.45 : 1) * (S.curse ? EVENT_COST.curseRate : 1);
    if (Math.hypot(g.x - p.x, g.y - p.y) < 11 * T && S.enemies.length < 130) spawnFrom(g);
  }
}

function updateLeversAndPickups() {
  const p = S.p;
  for (const l of S.levers) {
    if (l.on || Math.hypot(l.x - p.x, l.y - p.y) > p.r + 12) continue;
    l.on = true;
    S.feedback.gates++;
    const ch = GATES[l.id];
    for (let ty = 0; ty < S.rows; ty++) for (let tx = 0; tx < S.cols; tx++)
      if (S.grid[ty][tx] === ch) { S.grid[ty][tx] = "."; S.opening.push({ tx, ty, id: l.id, t: 0.6 }); }
    pop(l.x, l.y - 12, `gate ${l.id + 1} open`, PAIR[l.id]);
    say(`Lever ${l.id + 1}: gate ${l.id + 1} opened.`);
  }
  for (const k of S.pickups) {
    if (!k.alive || Math.hypot(k.x - p.x, k.y - p.y) > p.r + 10) continue;
    k.alive = false;
    if (k.type === "F") { const healed = Math.min(999 - p.hp, p.st.food); p.hp += healed; S.feedback.food++; pop(k.x, k.y, `+${Math.ceil(healed)} health`, C.life); say("Food. Eat while you can."); }
    else if (k.type === "O") { const gained = p.potions < 9; p.potions = Math.min(9, p.potions + 1); pop(k.x, k.y, gained ? "+1 potion" : "potions full", C.mana); if (!gained) say("Potion inventory full."); }
    else if (k.type === "K") { p.keys++; S.feedback.keys++; pop(k.x, k.y, "+1 key", C.gold); say("Key found. Something is locked nearby."); }
    else { p.score += 100; pop(k.x, k.y, "+100", C.gold); }
  }
}

function healthWarnings() {
  const hp = S.p.hp;
  if (hp <= HP_LOW && hp > HP_CRIT) sayOnce("low", "Health is fading. Find food, and don't shoot it.");
  if (hp <= HP_CRIT) sayOnce("crit", "Critical health! Find food now; health drains every second.");
  if (hp > HP_LOW + 60) { S.said.low = false; S.said.crit = false; }
}

function updateEffects(dt: number) {
  for (const q of S.pops) { q.t -= dt; q.y -= 22 * dt; }
  S.pops = S.pops.filter((q) => q.t > 0);
  for (const q of S.booms) q.t -= dt;
  S.booms = S.booms.filter((q) => q.t > 0);
  for (const o of S.opening) o.t -= dt;
  S.opening = S.opening.filter((o) => o.t > 0);
  S.flash = Math.max(0, S.flash - dt * 1.6);
  tickNarrator(dt);
}
