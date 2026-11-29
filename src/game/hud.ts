import { HP_CRIT, HP_LOW } from "./constants";
import { $, fmtTime } from "./dom";
import { xpNeed } from "./progression";
import { S } from "./state";

const ids = ["lv", "xpb", "fl", "hpv", "hpb", "hpWarning", "sc", "ky", "pt", "gn", "tm", "ab"] as const;
type HudId = (typeof ids)[number];
let el: Record<HudId, HTMLElement> | null = null;
const last: Record<string, string> = {};

/** Write only what changed, so the HUD doesn't thrash layout every frame. */
const set = (k: HudId, v: string) => { if (last[k] !== v) { last[k] = v; el![k].textContent = v; } };
const width = (k: HudId, pct: number, digits: number) => {
  const w = `${Math.min(100, pct).toFixed(digits)}%`;
  if (last[`${k}w`] !== w) { last[`${k}w`] = w; el![k].style.width = w; }
};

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
  const ability = p.cls.color === "torch" ? "Bulwark" : "Quickstep";
  set("ab", p.abilityCd > 0 ? `${ability} ${p.abilityCd.toFixed(1)}s` : `${ability} ready`);
  const button = $<HTMLButtonElement>("bAbility");
  const label = p.cls.color === "torch" ? "GUARD" : "DASH";
  if (last.abilityButton !== label) { button.textContent = label; last.abilityButton = label; }
  if (button.getAttribute("aria-label") !== `Use ${ability}`) button.setAttribute("aria-label", `Use ${ability}`);
  const cooling = p.abilityCd > 0;
  if (button.disabled !== cooling) button.disabled = cooling;
  if (button.classList.contains("cooldown") !== cooling) button.classList.toggle("cooldown", cooling);
}
