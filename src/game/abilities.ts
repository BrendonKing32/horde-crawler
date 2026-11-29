/** Class abilities. Each class has one, on the cooldown in its stats (`abilityTime`). */
import { hitGen, killEnemy } from "./actions";
import { ABILITIES } from "./constants";
import { say } from "./narrator";
import { S } from "./state";
import type { Player } from "./types";
import { move } from "./world";

export const NOVA_BOLTS = 16;
export const MINE_LIMIT = 3;
export const MINE_ARM = 0.6;
export const MINE_TRIGGER = 26;
export const MINE_RADIUS = 64;
/** Mine damage grows with Heavy shots, like shots do. */
export const mineDamage = (p: Player) => 4 + p.st.dmg * 2;

/** Use the class ability if it is ready. Returns true if it fired. */
export function useAbility(p: Player): boolean {
  if (p.abilityCd > 0) return false;
  p.abilityCd = p.st.abilityTime;
  const kind = p.cls.ability;
  if (kind === "bulwark") p.guardT = 1.8;
  else if (kind === "quickstep") {
    for (let step = 0; step < 8; step++)
      if (!move(p, p.face.x * 14, p.face.y * 14)) break;
    p.dashT = 0.45;
    S.booms.push({ x: p.x, y: p.y, t: 0.25 });
  } else if (kind === "nova") nova(p);
  else placeMine(p);
  say(ABILITIES[kind].line);
  return true;
}

/** A ring of piercing double-damage bolts. They are ordinary shots: shields block them and reapers shrug them off. */
function nova(p: Player) {
  const s = p.st;
  for (let i = 0; i < NOVA_BOLTS; i++) {
    const a = (i / NOVA_BOLTS) * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a);
    S.shots.push({
      x: p.x + cx * 13, y: p.y + cy * 13, vx: cx * s.shotSpeed, vy: cy * s.shotSpeed,
      life: s.life * 0.6, dmg: s.dmg * 2, pierce: s.pierce + 1, hits: new Set(),
    });
  }
  S.booms.push({ x: p.x, y: p.y, t: 0.25 });
}

function placeMine(p: Player) {
  const live = S.mines.filter((m) => !m.dead);
  if (live.length >= MINE_LIMIT) live[0].dead = true; // the oldest fizzles
  S.mines.push({ x: p.x, y: p.y, arm: MINE_ARM });
}

/** Arm mines, then detonate on the first enemy that steps close. Reapers and burrowed enemies don't set them off. */
export function updateMines(dt: number) {
  for (const m of S.mines) {
    if (m.dead) continue;
    if (m.arm > 0) { m.arm = Math.max(0, m.arm - dt); continue; }
    const tripped = S.enemies.some((e) => !e.dead && !e.under && e.type !== "reaper" && Math.hypot(e.x - m.x, e.y - m.y) < MINE_TRIGGER + e.r);
    if (tripped) { detonate(m.x, m.y); m.dead = true; }
  }
  S.mines = S.mines.filter((m) => !m.dead);
}

/** Damages enemies and spawners in the radius. Never the player, food or potions. */
function detonate(x: number, y: number) {
  const dmg = mineDamage(S.p);
  S.booms.push({ x, y, t: 0.35 });
  for (const e of S.enemies) {
    if (e.dead || e.under || e.type === "reaper" || Math.hypot(e.x - x, e.y - y) >= MINE_RADIUS + e.r) continue;
    e.hp -= dmg; e.hit = 0.1;
    if (e.hp <= 0) killEnemy(e);
  }
  for (const g of S.gens) if (g.alive && Math.hypot(g.x - x, g.y - y) < MINE_RADIUS) hitGen(g, Math.ceil(dmg / 2));
}
