/**
 * Run seeds and fixed-seed challenge runs with a local leaderboard. DOM-free: storage is passed in, and
 * every read tolerates missing, unavailable or corrupted data.
 */
import type { ClassId } from "./constants";

export type ChallengeKind = "daily" | "weekly";

export interface Challenge {
  kind: ChallengeKind;
  /** Stable id for the period, e.g. "daily-2026-11-29" or "weekly-2026-W48". */
  key: string;
  label: string;
  seed: number;
}

export interface BoardEntry {
  score: number;
  depth: number;
  /** Seconds. */
  time: number;
  cls: ClassId;
  build: string;
  /** When the run ended (epoch ms). */
  at: number;
}

/** Minimal storage surface (localStorage satisfies it). */
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const MAX_SEED = 2 ** 31 - 1;
export const BOARD_SIZE = 10;
/** How many challenge periods to keep boards for. */
export const BOARDS_KEPT = 30;
const BOARDS_KEY = "hc.challenges.v1";
const LAST_SEED_KEY = "hc.lastSeed.v1";

/** FNV-1a: a stable 31-bit seed from a string. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) & MAX_SEED;
}

/** Parse a typed or linked seed. Whole numbers in range are kept as is; any other text is hashed. */
export function parseSeed(text: string | null | undefined): number | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) { const n = Number(t); if (Number.isSafeInteger(n) && n <= MAX_SEED) return n; }
  return hashSeed(t);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO-8601 week of a UTC date: weeks start Monday, and week 1 holds the year's first Thursday. */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { year: d.getUTCFullYear(), week: Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7) };
}

/** The current daily or weekly challenge, by UTC date, so everyone shares the same seed. */
export function challengeFor(kind: ChallengeKind, now = new Date()): Challenge {
  let period: string;
  if (kind === "daily") period = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  else { const { year, week } = isoWeek(now); period = `${year}-W${pad(week)}`; }
  const key = `${kind}-${period}`;
  return { kind, key, label: `${kind === "daily" ? "Daily" : "Weekly"} ${period}`, seed: hashSeed(`horde-crawler:${key}`) };
}

/** Higher score first; ties go to the deeper run, then the faster one, then whoever finished first. */
export const compareEntries = (a: BoardEntry, b: BoardEntry) =>
  b.score - a.score || b.depth - a.depth || a.time - b.time || a.at - b.at;

const num = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isFinite(v) && v >= min;

/** Only complete, well-formed results count. */
export function validEntry(x: unknown): x is BoardEntry {
  if (!x || typeof x !== "object") return false;
  const e = x as Record<string, unknown>;
  return num(e.score) && num(e.depth, 1) && num(e.time) && num(e.at) && typeof e.cls === "string" && typeof e.build === "string";
}

/** localStorage if it works, else null (private mode, disabled storage, no DOM). */
export function safeStore(): Store | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    s.setItem("hc.probe", "1");
    return s;
  } catch { return null; }
}

function readAll(store: Store | null): Record<string, unknown[]> {
  try {
    const raw = store?.getItem(BOARDS_KEY);
    const data: unknown = raw ? JSON.parse(raw) : {};
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, unknown[]> = {};
    for (const [k, v] of Object.entries(data)) if (Array.isArray(v)) out[k] = v;
    return out;
  } catch { return {}; }
}

/** The board for one challenge, best first. Malformed entries are dropped. */
export function readBoard(store: Store | null, key: string): BoardEntry[] {
  return (readAll(store)[key] ?? []).filter(validEntry).sort(compareEntries).slice(0, BOARD_SIZE);
}

/**
 * Record a finished challenge run. Returns the updated board and the run's 1-based rank, or null if it
 * didn't place (or was invalid). Storage failures leave the in-memory result intact.
 */
export function recordEntry(store: Store | null, key: string, entry: BoardEntry): { board: BoardEntry[]; rank: number | null } {
  if (!validEntry(entry)) return { board: readBoard(store, key), rank: null };
  const all = readAll(store);
  const board = [...(all[key] ?? []).filter(validEntry), entry].sort(compareEntries).slice(0, BOARD_SIZE);
  const index = board.indexOf(entry);
  all[key] = board;
  // keep only the most recent periods of each kind (keys sort by date within a kind)
  const keep = new Set(["daily", "weekly"].flatMap((kind) => Object.keys(all).filter((k) => k.startsWith(`${kind}-`)).sort().reverse().slice(0, BOARDS_KEPT)));
  for (const k of Object.keys(all)) if (!keep.has(k)) delete all[k];
  try { store?.setItem(BOARDS_KEY, JSON.stringify(all)); } catch { /* full or unavailable: keep playing */ }
  return { board, rank: index >= 0 ? index + 1 : null };
}

export function readLastSeed(store: Store | null): number | null {
  try { return parseSeed(store?.getItem(LAST_SEED_KEY)); } catch { return null; }
}

export function writeLastSeed(store: Store | null, seed: number) {
  try { store?.setItem(LAST_SEED_KEY, String(seed)); } catch { /* ignore */ }
}

/** A link that starts a run on this seed. */
export function seedLink(href: string, seed: number): string {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("seed", String(seed));
  return url.toString();
}
