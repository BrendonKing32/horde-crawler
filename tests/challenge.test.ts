import { describe, expect, it } from "vitest";
import {
  BOARD_SIZE, BOARDS_KEPT, MAX_SEED, challengeFor, compareEntries, hashSeed, isoWeek, parseSeed, readBoard, readLastSeed,
  recordEntry, seedLink, validEntry, writeLastSeed, type BoardEntry, type Store,
} from "../src/game/challenge";

class MemStore implements Store {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

const throwing: Store = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); } };

const entry = (over: Partial<BoardEntry> = {}): BoardEntry => ({ score: 1000, depth: 3, time: 120, cls: "warden", build: "Firepower build", at: 1, ...over });

describe("seeds", () => {
  it("keeps numeric seeds, hashes text, and rejects empty input", () => {
    expect(parseSeed("12345")).toBe(12345);
    expect(parseSeed(" 42 ")).toBe(42);
    expect(parseSeed("")).toBeNull();
    expect(parseSeed(null)).toBeNull();
    expect(parseSeed("goblin")).toBe(hashSeed("goblin"));
    expect(parseSeed(String(MAX_SEED + 1))).toBe(hashSeed(String(MAX_SEED + 1)));
    for (const s of ["a", "goblin", "daily-2026-01-01"]) {
      const h = hashSeed(s);
      expect(Number.isInteger(h) && h >= 0 && h <= MAX_SEED).toBe(true);
      expect(hashSeed(s)).toBe(h);
    }
  });

  it("builds a share link that only carries the seed", () => {
    expect(seedLink("https://example.test/play/?class=ranger#x", 77)).toBe("https://example.test/play/?seed=77");
  });

  it("persists the last seed and survives broken storage", () => {
    const store = new MemStore();
    expect(readLastSeed(store)).toBeNull();
    writeLastSeed(store, 9001);
    expect(readLastSeed(store)).toBe(9001);
    expect(readLastSeed(throwing)).toBeNull();
    expect(() => writeLastSeed(throwing, 1)).not.toThrow();
    expect(readLastSeed(null)).toBeNull();
  });
});

describe("challenge periods", () => {
  it("gives everyone the same daily seed for a UTC day", () => {
    const a = challengeFor("daily", new Date("2026-11-29T00:00:01Z"));
    const b = challengeFor("daily", new Date("2026-11-29T23:59:59Z"));
    const c = challengeFor("daily", new Date("2026-11-30T00:00:00Z"));
    expect(a).toEqual(b);
    expect(a.key).toBe("daily-2026-11-29");
    expect(c.seed).not.toBe(a.seed);
  });

  it("uses ISO weeks, including across the year boundary", () => {
    expect(isoWeek(new Date("2026-11-29T12:00:00Z"))).toEqual({ year: 2026, week: 48 });
    expect(isoWeek(new Date("2026-01-01T12:00:00Z"))).toEqual({ year: 2026, week: 1 });
    expect(isoWeek(new Date("2027-01-01T12:00:00Z"))).toEqual({ year: 2026, week: 53 });
    expect(isoWeek(new Date("2024-12-30T12:00:00Z"))).toEqual({ year: 2025, week: 1 });
    const mon = challengeFor("weekly", new Date("2026-11-23T00:00:00Z")), sun = challengeFor("weekly", new Date("2026-11-29T23:00:00Z"));
    expect(mon.key).toBe("weekly-2026-W48");
    expect(sun.seed).toBe(mon.seed);
    expect(challengeFor("weekly", new Date("2026-11-30T00:00:00Z")).seed).not.toBe(mon.seed);
    expect(mon.seed).not.toBe(challengeFor("daily", new Date("2026-11-23T00:00:00Z")).seed);
  });
});

describe("challenge leaderboard", () => {
  it("orders by score, then depth, then time, then who finished first", () => {
    const list = [
      entry({ score: 500, at: 1 }),
      entry({ score: 900, depth: 2, at: 2 }),
      entry({ score: 900, depth: 4, time: 300, at: 3 }),
      entry({ score: 900, depth: 4, time: 200, at: 5 }),
      entry({ score: 900, depth: 4, time: 200, at: 4 }),
    ];
    expect([...list].sort(compareEntries).map((e) => e.at)).toEqual([4, 5, 3, 2, 1]);
  });

  it("records ranks, caps the board, and reports non-placing runs", () => {
    const store = new MemStore(), key = "daily-2026-11-29";
    expect(readBoard(store, key)).toEqual([]);
    for (let i = 0; i < BOARD_SIZE; i++) expect(recordEntry(store, key, entry({ score: 100 * (i + 1), at: i })).rank).toBe(1);
    expect(readBoard(store, key)).toHaveLength(BOARD_SIZE);
    expect(recordEntry(store, key, entry({ score: 50, at: 99 })).rank).toBeNull();
    const tie = recordEntry(store, key, entry({ score: 500, depth: 3, time: 120, at: 100 }));
    // ties with the existing 500 on every field but finishing later, so it ranks just below it
    expect(tie.rank).toBe(7);
    expect(readBoard(store, key).map((e) => e.score)).toEqual([1000, 900, 800, 700, 600, 500, 500, 400, 300, 200]);
  });

  it("drops malformed and incomplete entries and recovers from corrupted storage", () => {
    const store = new MemStore(), key = "weekly-2026-W48";
    store.setItem("hc.challenges.v1", JSON.stringify({ [key]: [entry({ score: 10 }), { score: 999 }, null, "x", entry({ depth: 0 }), entry({ score: Number.NaN })] }));
    expect(readBoard(store, key).map((e) => e.score)).toEqual([10]);
    expect(validEntry({ ...entry(), cls: undefined })).toBe(false);
    expect(recordEntry(store, key, { ...entry(), time: -1 }).rank).toBeNull();
    store.setItem("hc.challenges.v1", "{not json");
    expect(readBoard(store, key)).toEqual([]);
    expect(recordEntry(store, key, entry()).rank).toBe(1);
    store.setItem("hc.challenges.v1", "[1,2,3]");
    expect(readBoard(store, key)).toEqual([]);
  });

  it("keeps playing when storage is missing or throws", () => {
    expect(readBoard(null, "daily-x")).toEqual([]);
    expect(recordEntry(null, "daily-x", entry()).rank).toBe(1);
    expect(readBoard(throwing, "daily-x")).toEqual([]);
    expect(recordEntry(throwing, "daily-x", entry())).toEqual({ board: [entry()], rank: 1 });
  });

  it("keeps boards for only the most recent periods", () => {
    const store = new MemStore();
    for (let d = 1; d <= BOARDS_KEPT + 5; d++) recordEntry(store, `daily-2026-01-${String(d).padStart(2, "0")}`, entry());
    recordEntry(store, "weekly-2026-W01", entry());
    const kept = Object.keys(JSON.parse(store.getItem("hc.challenges.v1")!));
    expect(kept.filter((k) => k.startsWith("daily-"))).toHaveLength(BOARDS_KEPT);
    expect(kept).toContain("daily-2026-01-35");
    expect(kept).not.toContain("daily-2026-01-01");
    expect(kept).toContain("weekly-2026-W01");
  });
});
