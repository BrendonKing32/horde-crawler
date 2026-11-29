import { GATES, LIFE_DOOR } from "../gen/generator";
import { ABILITIES, HP_CRIT, HP_LOW, T } from "./constants";
import { $, fmtTime } from "./dom";
import { xpNeed } from "./progression";
import { S } from "./state";
import type { World } from "./types";
import { generalsLeft, gridVersion } from "./world";

const ids = ["lv", "xpb", "fl", "hpv", "hpb", "hpWarning", "sc", "ky", "pt", "gn", "tm", "ab", "objective", "gateStatus", "championStatus"] as const;
type HudId = (typeof ids)[number];
let el: Record<HudId, HTMLElement> | null = null;
const last: Record<string, string> = {};
let objectiveKey = "", objectiveCache: ReturnType<typeof objectiveState>;

/** Write only what changed, so the HUD doesn't thrash layout every frame. */
const set = (k: HudId, v: string) => { if (last[k] !== v) { last[k] = v; el![k].textContent = v; } };
const width = (k: HudId, pct: number, digits: number) => {
  const w = `${Math.min(100, pct).toFixed(digits)}%`;
  if (last[`${k}w`] !== w) { last[`${k}w`] = w; el![k].style.width = w; }
};

/** Destructible obstacles can be cleared; doors and gates require their own objectives. */
export function objectiveState(s: World) {
  const gateClosed = GATES.split("").map((gate) => s.grid.some((row) => row.includes(gate)));
  const lifeSealed = s.grid.some((row) => row.includes(LIFE_DOOR));
  const gateList = s.levers.slice().sort((a, b) => a.id - b.id)
    .map((l) => `Gate ${l.id + 1}: ${gateClosed[l.id] ? "locked" : "open"}`);
  if (s.lifeNeed) gateList.push(`Life-force door: ${lifeSealed ? `sealed, ${Math.min(s.generalKills, s.lifeNeed)}/${s.lifeNeed} Generals` : "open"}`);
  const gates = gateList.join(" · ") || "No gates";
  const champion = s.bossFloor ? `Champion: ${s.bossDefeated ? "defeated" : "alive"}` : "";
  if (!s.exit) return { objective: "No active objective", gates, champion };

  const startX = Math.floor(s.p.x / T), startY = Math.floor(s.p.y / T);
  const seen = new Uint8Array(s.cols * s.rows), queue: number[] = [];
  if (startX >= 0 && startX < s.cols && startY >= 0 && startY < s.rows) {
    const start = startY * s.cols + startX;
    seen[start] = 1; queue.push(start);
  }
  let doorReachable = false, lifeReachable = false;
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i] % s.cols, y = Math.floor(queue[i] / s.cols);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= s.cols || ny < 0 || ny >= s.rows) continue;
      const tile = s.grid[ny][nx], key = ny * s.cols + nx;
      if (tile === "D") { doorReachable = true; continue; }
      if (tile === LIFE_DOOR) { lifeReachable = true; continue; }
      if (seen[key] || "#tHQ".includes(tile) || GATES.includes(tile)) continue;
      seen[key] = 1; queue.push(key);
    }
  }
  const reachable = (p: { x: number; y: number }) => !!seen[Math.floor(p.y / T) * s.cols + Math.floor(p.x / T)];
  let objective: string;
  if (reachable(s.exit)) objective = s.bossFloor && !s.bossDefeated ? "Defeat the champion" : "Reach the exit";
  else {
    const lever = s.levers.find((l) => !l.on && gateClosed[l.id] && reachable(l));
    const key = s.pickups.find((p) => p.alive && p.type === "K" && reachable(p));
    if (lever) objective = `Activate lever ${lever.id + 1} to open gate ${lever.id + 1}`;
    else if (s.p.keys > 0 && doorReachable) objective = "Unlock a vault door";
    else if (key) objective = "Find a key";
    else if (lifeReachable && generalsLeft() > 0) objective = `Slay ${generalsLeft() === 1 ? "a General" : `${generalsLeft()} Generals`} to open the life-force door`;
    else objective = "No reachable objective";
  }
  return { objective, gates, champion };
}

export function hud() {
  el ??= Object.fromEntries(ids.map((id) => [id, $(id)])) as Record<HudId, HTMLElement>;
  const p = S.p, hp = Math.max(0, Math.ceil(p.hp)), low = hp <= HP_LOW;
  set("hpv", String(hp));
  el.hpv.classList.toggle("low", low);
  if (last.hpWarningHidden !== String(!low)) { last.hpWarningHidden = String(!low); el.hpWarning.hidden = !low; }
  if (low) set("hpWarning", hp <= HP_CRIT ? "Critical · find food now" : "Low · find food");
  width("hpb", (hp / p.maxHp) * 100, 1);
  el.hpb.classList.toggle("low", low);
  set("fl", String(S.depth));
  set("lv", String(p.level));
  width("xpb", (p.xp / xpNeed(p.level)) * 100, 0);
  set("sc", String(p.score));
  set("ky", String(p.keys));
  set("pt", String(p.potions));
  set("gn", String(S.gens.filter((g) => g.alive).length));
  set("tm", fmtTime(S.time));
  // the objective only changes when the player changes tile or the layout / pickups change
  const key = `${Math.floor(p.x / T)},${Math.floor(p.y / T)},${S.bossDefeated},${gridVersion()}`;
  if (key !== objectiveKey) { objectiveKey = key; objectiveCache = objectiveState(S); }
  const objectives = objectiveCache;
  set("objective", objectives.objective);
  set("gateStatus", objectives.gates);
  set("championStatus", objectives.champion);
  const info = ABILITIES[p.cls.ability], ability = info.name;
  set("ab", p.abilityCd > 0 ? `${ability} ${p.abilityCd.toFixed(1)}s` : `${ability} ready`);
  const button = $<HTMLButtonElement>("bAbility");
  if (last.abilityButton !== info.button) {
    last.abilityButton = info.button;
    button.textContent = info.button;
    button.setAttribute("aria-label", `Use ${ability}`);
    button.style.setProperty("--ab", `var(--${p.cls.color})`);
  }
  const cooling = p.abilityCd > 0;
  if (button.disabled !== cooling) button.disabled = cooling;
  if (button.classList.contains("cooldown") !== cooling) button.classList.toggle("cooldown", cooling);
}
