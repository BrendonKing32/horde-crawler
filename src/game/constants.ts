import { gameSettings } from "./settings";

/** Tile size in world pixels. */
export const T = 32;

/** Palette. Mirrors the CSS custom properties in styles.css. */
export const C = {
  void: "#0b0d12", stone: "#161a23", stone2: "#1a1f2a", wall: "#363f53", wallHi: "#56617a", edge: "#262c3a",
  torch: "#f2a541", blood: "#d6435b", wisp: "#c9b6ff", rose: "#e58fd0", biter: "#b9d36a", ranger: "#62d2c2",
  mana: "#5aa9ff", life: "#7fd18b", gold: "#e8c45a", ink: "#ece6d8", dim: "#8b90a1",
} as const;
export type ColorName = keyof typeof C;

/** Low / critical health thresholds shared by the HUD and narrator warnings. */
export const HP_LOW = 150, HP_CRIT = 100;

/** Champion guidance: every pattern telegraphs with a ring and a label before it acts. */
export const BOSS_TIP = "Champion ahead: a ring and a warning mean it is winding up an attack. Defeat it to unlock the exit.";

export const DISPLAY_FONT = '"Courier New",monospace';

/** Gate/lever pair colours, indexed by gate number (a/x, b/y, c/z). */
export const PAIR = [C.mana, C.ranger, C.rose];
export const BULBS = [C.blood, C.gold, C.ranger, C.rose];
export const BALLOONS = ["#e0524f", "#f2c14e", "#5fc2d9", "#c98bdb"];

export type WallStyle = "brick" | "rock" | "bone" | "plague" | "carnival" | "archive" | "foundry" | "hollow" | "observatory" | "desert";

export interface AreaTheme {
  name: string;
  style: WallStyle;
  wall: string; hi: string;
  /** Checkerboard floor colours. */
  a: string; b: string;
  fleck: string;
  /** RGB triple for the darkness vignette. */
  shade: string;
  plague?: boolean;
  carnival?: boolean;
}

/** Indexed by AreaId from gen/generator.ts. */
export const AREAS: AreaTheme[] = [
  { name: "The Crypt", style: "brick", wall: C.wall, hi: C.wallHi, a: C.stone, b: C.stone2, fleck: C.dim, shade: "5,6,10" },
  { name: "The Caverns", style: "rock", wall: "#47392b", hi: "#6f5a40", a: "#1b1611", b: "#201a14", fleck: "#8a7a52", shade: "5,6,10" },
  { name: "The Catacombs", style: "bone", wall: "#2c4241", hi: "#4d6c67", a: "#111a19", b: "#152020", fleck: "#cfc6ad", shade: "5,6,10" },
  { name: "The Plague Ward", style: "plague", plague: true, wall: "#313d27", hi: "#566b3a", a: "#131810", b: "#171e12", fleck: "#9bbf4a", shade: "7,12,5" },
  { name: "The Carnival", style: "carnival", carnival: true, wall: "#33243f", hi: "#5a3d6b", a: "#18131d", b: "#1c1622", fleck: "#e8c45a", shade: "8,5,14" },
  { name: "The Sunken Archive", style: "archive", wall: "#23434c", hi: "#56838a", a: "#101e27", b: "#142733", fleck: "#7fb4b9", shade: "3,11,17" },
  { name: "The Clockwork Foundry", style: "foundry", wall: "#514035", hi: "#96765a", a: "#211b19", b: "#29211c", fleck: "#db9950", shade: "15,8,4" },
  { name: "The Fungal Hollow", style: "hollow", wall: "#343e31", hi: "#667956", a: "#151d18", b: "#1b251c", fleck: "#b3ce78", shade: "5,12,8" },
  { name: "The Astral Observatory", style: "observatory", wall: "#313456", hi: "#7778a9", a: "#141729", b: "#1a1d35", fleck: "#c5bcff", shade: "5,5,18" },
  { name: "The Shifting Desert", style: "desert", wall: "#705133", hi: "#c3965e", a: "#654b31", b: "#715537", fleck: "#e5bf7c", shade: "22,13,6" },
];

export type ClassId = "warden" | "ranger" | "arcanist" | "sapper";
export type AbilityId = "bulwark" | "quickstep" | "nova" | "mine";

/** Start-screen order; also the number key that picks each class. */
export const CLASS_ORDER: ClassId[] = ["warden", "ranger", "arcanist", "sapper"];

export interface AbilityInfo {
  name: string;
  /** Short label for the touch button. */
  button: string;
  /** Narrator line when used. */
  line: string;
}

export const ABILITIES: Record<AbilityId, AbilityInfo> = {
  bulwark: { name: "Bulwark", button: "GUARD", line: "Bulwark. Monster hits are halved." },
  quickstep: { name: "Quickstep", button: "DASH", line: "Quickstep. You dodge monster hits briefly." },
  nova: { name: "Nova", button: "NOVA", line: "Nova. Bolts burst out in every direction." },
  mine: { name: "Blast mine", button: "MINE", line: "Mine set. It arms in a moment." },
};

export interface ClassStats {
  hp: number;
  speed: number;
  /** Multiplier on monster damage taken (lower is tougher). */
  armor: number;
  dmg: number;
  /** Seconds between shots. */
  cd: number;
  shotSpeed: number;
  /** Shot lifetime in seconds (range = shotSpeed * life). */
  life: number;
  /** Seconds between class ability uses. */
  abilityTime: number;
  ability: AbilityId;
  color: ColorName;
}

export const CLASSES: Record<ClassId, ClassStats> = {
  warden: { hp: 500, speed: 140, armor: 0.7, dmg: 2, cd: 0.22, shotSpeed: 420, life: 0.7, abilityTime: 7, ability: "bulwark", color: "torch" },
  ranger: { hp: 420, speed: 205, armor: 1.3, dmg: 1, cd: 0.11, shotSpeed: 580, life: 0.85, abilityTime: 5, ability: "quickstep", color: "ranger" },
  /** Steady mid-range caster; Nova rewards standing in the middle of the horde. */
  arcanist: { hp: 450, speed: 165, armor: 1, dmg: 1, cd: 0.15, shotSpeed: 500, life: 0.8, abilityTime: 8, ability: "nova", color: "wisp" },
  /** Weak direct fire; mines reward choosing where the horde will walk. */
  sapper: { hp: 470, speed: 160, armor: 0.9, dmg: 1, cd: 0.17, shotSpeed: 450, life: 0.75, abilityTime: 3.5, ability: "mine", color: "gold" },
};

/** Cheap deterministic per-tile hash for texture variation. */
export const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return h ^ (h >>> 16);
};

let motionQuery: MediaQueryList | null = null, motionSource: typeof matchMedia | null = null;
/** Reuses one MediaQueryList per matchMedia function instead of querying every frame. */
export const reducedMotion = () => {
  if (gameSettings.reducedEffects) return true;
  if (typeof matchMedia !== "function") return false;
  if (motionSource !== matchMedia) { motionSource = matchMedia; motionQuery = matchMedia("(prefers-reduced-motion: reduce)"); }
  return !!motionQuery?.matches;
};
/** Flashes and blinking: off with the flashing setting, and with reduced motion (which implies it). */
export const reducedFlashing = () => gameSettings.reduceFlashing || reducedMotion();
