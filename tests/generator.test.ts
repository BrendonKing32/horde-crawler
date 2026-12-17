import { describe, expect, it } from "vitest";
import { AREA, GATES, GENERAL, LEVERS, LIFE_DOOR, areaOf, buildFloor, lifeDoorNeed, type FloorMap } from "../src/gen/generator";
import { archive, caverns, catacombs, crypt, fairgrounds, foundry, hollow, makeKit, observatory, plagueWard } from "../src/gen/layouts";
import { makeRand } from "../src/gen/rng";

type Pt = [number, number];
const N4: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SOLID = "#tGLSHQ"; // walls, trees, spawners, coffins, hidden passages, quicksand

function find(m: string[], c: string): Pt[] {
  const out: Pt[] = [];
  m.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === c) out.push([x, y]); }));
  return out;
}

function reachableIgnoringObjects(m: string[], openGates: string, reveal: boolean): Set<number> {
  const [start] = find(m, "P"), width = m[0].length;
  const seen = new Set([start[1] * width + start[0]]), queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy, c = m[ny]?.[nx], key = ny * width + nx;
      if (!c || c === "#" || c === "D" || c === LIFE_DOOR || (c === "H" && !reveal) || (GATES.includes(c) && !openGates.includes(c)) || seen.has(key)) continue;
      seen.add(key); queue.push([nx, ny]);
    }
  }
  return seen;
}

/**
 * Play the floor greedily: pull every reachable lever, spend keys on reachable doorways, slay reachable
 * Generals (the life-force door opens once all of them can be reached), repeat until the exit is
 * reachable or nothing changes. Records rule violations on the way.
 */
function playThrough(m: FloorMap, depth: number) {
  const W = m[0].length;
  const [P] = find(m, "P"), [X] = find(m, "X");
  const problems: string[] = [];
  const opened = new Set<number>(); // door tiles opened with a key
  const usedKeys = new Set<string>();
  let gatesOpen = "", lifeOpen = !find(m, LIFE_DOOR).length;

  const reach = () => {
    const seen = new Set([P[1] * W + P[0]]), q: Pt[] = [P];
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      for (const [dx, dy] of N4) {
        const X2 = x + dx, Y2 = y + dy, c = m[Y2][X2], k = Y2 * W + X2;
        if (seen.has(k) || SOLID.includes(c)) continue;
        if (c === "D" && !opened.has(k)) continue;
        if (GATES.includes(c) && !gatesOpen.includes(c)) continue;
        if (c === LIFE_DOOR && !lifeOpen) continue;
        seen.add(k); q.push([X2, Y2]);
      }
    }
    return seen;
  };
  const has = (r: Set<number>, [x, y]: Pt) => r.has(y * W + x);

  for (let step = 0; step < 30; step++) {
    const r = reach();
    if (has(r, X)) break;
    let progress = false;
    for (let i = 0; i < 3; i++) {
      const gate = GATES[i];
      if (gatesOpen.includes(gate)) continue;
      for (const lv of find(m, LEVERS[i])) if (has(r, lv)) {
        if (!find(m, "F").some((f) => has(r, f))) problems.push(`no food before gate ${gate}`);
        gatesOpen += gate; progress = true;
      }
    }
    if (progress) continue;
    if (!lifeOpen && find(m, GENERAL).filter((n) => has(r, n)).length >= lifeDoorNeed(depth)) { lifeOpen = true; continue; }
    const key = find(m, "K").find((k) => has(r, k) && !usedKeys.has(k.join()));
    const door = find(m, "D").find(([x, y]) => !opened.has(y * W + x) && N4.some(([dx, dy]) => r.has((y + dy) * W + x + dx)));
    if (key && door) {
      usedKeys.add(key.join());
      const st: Pt[] = [door];
      while (st.length) {
        const [x, y] = st.pop()!, k = y * W + x;
        if (m[y]?.[x] !== "D" || opened.has(k)) continue;
        opened.add(k);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) st.push([x + dx, y + dy]);
      }
      continue;
    }
    break;
  }
  if (!has(reach(), X)) problems.push("exit unreachable");
  return { problems, gates: gatesOpen.length };
}

const FLOORS_PER_DEPTH = 24;

describe("floor generator", () => {
  it("maps floors to areas every five floors", () => {
    expect([1, 5, 6, 11, 16, 21, 26, 31, 36, 41, 46, 51].map(areaOf)).toEqual([
      AREA.CRYPT, AREA.CRYPT, AREA.CAVERNS, AREA.CATACOMBS, AREA.PLAGUE, AREA.CARNIVAL,
      AREA.ARCHIVE, AREA.FOUNDRY, AREA.HOLLOW, AREA.OBSERVATORY, AREA.DESERT, AREA.CRYPT,
    ]);
  });

  it("is deterministic for a seed", () => {
    expect(buildFloor(1234, 7).join("\n")).toBe(buildFloor(1234, 7).join("\n"));
  });

  it("fills the larger footprint with rooms in every layout", () => {
    for (const layout of [crypt, caverns, catacombs, plagueWard, fairgrounds, archive, foundry, hollow, observatory]) {
      const samples = Array.from({ length: 8 }, (_, seed) => layout(makeKit(makeRand(seed * 7919))))
        .filter((rooms) => rooms !== null);
      expect(samples.length, layout.name).toBeGreaterThan(0);
      expect(samples.reduce((sum, rooms) => sum + rooms.length, 0) / samples.length, layout.name).toBeGreaterThan(15);
      for (const rooms of samples) {
        expect(Math.max(...rooms.map((r) => r.x + r.w)), layout.name).toBeGreaterThan(52);
        expect(Math.max(...rooms.map((r) => r.y + r.h)), layout.name).toBeGreaterThan(38);
      }
    }
  });

  it("maintains spawner and supply density on larger floors", () => {
    for (let depth = 1; depth <= 50; depth += 5) {
      const maps = Array.from({ length: 4 }, (_, seed) => buildFloor(seed * 7919 + depth, depth));
      const average = (symbols: string) => maps.reduce((sum, m) =>
        sum + [...symbols].reduce((n, c) => n + find(m, c).length, 0), 0) / maps.length;
      expect(average("GL"), `spawners at depth ${depth}`).toBeGreaterThanOrEqual(depth === 1 ? 15 : 26);
      expect(average("F"), `food at depth ${depth}`).toBeGreaterThanOrEqual(11);
      expect(average("R"), `reapers at depth ${depth}`).toBeGreaterThanOrEqual(depth === 1 ? 2 : 8);
      expect(average("O"), `potions at depth ${depth}`).toBeGreaterThanOrEqual(average("R"));
    }
  }, 30_000);

  for (let depth = 1; depth <= 50; depth++) {
    it(`floor ${depth}: every floor is winnable and follows the placement rules`, () => {
      for (let s = 0; s < FLOORS_PER_DEPTH; s++) {
        const m = buildFloor(s * 7919 + depth, depth);
        expect(m.length).toBe(48);
        expect(m.every((row) => row.length === 66)).toBe(true);
        expect(find(m, "P")).toHaveLength(1);
        expect(find(m, "X")).toHaveLength(1);
        // every gate on the floor has exactly one matching lever
        for (let i = 0; i < 3; i++) if (find(m, GATES[i]).length) expect(find(m, LEVERS[i])).toHaveLength(1);
        const { problems, gates } = playThrough(m, depth);
        // a life-force door comes with exactly its quota of Generals, only on eligible floors
        const lifeDoor = find(m, LIFE_DOOR).length > 0;
        if (!lifeDoorNeed(depth)) expect(lifeDoor).toBe(false);
        expect(find(m, GENERAL)).toHaveLength(lifeDoor ? lifeDoorNeed(depth) : 0);
        expect(problems, `seed ${s * 7919 + depth}\n${m.join("\n")}`).toEqual([]);
        expect(gates).toBeGreaterThanOrEqual(1);
        // area features only appear in their area
        const area = areaOf(depth);
        expect(find(m, "S").length > 0).toBe(area === AREA.CRYPT);
        if (area !== AREA.CATACOMBS) expect(find(m, "^")).toHaveLength(0);
        if (area !== AREA.PLAGUE) expect(find(m, "~")).toHaveLength(0);
        if (area !== AREA.CARNIVAL) expect(m.tents ?? []).toHaveLength(0);
        if (area === AREA.CARNIVAL) expect(find(m, "t").length).toBeGreaterThan(0);
        else expect(find(m, "t")).toHaveLength(0);
        for (const [feature, owner] of [["V", AREA.FOUNDRY], ["M", AREA.FOUNDRY], ["U", AREA.HOLLOW], ["H", AREA.OBSERVATORY], ["Q", AREA.DESERT]] as const) {
          if (area !== owner) expect(find(m, feature)).toHaveLength(0);
          else expect(find(m, feature).length).toBeGreaterThan(0);
        }
        if (area === AREA.OBSERVATORY) for (let i = 0; i <= 3; i++) {
          const before = reachableIgnoringObjects(m, GATES.slice(0, i), false);
          const after = reachableIgnoringObjects(m, GATES.slice(0, i), true);
          for (const key of after) if (m[Math.floor(key / m[0].length)][key % m[0].length] !== "H")
            expect(before.has(key), `revealed passage bypassed a gate at seed ${s * 7919 + depth}`).toBe(true);
        }
      }
    }, 30_000);
  }

  it("puts life-force doors on a good share of eligible floors, always cutting off the exit", () => {
    let eligible = 0, doors = 0;
    for (let depth = 3; depth <= 50; depth++) for (let s = 0; s < 6; s++) {
      if (!lifeDoorNeed(depth)) continue;
      eligible++;
      const m = buildFloor(s * 7919 + depth, depth);
      if (!find(m, LIFE_DOOR).length) continue;
      doors++;
      // with every gate, vault and hidden passage open, the exit still sits behind the door
      const [P] = find(m, "P"), [X] = find(m, "X"), seen = new Set([P.join()]), q: Pt[] = [P];
      for (let i = 0; i < q.length; i++) for (const [dx, dy] of N4) {
        const x = q[i][0] + dx, y = q[i][1] + dy, c = m[y]?.[x];
        if (!c || "#tQW".includes(c) || seen.has(`${x},${y}`)) continue;
        seen.add(`${x},${y}`); q.push([x, y]);
      }
      expect(seen.has(X.join()), `seed ${s * 7919 + depth}`).toBe(false);
    }
    expect(doors / eligible).toBeGreaterThan(0.3);
    expect(doors / eligible).toBeLessThan(0.7);
  }, 30_000);

  it("ramps the Generals a life-force door needs with depth", () => {
    expect([1, 2, 3, 5, 11, 12, 20, 24, 25, 26, 49, 50].map(lifeDoorNeed)).toEqual([0, 0, 1, 0, 1, 2, 0, 2, 0, 3, 3, 0]);
  });

  it("gives every reaper a potion it can reach first", () => {
    for (let s = 0; s < 40; s++) {
      const depth = 2 + (s % 49), m = buildFloor(s * 31, depth);
      expect(find(m, "O").length).toBeGreaterThanOrEqual(find(m, "R").length);
    }
  });
});
