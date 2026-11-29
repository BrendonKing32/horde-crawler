import { afterEach, describe, expect, it, vi } from "vitest";
import { HIGH_SCORE_LIMIT, HISTORY_LIMIT, loadClass, loadRuns, saveClass, saveRun, type RunSummary } from "../src/game/storage";

function memoryStorage(limit = Infinity): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => {
      if (value.length > limit) throw new DOMException("Quota exceeded", "QuotaExceededError");
      data.set(key, value);
    },
  };
}

function run(score: number): RunSummary {
  return { endedAt: score, score, floor: 2, time: 23.5, kills: 4, spawners: 2, level: 3, cls: "warden", upgrades: { rate: 1 }, reason: "death" };
}

afterEach(() => vi.unstubAllGlobals());

describe("local run storage", () => {
  it("starts empty and round-trips versioned settings and run snapshots", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    expect(loadRuns()).toEqual({ runs: { version: 1, history: [], highScores: [] }, available: true });
    expect(loadClass()).toBeNull();
    saveClass("sapper");
    expect(loadClass()).toBe("sapper");
    expect(saveRun(run(100))).toBe(true);
    expect(loadRuns().runs.history).toEqual([run(100)]);
    const daily = { ...run(50), cls: "arcanist" as const, challenge: "Daily" };
    expect(saveRun(daily)).toBe(true);
    expect(loadRuns().runs.history[0]).toEqual(daily);
  });

  it("keeps recent runs bounded and high scores stable after history rolls over", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    saveRun(run(1000));
    saveRun({ ...run(1000), cls: "ranger" });
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) saveRun(run(i));
    const { history, highScores } = loadRuns().runs;
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0].score).toBe(HISTORY_LIMIT + 9);
    expect(highScores).toHaveLength(HIGH_SCORE_LIMIT);
    expect(highScores.slice(0, 2).map((r) => r.cls)).toEqual(["warden", "ranger"]);
    expect(highScores.map((r) => r.score)).toEqual([...highScores.map((r) => r.score)].sort((a, b) => b - a));
  });

  it("ignores malformed data, individual invalid records and unknown versions", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    storage.setItem("horde-crawler:runs", "{");
    expect(loadRuns().runs.history).toEqual([]);
    storage.setItem("horde-crawler:runs", JSON.stringify({ version: 1, history: [run(5), { ...run(4), time: -1 }, null], highScores: [run(5), { ...run(4), upgrades: { rate: "bad" } }] }));
    expect(loadRuns().runs.history).toEqual([run(5)]);
    expect(loadRuns().runs.highScores).toEqual([run(5)]);
    storage.setItem("horde-crawler:runs", JSON.stringify({ version: 2, history: [run(5)], highScores: [run(5)] }));
    storage.setItem("horde-crawler:class", "other");
    expect(loadRuns().runs.history).toEqual([]);
    expect(loadClass()).toBeNull();
  });

  it("prunes older history when storage is full without dropping high scores", () => {
    const storage = memoryStorage(3200);
    vi.stubGlobal("localStorage", storage);
    for (let i = 0; i < 30; i++) expect(saveRun(run(i))).toBe(true);
    const { history, highScores } = loadRuns().runs;
    expect(history.length).toBeLessThan(30);
    expect(history[0].score).toBe(29);
    expect(highScores.map((r) => r.score)).toEqual([29, 28, 27, 26, 25, 24, 23, 22, 21, 20]);
  });

  it("fails safely when storage is unavailable or cannot fit a run", () => {
    vi.stubGlobal("localStorage", memoryStorage(1));
    expect(saveRun(run(1))).toBe(false);
    expect(loadRuns().runs.history).toEqual([]);
    saveClass("warden");
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(loadRuns().available).toBe(false);
    expect(saveRun(run(1))).toBe(false);
    expect(loadClass()).toBeNull();
    expect(() => saveClass("warden")).not.toThrow();
  });
});
