export interface GameSettings {
  sound: boolean;
  reducedEffects: boolean;
  aimStyle: "pointer" | "movement";
  touchSensitivity: "low" | "normal" | "high";
  /** No full-screen flashes, flicker or blinking warnings (blinks become steady). */
  reduceFlashing: boolean;
  highContrast: boolean;
  /** Interface text scale; 1 is the default size. */
  textScale: TextScale;
}

export const TEXT_SCALES = [1, 1.25, 1.5, 2] as const;
export type TextScale = (typeof TEXT_SCALES)[number];

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  sound: false,
  reducedEffects: false,
  aimStyle: "pointer",
  touchSensitivity: "normal",
  reduceFlashing: false,
  highContrast: false,
  textScale: 1,
};

const STORAGE_KEY = "horde-crawler-settings";
type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

export function loadSettings(storage?: SettingsStorage): GameSettings {
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(STORAGE_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_SETTINGS };
    const data = value as Record<string, unknown>;
    return {
      sound: typeof data.sound === "boolean" ? data.sound : DEFAULT_SETTINGS.sound,
      reducedEffects: typeof data.reducedEffects === "boolean" ? data.reducedEffects : DEFAULT_SETTINGS.reducedEffects,
      aimStyle: data.aimStyle === "pointer" || data.aimStyle === "movement" ? data.aimStyle : DEFAULT_SETTINGS.aimStyle,
      touchSensitivity: data.touchSensitivity === "low" || data.touchSensitivity === "normal" || data.touchSensitivity === "high"
        ? data.touchSensitivity : DEFAULT_SETTINGS.touchSensitivity,
      reduceFlashing: typeof data.reduceFlashing === "boolean" ? data.reduceFlashing : DEFAULT_SETTINGS.reduceFlashing,
      highContrast: typeof data.highContrast === "boolean" ? data.highContrast : DEFAULT_SETTINGS.highContrast,
      textScale: TEXT_SCALES.includes(data.textScale as TextScale) ? data.textScale as TextScale : DEFAULT_SETTINGS.textScale,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(value: GameSettings, storage?: SettingsStorage): void {
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Settings still apply for this session when storage is unavailable.
  }
}

export const gameSettings = loadSettings();
