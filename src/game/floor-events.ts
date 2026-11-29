/** Optional floor events: walk onto the tile to use it, once. Placement lives in gen/events.ts. */
import { hurt } from "./actions";
import { C, T } from "./constants";
import { pop, say, sayOnce } from "./narrator";
import { S } from "./state";

export const EVENT_COST = {
  /** Raw health a blood shrine takes for a level-up. You need more than this to use it. */
  shrine: 120,
  cacheHeal: 80,
  idolScore: 400,
  /** Spawner timers are multiplied by this after taking a cursed idol. */
  curseRate: 0.6,
} as const;

const NAMES = { shrine: "Blood shrine", cache: "Supply cache", idol: "Cursed idol" } as const;
const HINTS = {
  shrine: `A blood shrine. Step on it to trade ${EVENT_COST.shrine} health for an upgrade.`,
  cache: "A supply cache. Food and a potion, free for the taking.",
  idol: "A cursed idol. Treasure, but the spawners will wake angrier.",
} as const;

export const eventName = (kind: keyof typeof NAMES) => NAMES[kind];

export function updateEvent() {
  const e = S.event, p = S.p;
  if (!e || e.used) return;
  const d = Math.hypot(e.x - p.x, e.y - p.y);
  if (d < 4 * T) sayOnce(`event-${e.kind}`, HINTS[e.kind]);
  if (d > p.r + 10) return;
  if (e.kind === "shrine") {
    if (p.hp <= EVENT_COST.shrine) {
      if (S.time > S.lockSay) { S.lockSay = S.time + 3; say("The shrine wants more blood than you have."); }
      return;
    }
    hurt(EVENT_COST.shrine, true, "shrine");
    S.pending++;
    pop(e.x, e.y - 12, `-${EVENT_COST.shrine}`, C.blood);
    say("The shrine drinks. Power answers.");
  } else if (e.kind === "cache") {
    p.hp = Math.min(999, p.hp + EVENT_COST.cacheHeal);
    p.potions = Math.min(9, p.potions + 1);
    pop(e.x, e.y - 12, `+${EVENT_COST.cacheHeal} · potion`, C.life);
    say("Supplies. Someone planned ahead.");
  } else {
    p.score += EVENT_COST.idolScore;
    S.curse = true;
    pop(e.x, e.y - 12, `+${EVENT_COST.idolScore}`, C.gold);
    say("The idol is yours. Every spawner on this floor quickens.");
  }
  e.used = true;
}
