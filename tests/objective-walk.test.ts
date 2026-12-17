import { describe, expect, it } from "vitest";
import { GATES } from "../src/gen/generator";
import { T } from "../src/game/constants";
import { objectiveState } from "../src/game/hud";
import { S, newFloor, settings } from "../src/game/state";
import { openDoor, openLifeDoor } from "../src/game/world";

/**
 * Follow the HUD objective on real generated floors, doing exactly what it says each time, and check it
 * always leads to the exit (or the champion) without ever reporting "No reachable objective".
 */
function walk(depth: number, seed: number): string[] {
  settings.seed = seed;
  settings.startDepth = depth;
  newFloor();
  const p = S.p, seen: string[] = [];
  const goTo = (x: number, y: number) => { p.x = x; p.y = y; };
  for (let step = 0; step < 20; step++) {
    const { objective } = objectiveState(S);
    seen.push(objective);
    if (objective === "Reach the exit" || objective === "Defeat the champion") return seen;
    const lever = objective.match(/^Activate lever (\d)/);
    if (lever) {
      const l = S.levers.find((x) => x.id === Number(lever[1]) - 1)!;
      goTo(l.x, l.y); l.on = true;
      for (const row of S.grid) for (let x = 0; x < row.length; x++) if (row[x] === GATES[l.id]) row[x] = ".";
    } else if (/^Slay .* to open the life-force door$/.test(objective)) {
      // stand where the HUD says the door is reachable from, then slay the Generals
      for (const e of S.enemies) if (e.type === "general") e.dead = true;
      S.generalKills = S.lifeNeed;
      expect(openLifeDoor()).toBe(true);
    } else if (objective === "Find a key") {
      // the nearest reachable key: objectiveState picks the first; any reachable one is fine
      const k = S.pickups.find((x) => x.alive && x.type === "K")!;
      goTo(k.x, k.y); k.alive = false; p.keys++;
    } else if (objective === "Unlock a vault door") {
      let done = false;
      for (let y = 0; y < S.rows && !done; y++) for (let x = 0; x < S.cols && !done; x++) {
        if (S.grid[y][x] !== "D") continue;
        // only a door next to a tile the player can stand on counts
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const c = S.grid[y + dy]?.[x + dx];
          if (c && !"#tHQDW".includes(c) && !GATES.includes(c)) {
            const before = { x: p.x, y: p.y };
            goTo((x + dx + 0.5) * T, (y + dy + 0.5) * T);
            if (objectiveState(S).objective === "Unlock a vault door") { p.keys--; openDoor(x, y); done = true; break; }
            goTo(before.x, before.y);
          }
        }
      }
      expect(done).toBe(true);
    } else {
      return seen;
    }
  }
  return seen;
}

describe("objective HUD on generated floors", () => {
  it("leads from the start to the exit or champion on every area and boss floor", () => {
    const depths = [1, 2, 5, 6, 10, 11, 15, 16, 20, 21, 25, 26, 30, 31, 35, 36, 40, 41, 45, 46, 50];
    try {
      for (const depth of depths) for (const seed of [1, 7, 42, 1234, 99991]) {
        const seen = walk(depth, seed);
        const last = seen[seen.length - 1];
        expect(seen, `depth ${depth} seed ${seed}: ${seen.join(" -> ")}`).not.toContain("No reachable objective");
        expect(last, `depth ${depth} seed ${seed}: ${seen.join(" -> ")}`).toBe(depth % 5 === 0 ? "Defeat the champion" : "Reach the exit");
      }
    } finally {
      settings.seed = null;
      settings.startDepth = 1;
    }
  });
});
