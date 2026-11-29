import { areaOf } from "../gen/generator";

/** Linear growth from floor-one stats; never resets when the area cycle repeats. */
export const mobHealth = (base: number, depth: number) => base * (1 + (depth - 1) * 0.1);
export const mobDamage = (base: number, depth: number) => base * (1 + (depth - 1) * 0.05);

export type BossPattern = "brute" | "warlock" | "brood";

/**
 * Champion tuning, in one place. Health and contact damage follow the mob curves above;
 * timers are seconds. "Enraged" values apply once health drops to `enrageAt` of max.
 */
export const BOSS = {
  hp: 90,
  contact: 12,
  contactCd: 0.75,
  speed: 58,
  radius: 17,
  enrageAt: 0.5,
  /** Charges in a straight line after a telegraphed wind-up. */
  brute: { firstCharge: 2.2, chargeCd: 3, enragedChargeCd: 1.8, wind: 0.7, dur: 0.55, chargeSpeed: 220, enragedChargeSpeed: 260 },
  /** Keeps its distance and fires rings of bolts that walls block. */
  warlock: { firstCast: 2, castCd: 2.6, enragedCastCd: 1.7, wind: 0.6, bolts: 12, enragedBolts: 16, boltSpeed: 190, boltLife: 2.4 },
  /** Calls in biter broods; their number is capped so the floor never floods. */
  brood: { firstCast: 2.5, castCd: 4, enragedCastCd: 2.8, wind: 0.6, brood: 3, enragedBrood: 4, maxBrood: 8 },
} as const;

export const bossHealth = (depth: number) => mobHealth(BOSS.hp, depth);

/** Each area cycles through the patterns: Crypt brute, Caverns brood, Catacombs warlock, Plague Ward brute, ... */
const PATTERNS: BossPattern[] = ["brute", "brood", "warlock"];
export const bossPattern = (depth: number): BossPattern => PATTERNS[areaOf(depth) % PATTERNS.length];
