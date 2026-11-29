/**
 * Difficulty sweeps. The default run is a small, deterministic smoke matrix that CI runs.
 * `npm run sweep` sets SWEEP=1 for the full matrix and prints a survival report.
 *
 * The bot is deliberately simple (no pathfinding), so absolute survival rates understate a human player.
 * Compare reports before and after a balance change rather than reading the numbers on their own.
 */
import { describe, expect, it, vi } from "vitest";
import { CLASS_ORDER } from "../src/game/constants";
import { simulate, summarise, type SimResult, type SimSpec } from "./sim";

// the project has no @types/node; this is all the sweep needs from it
declare const process: { env: Record<string, string | undefined>; stdout: { write(text: string): void } };

vi.mock("../src/game/narrator", () => ({ say: vi.fn(), sayOnce: vi.fn(), pop: vi.fn(), tickNarrator: vi.fn(), tutorial: vi.fn(), resetTutorial: vi.fn(), tipSeen: vi.fn() }));
vi.mock("../src/game/flow", async () => {
  // read S through the namespace: it is a live binding reassigned by newFloor
  const state = await import("../src/game/state");
  return {
    endRun: () => { state.S.state = "over"; },
    nextFloor: () => { state.S.state = "ready"; },
    bossClear: () => { state.S.state = "bossclear"; },
    pauseRun: vi.fn(), resumeRun: vi.fn(),
  };
});

/** Upgrade paths, prerequisites first. */
const PATHS: Record<string, string[]> = {
  none: [],
  firepower: ["rate", "rate", "dmg", "split", "explosive", "chain"],
  survival: ["arm", "arm", "food", "slow", "ironGut", "slow"],
  mobility: ["spd", "spd", "momentum", "rate", "range"],
};

const full = !!process.env.SWEEP;
const SOURCES = ["drain", "grunt", "biter", "shieldbearer", "general", "reaper", "boss", "champion bolt", "arrow", "bomb", "balloon", "bile", "poison", "rock", "spikes", "press"];

function matrix(seeds: number[], depths: number[], paths: string[]): SimSpec[] {
  const out: SimSpec[] = [];
  for (const depth of depths) for (const cls of CLASS_ORDER) for (const path of paths) for (const seed of seeds)
    out.push({ seed, depth, cls, path: PATHS[path], label: path, seconds: full ? 90 : 30 });
  return out;
}

function report(results: SimResult[]) {
  const rows = new Map<string, SimResult[]>();
  for (const r of results) {
    const key = `F${String(r.depth).padStart(2, "0")} ${r.cls.padEnd(8)} ${r.label}`;
    rows.set(key, [...(rows.get(key) ?? []), r]);
  }
  const lines = [...rows].map(([key, rs]) => {
    const s = summarise(rs);
    const fail = Object.entries(s.failures).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}×${n}`).join(", ") || "-";
    const boss = rs[0].bossFloor ? ` champion down ${rs.filter((r) => r.bossDefeated).length}/${rs.length}` : "";
    return `${key.padEnd(30)} survived ${s.survived}/${s.runs}${boss}  deaths: ${fail}`;
  });
  // stdout directly: the default reporter hides console output from passing tests
  process.stdout.write(["", "Difficulty sweep", ...lines, `Overall survival ${(summarise(results).survival * 100).toFixed(0)}%`, ""].join("\n"));
}

describe("difficulty sweep", () => {
  const specs = full
    ? matrix([1, 2, 3, 4, 5], [1, 5, 10, 15, 25, 50], Object.keys(PATHS))
    : matrix([1], [5], ["none", "firepower"]);

  it("simulates floors deterministically and reports survival and failure sources", { timeout: full ? 600_000 : 60_000 }, () => {
    const results = specs.map(simulate);
    for (const r of results) {
      expect(["died", "alive", "exited"]).toContain(r.outcome);
      expect(r.seconds).toBeGreaterThan(0);
      for (const [source, n] of Object.entries(r.hurtBy)) { expect(SOURCES).toContain(source); expect(n).toBeGreaterThan(0); }
      if (r.outcome === "died") expect(r.failure).not.toBeNull();
      // health drain is always running
      expect(r.hurtBy.drain).toBeGreaterThan(0);
    }
    if (full) report(results);
    else {
      // same spec, same result
      expect(simulate(specs[1])).toEqual(results[1]);
      const s = summarise(results);
      expect(s.runs).toBe(specs.length);
    }
  });
});
