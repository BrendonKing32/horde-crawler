/** Local run history and high scores. Every read tolerates missing, unavailable or corrupted storage. */
import { CLASS_ORDER, type ClassId } from "./constants";
import { MODIFIERS, type ModifierId } from "./meta";

export interface RunSummary {
  endedAt: number;
  score: number;
  floor: number;
  time: number;
  kills: number;
  spawners: number;
  level: number;
  cls: ClassId;
  upgrades: Record<string, number>;
  reason: "death" | "victory";
  /** Challenge label ("Daily", "Weekly") for challenge runs. */
  challenge?: string;
  /** The opt-in starting modifier the run was played with. */
  modifier?: ModifierId;
}

interface RunStorage {
  version: 1;
  history: RunSummary[];
  highScores: RunSummary[];
}

const RUNS_KEY = "horde-crawler:runs";
const CLASS_KEY = "horde-crawler:class";
export const HISTORY_LIMIT = 50;
export const HIGH_SCORE_LIMIT = 10;

const emptyRuns = (): RunStorage => ({ version: 1, history: [], highScores: [] });
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isClass = (value: unknown): value is ClassId => CLASS_ORDER.includes(value as ClassId);

function isRun(value: unknown): value is RunSummary {
  if (!isObject(value) || !isObject(value.upgrades)) return false;
  const upgrades = Object.entries(value.upgrades);
  return isCount(value.endedAt) && value.endedAt <= 8640000000000000 &&
    isCount(value.score) && isCount(value.floor) && value.floor > 0 &&
    typeof value.time === "number" && Number.isFinite(value.time) && value.time >= 0 &&
    isCount(value.kills) && isCount(value.spawners) &&
    isCount(value.level) && value.level > 0 && isClass(value.cls) &&
    (value.reason === "death" || value.reason === "victory") &&
    (value.challenge === undefined || (typeof value.challenge === "string" && value.challenge.length <= 32)) &&
    (value.modifier === undefined || (typeof value.modifier === "string" && value.modifier in MODIFIERS)) &&
    upgrades.length <= 100 && upgrades.every(([id, rank]) => id.length > 0 && id.length <= 64 && isCount(rank) && rank > 0);
}

function readRuns(storage: Storage): RunStorage {
  const text = storage.getItem(RUNS_KEY);
  try {
    const raw: unknown = JSON.parse(text ?? "null");
    if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.history) || !Array.isArray(raw.highScores)) return emptyRuns();
    return {
      version: 1,
      history: raw.history.filter(isRun).slice(0, HISTORY_LIMIT),
      highScores: raw.highScores.filter(isRun).sort((a, b) => b.score - a.score).slice(0, HIGH_SCORE_LIMIT),
    };
  } catch {
    return emptyRuns();
  }
}

export function loadRuns(): { runs: RunStorage; available: boolean } {
  try {
    return { runs: readRuns(localStorage), available: true };
  } catch {
    return { runs: emptyRuns(), available: false };
  }
}

export function saveRun(run: RunSummary): boolean {
  if (!isRun(run)) return false;
  try {
    const storage = localStorage;
    const runs = readRuns(storage);
    runs.history = [run, ...runs.history].slice(0, HISTORY_LIMIT);
    runs.highScores = [...runs.highScores, run].sort((a, b) => b.score - a.score).slice(0, HIGH_SCORE_LIMIT);
    while (true) {
      try {
        storage.setItem(RUNS_KEY, JSON.stringify(runs));
        return true;
      } catch {
        if (runs.history.length > 1) runs.history.pop();
        else return false;
      }
    }
  } catch {
    return false;
  }
}

/** The last class picked, so a reload keeps it. */
export function loadClass(): ClassId | null {
  try {
    const value = localStorage.getItem(CLASS_KEY);
    return isClass(value) ? value : null;
  } catch { return null; }
}

export function saveClass(cls: ClassId): void {
  try { localStorage.setItem(CLASS_KEY, cls); } catch { /* Optional: the pick still applies this session. */ }
}
