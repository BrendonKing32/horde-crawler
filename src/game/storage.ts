import type { ClassId } from "./constants";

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
}

interface RunStorage {
  version: 1;
  history: RunSummary[];
  highScores: RunSummary[];
}

interface SettingsStorage {
  version: 1;
  cls: ClassId;
  startDepth: number;
}

const RUNS_KEY = "horde-crawler:runs";
const SETTINGS_KEY = "horde-crawler:settings";
export const HISTORY_LIMIT = 50;
export const HIGH_SCORE_LIMIT = 10;

const emptyRuns = (): RunStorage => ({ version: 1, history: [], highScores: [] });
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isClass = (value: unknown): value is ClassId => value === "warden" || value === "ranger";

function isRun(value: unknown): value is RunSummary {
  if (!isObject(value) || !isObject(value.upgrades)) return false;
  const upgrades = Object.entries(value.upgrades);
  return isCount(value.endedAt) && value.endedAt <= 8640000000000000 &&
    isCount(value.score) && isCount(value.floor) && value.floor > 0 &&
    typeof value.time === "number" && Number.isFinite(value.time) && value.time >= 0 &&
    isCount(value.kills) && isCount(value.spawners) &&
    isCount(value.level) && value.level > 0 && isClass(value.cls) &&
    (value.reason === "death" || value.reason === "victory") &&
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

export function loadSettings(): SettingsStorage | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (isObject(value) && value.version === 1 && isClass(value.cls) &&
      isCount(value.startDepth) && value.startDepth >= 1 && value.startDepth <= 46 && value.startDepth % 5 === 1)
      return { version: 1, cls: value.cls, startDepth: value.startDepth };
  } catch { /* Storage may be unavailable or malformed. */ }
  return null;
}

export function saveSettings(cls: ClassId, startDepth: number): void {
  try {
    const value: SettingsStorage = { version: 1, cls, startDepth };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  } catch { /* Settings are optional. */ }
}
