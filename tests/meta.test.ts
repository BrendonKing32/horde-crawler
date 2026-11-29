import { afterEach, describe, expect, it } from "vitest";
import type { Store } from "../src/game/challenge";
import { CLASS_ORDER, CLASSES } from "../src/game/constants";
import {
  ACHIEVEMENTS, BACKUP_KEYS, HUNGER_DRAIN, activeModifier, emptyMeta, exportBackup, importBackup, parseMeta, readMeta,
  recordOutcome, unlockedModifiers, unlockedTrails, writeMeta, type RunOutcome,
} from "../src/game/meta";
import { buildName } from "../src/game/progression";
import { baseStats, newFloor, settings } from "../src/game/state";

function memory(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}
const broken: Store = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
const run = (o: Partial<RunOutcome> = {}): RunOutcome =>
  ({ depth: 1, cls: "warden", bosses: 0, build: "Unshaped", challenge: false, modifier: null, ...o });
const earnedIds = (o: Partial<RunOutcome>) => recordOutcome(emptyMeta(), run(o)).earned.map((a) => a.id);

afterEach(() => { settings.modifier = null; settings.cls = "warden"; });

describe("fresh players", () => {
  it.each(CLASS_ORDER)("start a %s run with the same stats and potions as before meta progression", (cls) => {
    settings.cls = cls;
    const s = newFloor();
    expect(s.p.st).toEqual(baseStats(cls));
    expect(s.p.hp).toBe(CLASSES[cls].hp);
    expect(s.p.potions).toBe(1);
  });

  it("an empty profile has no rewards and no active modifier", () => {
    const meta = emptyMeta();
    expect(unlockedTrails(meta)).toEqual([]);
    expect(unlockedModifiers(meta)).toEqual([]);
    expect(activeModifier({ ...meta, modifier: "hunger" }, false)).toBeNull();
  });
});

describe("modifiers", () => {
  it("only ever make a run harder", () => {
    settings.modifier = "hunger";
    expect(newFloor().p.st.drain).toBeCloseTo(baseStats("warden").drain * HUNGER_DRAIN);
    settings.modifier = "emptyFlask";
    const s = newFloor();
    expect(s.p.potions).toBe(0);
    expect(s.p.st).toEqual(baseStats("warden"));
  });

  it("apply only when unlocked and never in challenge runs", () => {
    const { meta } = recordOutcome(emptyMeta(), run({ depth: 15 }));
    const chosen = { ...meta, modifier: "hunger" as const };
    expect(activeModifier(chosen, false)).toBe("hunger");
    expect(activeModifier(chosen, true)).toBeNull();
    expect(activeModifier({ ...meta, modifier: "emptyFlask" }, false)).toBeNull();
  });
});

describe("achievements", () => {
  it("have unique ids and a visible rule", () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.rule.length).toBeGreaterThan(5);
  });

  it("are earned deterministically from the run outcome", () => {
    expect(earnedIds({ depth: 4 })).toEqual([]);
    expect(earnedIds({ depth: 5 })).toEqual(["delver"]);
    expect(earnedIds({ depth: 21, bosses: 4, cls: "sapper" })).toEqual(["delver", "deep", "slayer", "warlord", "plague", "veteran-sapper"]);
    expect(earnedIds({ depth: 50 })).toEqual(expect.arrayContaining(["abyss", "beyond", "foundry"]));
    expect(earnedIds({ challenge: true })).toEqual(["challenger"]);
    expect(earnedIds({ depth: 10, modifier: "hunger" })).toEqual(expect.arrayContaining(["ascetic"]));
    expect(earnedIds({ depth: 10, modifier: "hunger", challenge: true })).not.toContain("ascetic");
  });

  it("tell single-archetype builds from hybrids using buildName", () => {
    const single = buildName({ rate: 2 }), hybrid = buildName({ rate: 1, slow: 1 }), styled = buildName({ rate: 2, explosive: 1 });
    expect(earnedIds({ depth: 5, build: single })).toContain("specialist");
    expect(earnedIds({ depth: 5, build: styled })).toContain("specialist");
    expect(earnedIds({ depth: 5, build: hybrid })).toEqual(expect.arrayContaining(["hybrid"]));
    expect(earnedIds({ depth: 5, build: hybrid })).not.toContain("specialist");
    expect(earnedIds({ depth: 5, build: "Unshaped" })).not.toContain("specialist");
  });

  it("are earned once, and stats accumulate", () => {
    const first = recordOutcome(emptyMeta(), run({ depth: 6, bosses: 1 }), 1000);
    const second = recordOutcome(first.meta, run({ depth: 3, bosses: 1 }), 2000);
    expect(second.earned).toEqual([]);
    expect(second.meta.achievements.delver).toBe(1000);
    expect(second.meta.stats).toEqual({ runs: 2, bosses: 2, bestDepth: 6 });
    expect(unlockedTrails(second.meta)).toEqual(["ember", "spectral"]);
  });
});

describe("meta storage", () => {
  it("round-trips and fails safely", () => {
    const store = memory();
    expect(readMeta(store)).toEqual(emptyMeta());
    const { meta } = recordOutcome(emptyMeta(), run({ depth: 5 }), 7);
    expect(writeMeta(store, { ...meta, trail: "ember" })).toBe(true);
    expect(readMeta(store)).toEqual({ ...meta, trail: "ember" });
    expect(readMeta(broken)).toEqual(emptyMeta());
    expect(writeMeta(broken, meta)).toBe(false);
    expect(writeMeta(null, meta)).toBe(false);
  });

  it("drops corrupted data, unknown versions, unknown achievements and locked rewards", () => {
    const store = memory();
    store.setItem("horde-crawler:meta", "{not json");
    expect(readMeta(store)).toEqual(emptyMeta());
    expect(parseMeta({ version: 2, achievements: { delver: 1 } })).toEqual(emptyMeta());
    const parsed = parseMeta({
      version: 1, achievements: { delver: 5, madeUp: 9, slayer: "yes" }, stats: { runs: -1, bosses: 2.5, bestDepth: 7 },
      trail: "spectral", modifier: "hunger",
    });
    expect(parsed.achievements).toEqual({ delver: 5 });
    expect(parsed.stats).toEqual({ runs: 0, bosses: 0, bestDepth: 7 });
    expect(parsed.trail).toBeNull();
    expect(parsed.modifier).toBeNull();
  });
});

describe("backup", () => {
  it("exports every saved part and restores it into another device", () => {
    const from = memory();
    from.setItem("horde-crawler-settings", JSON.stringify({ reducedEffects: true }));
    from.setItem("horde-crawler:class", "ranger");
    from.setItem("horde-crawler:runs", JSON.stringify({ version: 1, history: [], highScores: [] }));
    writeMeta(from, recordOutcome(emptyMeta(), run({ depth: 5 }), 3).meta);
    from.setItem("unrelated", "x");
    const text = exportBackup(from), to = memory();
    expect(importBackup(to, text)).toBe(true);
    for (const key of BACKUP_KEYS) expect(to.getItem(key)).toBe(from.getItem(key));
    expect(to.getItem("unrelated")).toBeNull();
  });

  it("writes nothing from a bad backup", () => {
    const to = memory();
    const wrap = (data: Record<string, unknown>) => JSON.stringify({ game: "horde-crawler", version: 1, data });
    for (const text of ["", "{", "[]", JSON.stringify({ game: "other", version: 1, data: {} }),
      wrap({ "horde-crawler:class": "nobody" }), wrap({ "horde-crawler:runs": "{broken", "horde-crawler:class": "ranger" }),
      wrap({ "horde-crawler:meta": 5 }), wrap({})])
      expect(importBackup(to, text)).toBe(false);
    expect(to.data.size).toBe(0);
    expect(importBackup(broken, wrap({ "horde-crawler:class": "ranger" }))).toBe(false);
  });
});
