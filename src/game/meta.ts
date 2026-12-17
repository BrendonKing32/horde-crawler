/**
 * Local meta progression: achievements earned from finished runs, and the cosmetic trails and opt-in
 * starting modifiers they unlock. DOM-free: storage is passed in, and every read tolerates missing,
 * unavailable or corrupted data. Nothing here raises combat stats; a fresh profile plays exactly as before.
 */
import { CLASS_ORDER, type ClassId } from "./constants";
import type { Store } from "./challenge";

export type TrailId = "ember" | "spectral" | "verdant" | "gilded";
export type ModifierId = "hunger" | "emptyFlask";

/** What a finished run contributes to meta progression. */
export interface RunOutcome {
  depth: number;
  cls: ClassId;
  /** Champions defeated this run. */
  bosses: number;
  /** buildName() of the run's upgrades. */
  build: string;
  challenge: boolean;
  modifier: ModifierId | null;
}

export interface Achievement {
  id: string;
  name: string;
  /** The rule, shown to the player before and after earning it. */
  rule: string;
  test: (run: RunOutcome) => boolean;
  unlocks?: { trail: TrailId } | { modifier: ModifierId };
}

const reach = (n: number) => (r: RunOutcome) => r.depth >= n;
const veteran = (cls: ClassId, name: string): Achievement =>
  ({ id: `veteran-${cls}`, name: `${name} veteran`, rule: `Reach floor 10 as the ${name}.`, test: (r) => r.cls === cls && r.depth >= 10 });

export const ACHIEVEMENTS: Achievement[] = [
  { id: "delver", name: "Delver", rule: "Reach floor 5.", test: reach(5), unlocks: { trail: "ember" } },
  { id: "deep", name: "Deep delver", rule: "Reach floor 15.", test: reach(15), unlocks: { modifier: "hunger" } },
  { id: "abyss", name: "Abyss walker", rule: "Reach floor 30.", test: reach(30), unlocks: { trail: "gilded" } },
  { id: "beyond", name: "Beyond the map", rule: "Reach floor 50.", test: reach(50) },
  { id: "slayer", name: "Champion slayer", rule: "Defeat a champion.", test: (r) => r.bosses >= 1, unlocks: { trail: "spectral" } },
  { id: "warlord", name: "Warlord", rule: "Defeat 3 champions in one run.", test: (r) => r.bosses >= 3, unlocks: { modifier: "emptyFlask" } },
  { id: "plague", name: "Plague survivor", rule: "Clear the Plague Ward (reach floor 21).", test: reach(21), unlocks: { trail: "verdant" } },
  { id: "foundry", name: "Gears and grit", rule: "Clear the Clockwork Foundry (reach floor 36).", test: reach(36) },
  veteran("warden", "Warden"),
  veteran("ranger", "Ranger"),
  veteran("arcanist", "Arcanist"),
  veteran("sapper", "Sapper"),
  { id: "specialist", name: "Specialist", rule: "End a run on floor 5 or deeper with a single-archetype build.", test: (r) => r.depth >= 5 && / build( · |$)/.test(r.build) },
  { id: "hybrid", name: "Jack of all trades", rule: "End a run on floor 5 or deeper with a hybrid build.", test: (r) => r.depth >= 5 && r.build.includes(" hybrid") },
  { id: "challenger", name: "Challenger", rule: "Finish a daily or weekly challenge.", test: (r) => r.challenge },
  { id: "ascetic", name: "Ascetic", rule: "Reach floor 10 with a starting modifier on.", test: (r) => !!r.modifier && !r.challenge && r.depth >= 10 },
];

export const TRAILS: Record<TrailId, { name: string; color: string }> = {
  ember: { name: "Ember", color: "#f2a541" },
  spectral: { name: "Spectral", color: "#c9b6ff" },
  verdant: { name: "Verdant", color: "#7fd18b" },
  gilded: { name: "Gilded", color: "#e8c45a" },
};

/** Opt-in handicaps: they make a run harder, never stronger, and are ignored in challenge runs. */
export const MODIFIERS: Record<ModifierId, { name: string; desc: string }> = {
  hunger: { name: "Hunger", desc: "Health drains 30% faster." },
  emptyFlask: { name: "Empty flask", desc: "Start the run with no potion." },
};
export const HUNGER_DRAIN = 1.3;

export interface MetaData {
  version: 1;
  /** Achievement id → when it was earned (epoch ms). */
  achievements: Record<string, number>;
  stats: { runs: number; bosses: number; bestDepth: number };
  trail: TrailId | null;
  modifier: ModifierId | null;
}

const META_KEY = "horde-crawler:meta";
const IDS = new Set(ACHIEVEMENTS.map((a) => a.id));

export const emptyMeta = (): MetaData => ({ version: 1, achievements: {}, stats: { runs: 0, bosses: 0, bestDepth: 0 }, trail: null, modifier: null });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const isTrail = (v: unknown): v is TrailId => typeof v === "string" && v in TRAILS;
const isModifier = (v: unknown): v is ModifierId => typeof v === "string" && v in MODIFIERS;

/** Clean any parsed value into valid meta data; unknown versions and junk come back empty. */
export function parseMeta(raw: unknown): MetaData {
  if (!isObject(raw) || raw.version !== 1) return emptyMeta();
  const meta = emptyMeta();
  if (isObject(raw.achievements))
    for (const [id, at] of Object.entries(raw.achievements)) if (IDS.has(id) && count(at)) meta.achievements[id] = count(at);
  if (isObject(raw.stats)) meta.stats = { runs: count(raw.stats.runs), bosses: count(raw.stats.bosses), bestDepth: count(raw.stats.bestDepth) };
  // a chosen reward must still be unlocked (e.g. after an edited or partial backup)
  if (isTrail(raw.trail) && unlockedTrails(meta).includes(raw.trail)) meta.trail = raw.trail;
  if (isModifier(raw.modifier) && unlockedModifiers(meta).includes(raw.modifier)) meta.modifier = raw.modifier;
  return meta;
}

export function readMeta(store: Store | null): MetaData {
  try { return parseMeta(JSON.parse(store?.getItem(META_KEY) ?? "null")); } catch { return emptyMeta(); }
}

/** Returns false when storage is unavailable or full; the in-memory result still stands for this session. */
export function writeMeta(store: Store | null, meta: MetaData): boolean {
  if (!store) return false;
  try { store.setItem(META_KEY, JSON.stringify(meta)); return true; } catch { return false; }
}

export const unlockedTrails = (meta: MetaData): TrailId[] =>
  ACHIEVEMENTS.flatMap((a) => (meta.achievements[a.id] && a.unlocks && "trail" in a.unlocks ? [a.unlocks.trail] : []));
export const unlockedModifiers = (meta: MetaData): ModifierId[] =>
  ACHIEVEMENTS.flatMap((a) => (meta.achievements[a.id] && a.unlocks && "modifier" in a.unlocks ? [a.unlocks.modifier] : []));

/** Fold a finished run into the meta data. Returns the new data and the achievements it earned, in list order. */
export function recordOutcome(meta: MetaData, run: RunOutcome, now = Date.now()): { meta: MetaData; earned: Achievement[] } {
  const next: MetaData = {
    ...meta,
    achievements: { ...meta.achievements },
    stats: { runs: meta.stats.runs + 1, bosses: meta.stats.bosses + run.bosses, bestDepth: Math.max(meta.stats.bestDepth, run.depth) },
  };
  const earned = ACHIEVEMENTS.filter((a) => !next.achievements[a.id] && a.test(run));
  for (const a of earned) next.achievements[a.id] = now;
  return { meta: next, earned };
}

/** The modifier that applies to a run: none in challenges, and only if it is unlocked. */
export function activeModifier(meta: MetaData, challenge: boolean): ModifierId | null {
  return !challenge && meta.modifier && unlockedModifiers(meta).includes(meta.modifier) ? meta.modifier : null;
}

// ---------------------------------------------------------------- backup

/** Every local key a backup carries. Other parts of the game validate their own data when they read it. */
export const BACKUP_KEYS = ["horde-crawler-settings", "horde-crawler:class", "horde-crawler:runs", META_KEY] as const;

/** One JSON string holding settings, class pick, run history and meta progress. */
export function exportBackup(store: Store | null): string {
  const data: Record<string, string> = {};
  for (const key of BACKUP_KEYS) {
    try { const v = store?.getItem(key); if (v !== null && v !== undefined) data[key] = v; } catch { /* skip unreadable */ }
  }
  return JSON.stringify({ game: "horde-crawler", version: 1, data });
}

/**
 * Restore a backup. Nothing is written unless the whole backup parses and every value is JSON or a known
 * class id; unknown keys are ignored. Each stored part is still validated again when the game reads it.
 */
export function importBackup(store: Store | null, text: string): boolean {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return false; }
  if (!isObject(parsed) || parsed.game !== "horde-crawler" || parsed.version !== 1 || !isObject(parsed.data)) return false;
  const writes: [string, string][] = [];
  for (const key of BACKUP_KEYS) {
    const v = parsed.data[key];
    if (v === undefined) continue;
    if (typeof v !== "string" || v.length > 200_000) return false;
    if (key === "horde-crawler:class") { if (!CLASS_ORDER.includes(v as ClassId)) return false; }
    else { try { JSON.parse(v); } catch { return false; } }
    writes.push([key, key === META_KEY ? JSON.stringify(parseMeta(JSON.parse(v))) : v]);
  }
  if (!store || !writes.length) return false;
  try { for (const [k, v] of writes) store.setItem(k, v); return true; } catch { return false; }
}
