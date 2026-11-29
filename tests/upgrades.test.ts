import { afterEach, describe, expect, it, vi } from "vitest";
import { T } from "../src/game/constants";
import { input } from "../src/game/input";
import {
  UPGRADES, applyUpgrade, buildName, conflicts, eligibleUpgrades, isEligible, rollOffer, upgradeById, upgradeChanges,
} from "../src/game/progression";
import { newFloor } from "../src/game/state";
import type { Carry, Player } from "../src/game/types";
import { update } from "../src/game/update";
import { makeRand } from "../src/gen/rng";

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn(), tipSeen: vi.fn() }));

afterEach(() => { input.keys.clear(); vi.restoreAllMocks(); });

const up = (id: string) => upgradeById(id)!;
const carryOf = (p: Player, depth: number): Carry => ({
  depth, hp: p.hp, potions: p.potions, score: p.score, time: 0, kills: 0, smashed: 0,
  st: p.st, level: p.level, xp: p.xp, ups: p.ups, pending: 0,
});

function emptyWorld() {
  const world = newFloor();
  world.state = "play";
  world.grid = Array.from({ length: world.rows }, () => Array<string>(world.cols).fill("."));
  world.genAt.clear(); world.gens = []; world.coffinAt.clear(); world.coffins = [];
  world.pickups = []; world.enemies = []; world.levers = []; world.exit = null;
  world.p.x = 5.5 * T; world.p.y = 5.5 * T;
  return world;
}

describe("upgrade metadata", () => {
  it("gives every upgrade a unique id, an archetype and valid cross-references", () => {
    const ids = new Set(UPGRADES.map((u) => u.id));
    expect(ids.size).toBe(UPGRADES.length);
    for (const u of UPGRADES) {
      expect(["firepower", "survival", "mobility", "utility"]).toContain(u.archetype);
      for (const id of [...(u.excludes ?? []), ...(u.disables ?? []), ...Object.keys(u.requires ?? {})]) expect(ids.has(id)).toBe(true);
      // exclusion must be declared on both sides so neither can be taken after the other
      for (const id of u.excludes ?? []) expect(up(id).excludes).toContain(u.id);
    }
  });

  it("marks every synergy upgrade rare and keeps hazard immunities at their old weight", () => {
    for (const u of UPGRADES.filter((x) => x.requires)) expect(u.rarity).toBe("rare");
    for (const id of ["surefooted", "antitoxin", "blastShield"]) expect(up(id).rarity).toBe("rare");
  });
});

describe("upgrade eligibility", () => {
  it("unlocks synergies only once their prerequisites are held", () => {
    const p = emptyWorld().p;
    const ids = () => eligibleUpgrades(p).map((u) => u.id);
    expect(ids()).not.toEqual(expect.arrayContaining(["chain"]));
    expect(ids()).not.toContain("bank");
    expect(ids()).not.toContain("ironGut");
    expect(ids()).not.toContain("momentum");
    p.ups = { explosive: 1 };
    expect(ids()).toContain("chain");
    p.ups = { ricochet: 1 };
    expect(ids()).toContain("bank");
    expect(ids()).not.toContain("chain");
    p.ups = { food: 1 };
    expect(ids()).not.toContain("ironGut");
    p.ups = { food: 1, slow: 1 };
    expect(ids()).toContain("ironGut");
    p.ups = { spd: 1 };
    expect(ids()).not.toContain("momentum");
    p.ups = { spd: 2 };
    expect(ids()).toContain("momentum");
  });

  it("enforces rank caps, the potion cap and one-way disables", () => {
    const p = emptyWorld().p;
    p.ups = { rate: 5, explosive: 1 };
    expect(isEligible(p, up("rate"))).toBe(false);
    expect(isEligible(p, up("pierce"))).toBe(false);
    p.ups = { pierce: 1 };
    expect(isEligible(p, up("explosive"))).toBe(true);
    p.potions = 9;
    expect(isEligible(p, up("pot"))).toBe(false);
  });

  it("never offers both mutually exclusive shot styles in one offer", () => {
    const p = emptyWorld().p;
    const rand = makeRand(7);
    let sawOne = 0;
    for (let i = 0; i < 2000; i++) {
      const offer = rollOffer(p, 3, rand.next);
      expect(offer).toHaveLength(3);
      expect(new Set(offer.map((u) => u.id)).size).toBe(3);
      for (const a of offer) for (const b of offer) if (a !== b) expect(conflicts(a, b)).toBe(false);
      if (offer.some((u) => u.id === "explosive" || u.id === "ricochet")) sawOne++;
    }
    expect(sawOne).toBeGreaterThan(0);
  });

  it("refuses to apply an excluded, maxed or unmet upgrade", () => {
    const p = emptyWorld().p;
    expect(applyUpgrade(p, up("explosive"))).toBe(true);
    const cd = p.st.cd;
    expect(applyUpgrade(p, up("ricochet"))).toBe(false);
    expect(applyUpgrade(p, up("explosive"))).toBe(false);
    expect(applyUpgrade(p, up("bank"))).toBe(false);
    expect(p.ups).toEqual({ explosive: 1 });
    expect(p.st.cd).toBe(cd);
  });

  it("carries ranks, synergies and exclusions across floors", () => {
    const p = emptyWorld().p;
    applyUpgrade(p, up("ricochet"));
    applyUpgrade(p, up("bank"));
    const next = newFloor(carryOf(p, 2));
    expect(next.p.ups).toEqual({ ricochet: 1, bank: 1 });
    expect(next.p.st.bounces).toBe(2);
    expect(isEligible(next.p, up("explosive"))).toBe(false);
    expect(isEligible(next.p, up("bank"))).toBe(true);
    applyUpgrade(next.p, up("bank"));
    expect(isEligible(next.p, up("bank"))).toBe(false);
  });
});

describe("synergy effects", () => {
  it("widens explosions with Chain reaction", () => {
    const world = emptyWorld(), p = world.p, x = 400, y = 400;
    applyUpgrade(p, up("explosive"));
    applyUpgrade(p, up("chain"));
    expect(p.st.blast).toBe(64);
    const far = { type: "biter" as const, x: x + 60, y, r: 6, hp: 100, speed: 0, cd: 10, side: 1, dead: false };
    world.enemies = [far];
    world.shots = [{ x, y, vx: 0, vy: 0, life: 1, dmg: 4, pierce: 0, hits: new Set(), style: "explosive" }];
    // the shot has no target in its tile; force a detonation by putting a wall under it
    world.grid[Math.floor(y / T)][Math.floor(x / T)] = "#";
    update(0.01);
    expect(far.hp).toBe(96);
  });

  it("fires ricochet shots with the Bank shot bounce count", () => {
    const world = emptyWorld(), p = world.p;
    applyUpgrade(p, up("ricochet"));
    applyUpgrade(p, up("bank"));
    input.keys.add(" ");
    update(0.01);
    expect(world.shots[0].bounces).toBe(2);
  });

  it("shortens the class ability cooldown with Momentum", () => {
    const world = emptyWorld(), p = world.p;
    p.ups = { spd: 2 };
    applyUpgrade(p, up("momentum"));
    input.abilityReq = true;
    update(0.01);
    expect(p.abilityCd).toBeCloseTo(7 * 0.75, 5);
  });
});

describe("upgrade card values", () => {
  it("reports exact before and after values without changing the player", () => {
    const p = emptyWorld().p, before = structuredClone({ st: p.st, ups: p.ups, hp: p.hp, potions: p.potions });
    expect(upgradeChanges(p, up("rate"))).toEqual(["Fire delay 0.220s → 0.187s"]);
    expect(upgradeChanges(p, up("explosive"))).toEqual(["Fire delay 0.220s → 0.297s"]);
    expect(upgradeChanges(p, up("split"))).toEqual(["Shots per volley 1 → 3"]);
    expect(upgradeChanges(p, up("arm"))).toEqual(["Monster damage taken 70% → 60%"]);
    expect(upgradeChanges(p, up("pot"))).toEqual(["Potions 1 → 2"]);
    expect(upgradeChanges(p, up("scavenger"))).toEqual([]);
    expect({ st: p.st, ups: p.ups, hp: p.hp, potions: p.potions }).toEqual(before);
  });
});

describe("build names", () => {
  it("names the dominant archetype, hybrids and shot style, ignoring repeatables", () => {
    expect(buildName({})).toBe("Unshaped");
    expect(buildName({ pot: 4, heal: 2 })).toBe("Unshaped");
    expect(buildName({ rate: 2, dmg: 1, arm: 1 })).toBe("Firepower build");
    expect(buildName({ rate: 1, arm: 1 })).toBe("Firepower/Survival hybrid");
    expect(buildName({ explosive: 1, chain: 2 })).toBe("Firepower build · Explosive");
    expect(buildName({ spd: 3, momentum: 1, rate: 1 })).toBe("Mobility build");
  });
});
