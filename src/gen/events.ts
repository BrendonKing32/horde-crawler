/**
 * Optional floor events, overlaid on a finished floor:
 *
 *   &  blood shrine      +  supply cache      %  cursed idol
 *
 * Events use their own RNG stream (derived from the floor seed) and run after the floor has passed every
 * guarantee, so the base layout for a seed never changes. They are walk-over tiles placed only on open,
 * reachable floor, so they can't block the exit, a gate, a lever or a key. When no tile qualifies the floor
 * simply has no event; nothing is patched.
 */
import type { FloorMap } from "./generator";
import { makeRand } from "./rng";

export const EVENTS = { shrine: "&", cache: "+", idol: "%" } as const;
export type EventKind = keyof typeof EVENTS;
export const EVENT_KINDS = Object.keys(EVENTS) as EventKind[];
export const EVENT_CHARS = Object.values(EVENTS).join("");
export const eventKindOf = (c: string): EventKind | undefined => EVENT_KINDS.find((k) => EVENTS[k] === c);

/** Share of regular floors that get an event. Boss floors never do. */
export const EVENT_CHANCE = 0.6;
/** Minimum walking distance from the start, in tiles. */
export const EVENT_MIN_DIST = 10;
/** Tiles that block walking for reachability; doors, gates, life-force doors and hidden passages are treated as closed. */
const BLOCKS = "#tGLSHQDabc=W";

/** Walking distance from the start with every door, gate and hidden passage closed. */
function distances(m: string[]): Int32Array {
  const H = m.length, W = m[0].length, D = new Int32Array(W * H).fill(-1);
  let start = -1;
  for (let y = 0; y < H && start < 0; y++) { const x = m[y].indexOf("P"); if (x >= 0) start = y * W + x; }
  if (start < 0) return D;
  const queue = [start];
  D[start] = 0;
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i], x = k % W, y = (k - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || D[n] >= 0 || BLOCKS.includes(m[ny][nx])) continue;
      D[n] = D[k] + 1;
      queue.push(n);
    }
  }
  return D;
}

/** Return the floor with at most one event added. `seed` is the floor seed passed to buildFloor. */
export function placeEvent(m: FloorMap, seed: number, depth: number): FloorMap {
  if (depth % 5 === 0) return m;
  const rand = makeRand((seed ^ 0x9e3779b9) >>> 0);
  if (rand.next() >= EVENT_CHANCE) return m;
  const kind = rand.pick(EVENT_KINDS);
  // Reachable before any door or gate opens, so an event is never locked behind the route, and away from the start.
  const D = distances(m), W = m[0].length, candidates: [number, number][] = [];
  for (let y = 1; y < m.length - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (m[y][x] !== "." || D[y * W + x] < EVENT_MIN_DIST) continue;
    let open = true;
    for (let dy = -1; dy <= 1 && open; dy++) for (let dx = -1; dx <= 1; dx++) if (m[y + dy][x + dx] !== ".") { open = false; break; }
    if (open) candidates.push([x, y]);
  }
  if (!candidates.length) return m;
  const [x, y] = rand.pick(candidates);
  const out = m.map((row, ry) => (ry === y ? row.slice(0, x) + EVENTS[kind] + row.slice(x + 1) : row)) as FloorMap;
  out.tents = m.tents;
  return out;
}
