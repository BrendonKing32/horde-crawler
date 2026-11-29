import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type GameSettings } from "../src/game/settings";

function storage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  };
}

describe("game settings", () => {
  it("uses independent defaults when nothing is stored", () => {
    const result = loadSettings(storage());
    expect(result).toEqual(DEFAULT_SETTINGS);
    expect(result).not.toBe(DEFAULT_SETTINGS);
  });

  it("round trips valid values", () => {
    const store = storage();
    const value: GameSettings = {
      sound: false, reducedEffects: true, aimStyle: "movement", touchSensitivity: "high", reduceFlashing: true, highContrast: true, textScale: 1.5,
    };
    saveSettings(value, store);
    expect(loadSettings(store)).toEqual(value);
  });

  it("defaults invalid fields without discarding valid fields", () => {
    expect(loadSettings(storage(JSON.stringify({
      sound: "false", reducedEffects: true, aimStyle: "invalid", touchSensitivity: 100, reduceFlashing: 1, highContrast: true, textScale: 3,
    })))).toEqual({ ...DEFAULT_SETTINGS, reducedEffects: true, highContrast: true });
    for (const raw of ["{", "null", "[]", "42"]) expect(loadSettings(storage(raw))).toEqual(DEFAULT_SETTINGS);
  });

  it("survives storage access failures", () => {
    const unavailable = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(loadSettings(unavailable)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings({ ...DEFAULT_SETTINGS }, unavailable)).not.toThrow();
  });
});
