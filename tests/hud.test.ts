import { describe, expect, it } from "vitest";
import { T } from "../src/game/constants";
import { objectiveState } from "../src/game/hud";
import { newFloor } from "../src/game/state";

const point = (x: number, y: number) => ({ x: (x + 0.5) * T, y: (y + 0.5) * T });

function floor() {
  const s = newFloor();
  s.grid = [
    "###########",
    "#...a...D.#",
    "###########",
  ].map((row) => row.split(""));
  s.rows = 3; s.cols = 11;
  Object.assign(s.p, point(1, 1), { keys: 0 });
  s.levers = [{ id: 0, ...point(2, 1), on: false }];
  s.pickups = [{ type: "K", ...point(6, 1), alive: true }];
  s.exit = point(9, 1);
  s.bossFloor = false; s.bossDefeated = false;
  return s;
}

describe("objective HUD", () => {
  it("tracks reachable levers, keys, vault doors and the exit", () => {
    const s = floor();
    expect(objectiveState(s)).toEqual({ objective: "Activate lever 1 to open gate 1", gates: "Gate 1: locked", champion: "" });
    s.levers[0].on = true; s.grid[1][4] = ".";
    expect(objectiveState(s)).toMatchObject({ objective: "Find a key", gates: "Gate 1: open" });
    s.pickups[0].alive = false; s.p.keys = 1;
    expect(objectiveState(s).objective).toBe("Unlock a vault door");
    s.grid[1][8] = "."; s.p.keys = 0;
    expect(objectiveState(s).objective).toBe("Reach the exit");
  });

  it("does not suggest a lever or key behind a locked gate", () => {
    const s = floor();
    s.levers[0] = { id: 0, ...point(5, 1), on: false };
    expect(objectiveState(s).objective).toBe("No reachable objective");
    s.p.keys = 1;
    expect(objectiveState(s).objective).toBe("No reachable objective");
  });

  it("lists gates in number order regardless of lever placement", () => {
    const s = floor();
    s.levers.unshift({ id: 1, ...point(7, 1), on: false });
    s.grid[1][7] = "b";
    expect(objectiveState(s).gates).toBe("Gate 1: locked · Gate 2: locked");
  });

  it("reports actual gate state and the champion before and after defeat", () => {
    const s = floor();
    s.bossFloor = true;
    s.levers[0].on = true;
    expect(objectiveState(s)).toMatchObject({ gates: "Gate 1: locked", champion: "Champion: alive" });
    s.grid[1][4] = "."; s.grid[1][8] = ".";
    expect(objectiveState(s)).toMatchObject({ objective: "Defeat the champion", gates: "Gate 1: open" });
    s.bossDefeated = true;
    expect(objectiveState(s)).toMatchObject({ objective: "Reach the exit", champion: "Champion: defeated" });
    s.exit = null;
    expect(objectiveState(s).objective).toBe("No active objective");
  });
});

describe("gridVersion", () => {
  it("changes when a door, gate, hidden passage, key pickup or floor changes the layout", async () => {
    const { gridVersion } = await import("../src/game/world");
    const s = floor();
    const seen = new Set([gridVersion()]);
    const changed = () => { const v = gridVersion(); const fresh = !seen.has(v); seen.add(v); return fresh; };
    expect(changed()).toBe(false);
    s.levers[0].on = true; expect(changed()).toBe(true);
    s.p.keys = 1; expect(changed()).toBe(true);
    s.pickups[0].alive = false; expect(changed()).toBe(true);
    s.hidden.add(5); expect(changed()).toBe(true);
    newFloor(); expect(changed()).toBe(true);
  });
});
