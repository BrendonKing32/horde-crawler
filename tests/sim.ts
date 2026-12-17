/**
 * Headless survival simulation for difficulty sweeps. A simple scripted bot plays one floor through the
 * real update loop. Callers must mock ../src/game/narrator and ../src/game/flow (see sweep.test.ts):
 * those are the only DOM-touching paths the loop reaches.
 */
import { vi } from "vitest";
import { T, type ClassId } from "../src/game/constants";
import { input } from "../src/game/input";
import { applyUpgrade, buildName, rollOffer, upgradeById } from "../src/game/progression";
import { S, newFloor, settings } from "../src/game/state";
import type { DamageSource, Enemy } from "../src/game/types";
import { update } from "../src/game/update";
import { makeRand } from "../src/gen/rng";

export interface SimSpec {
  seed: number;
  depth: number;
  cls: ClassId;
  /** Upgrades taken before the floor, in order (prerequisites first). Level-ups during the run prefer these. */
  path: string[];
  /** Name of the upgrade path, for reports. */
  label?: string;
  seconds?: number;
}

export interface SimResult {
  seed: number; depth: number; cls: ClassId; label: string; build: string;
  outcome: "died" | "alive" | "exited";
  seconds: number; hp: number; kills: number; bossDefeated: boolean; bossFloor: boolean;
  hurtBy: Partial<Record<DamageSource, number>>;
  /** Largest damage source, or null if no damage was taken. */
  failure: DamageSource | null;
}

const DT = 1 / 30;
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function simulate(spec: SimSpec): SimResult {
  const { seed, depth, cls, path, label = path.join("+") || "none", seconds = 60 } = spec;
  const rand = makeRand(seed);
  const random = vi.spyOn(Math, "random").mockImplementation(rand.next);
  const prev = { cls: settings.cls, depth: settings.startDepth };
  try {
    settings.cls = cls; settings.startDepth = depth;
    newFloor();
    S.state = "play";
    const p = S.p;
    for (const id of path) { const u = upgradeById(id); if (u) applyUpgrade(p, u); }
    input.keys.clear();
    let stuckT = 0, wanderT = 0, wander = 0, last = { x: p.x, y: p.y };
    for (let t = 0; t < seconds; t += DT) {
      // level-ups: take the next path upgrade on offer, else the first offered
      while (S.pending > 0) {
        S.pending--;
        const offer = rollOffer(p, 3, rand.next);
        const pick = offer.find((u) => path.includes(u.id)) ?? offer[0];
        if (pick) applyUpgrade(p, pick);
      }
      steer(p, wanderT, wander);
      if ((stuckT += DT) > 1) {
        if (dist(p, last) < T) { wanderT = 0.8; wander = rand.next() * Math.PI * 2; }
        stuckT = 0; last = { x: p.x, y: p.y };
      }
      wanderT = Math.max(0, wanderT - DT);
      update(DT);
      if (S.state !== "play") break;
    }
    const outcome = p.hp <= 0 ? "died" : S.state === "play" ? "alive" : "exited";
    const entries = Object.entries(S.hurtBy) as [DamageSource, number][];
    const failure = entries.length ? entries.sort((a, b) => b[1] - a[1])[0][0] : null;
    return {
      seed, depth, cls, label, build: buildName(p.ups), outcome, seconds: Math.round(S.time), hp: Math.round(Math.max(0, p.hp)),
      kills: S.kills, bossDefeated: S.bossDefeated, bossFloor: S.bossFloor, hurtBy: S.hurtBy, failure,
    };
  } finally {
    random.mockRestore();
    input.keys.clear();
    input.fireMouse = false; input.aim = null; input.abilityReq = false; input.potionReq = false;
    settings.cls = prev.cls; settings.startDepth = prev.depth;
  }
}

/** Aim at the nearest threat; walk toward food when hurt, else the champion, an awake General, a spawner or the exit. */
function steer(p: typeof S.p, wanderT: number, wander: number) {
  const live = S.enemies.filter((e) => !e.dead && !e.under);
  const near = (r: number) => live.filter((e) => dist(e, p) < r);
  const target = live.filter((e) => e.type !== "reaper").sort((a, b) => dist(a, p) - dist(b, p))[0] as Enemy | undefined;
  input.aim = target && dist(target, p) < 10 * T ? { x: target.x, y: target.y } : null;
  input.fireMouse = !!input.aim;
  if (near(4 * T).length && p.abilityCd <= 0) input.abilityReq = true;
  const reaper = near(3 * T).some((e) => e.type === "reaper" && e.awake);
  if (p.potions > 0 && (reaper || near(4 * T).length >= 10 || (p.hp < p.maxHp * 0.3 && near(3 * T).length >= 4))) input.potionReq = true;

  let goal: { x: number; y: number } | null = null;
  const food = S.pickups.filter((k) => k.alive && k.type === "F").sort((a, b) => dist(a, p) - dist(b, p))[0];
  const boss = live.find((e) => e.type === "boss");
  const general = live.filter((e) => e.type === "general" && e.awake).sort((a, b) => dist(a, p) - dist(b, p))[0];
  const gen = S.gens.filter((g) => g.alive).sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (food && p.hp < p.maxHp * 0.55) goal = food;
  else if (boss) goal = dist(boss, p) > 5 * T ? boss : null;
  else if (general) goal = dist(general, p) > 4 * T ? general : null;
  else if (gen) goal = dist(gen, p) > 2 * T ? gen : null;
  else goal = S.exit;

  let ax = 0, ay = 0;
  if (wanderT > 0) { ax = Math.cos(wander); ay = Math.sin(wander); }
  else if (goal) { ax = goal.x - p.x; ay = goal.y - p.y; }
  // back away from anything touching
  for (const e of near(2 * T)) { const d = dist(e, p) || 1; ax -= (e.x - p.x) / d * 2; ay -= (e.y - p.y) / d * 2; }
  input.keys.clear();
  if (ax > 0.3) input.keys.add("d"); else if (ax < -0.3) input.keys.add("a");
  if (ay > 0.3) input.keys.add("s"); else if (ay < -0.3) input.keys.add("w");
}

/** Summarise a sweep: survival rate and the most common failure sources. */
export function summarise(results: SimResult[]) {
  const died = results.filter((r) => r.outcome === "died");
  const failures: Record<string, number> = {};
  for (const r of died) if (r.failure) failures[r.failure] = (failures[r.failure] ?? 0) + 1;
  return { runs: results.length, survived: results.length - died.length, survival: 1 - died.length / (results.length || 1), failures };
}
