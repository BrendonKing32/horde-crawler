import { $ } from "./dom";
import { input, releaseTouch } from "./input";
import { say } from "./narrator";
import { S } from "./state";
import type { Player, PlayerStats } from "./types";

/** XP needed to go from level l to l+1. */
export const xpNeed = (l: number) => 30 + l * 25;

export function gainXp(n: number) {
  const p = S.p;
  p.xp += n;
  while (p.xp >= xpNeed(p.level)) { p.xp -= xpNeed(p.level); p.level++; S.pending++; }
}

export type Archetype = "firepower" | "survival" | "mobility" | "utility";
export const ARCHETYPES: Record<Archetype, string> = { firepower: "Firepower", survival: "Survival", mobility: "Mobility", utility: "Utility" };
export type Rarity = "common" | "rare";

/** Default offer weight by rarity; an upgrade's own `weight` overrides it. */
const RARITY_WEIGHT: Record<Rarity, number> = { common: 1, rare: 0.4 };
/** `max` at or above this is repeatable and never counts toward a build. */
export const REPEATABLE = 99;

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  max: number;
  archetype: Archetype;
  rarity?: Rarity;
  apply: (s: PlayerStats, p: Player) => void;
  weight?: number;
  /** Mutually exclusive: never offered together, and taking either rules out the other. */
  excludes?: string[];
  /** One-way: once this is taken, these are no longer offered. */
  disables?: string[];
  /** Synergy prerequisites: upgrade id -> minimum rank. */
  requires?: Record<string, number>;
  /** What it costs you, shown on the card. */
  tradeoff?: string;
}

/** Per-run upgrades offered three at a time on level up. */
export const UPGRADES: Upgrade[] = [
  { id: "rate", name: "Quick hands", archetype: "firepower", desc: "Fire 15% faster.", max: 5, apply: (s) => { s.cd *= 0.85; } },
  { id: "dmg", name: "Heavy shots", archetype: "firepower", desc: "Shots deal 1 more damage.", max: 3, apply: (s) => { s.dmg++; } },
  { id: "split", name: "Split shot", archetype: "firepower", desc: "Fire two extra shots in a spread.", max: 2, apply: (s) => { s.split++; } },
  { id: "pierce", name: "Piercing", archetype: "firepower", desc: "Shots pass through one more enemy.", max: 2, apply: (s) => { s.pierce++; } },
  { id: "range", name: "Long reach", archetype: "firepower", desc: "Shots fly 25% farther.", max: 3, apply: (s) => { s.life *= 1.25; } },
  {
    id: "explosive", name: "Explosive shots", archetype: "firepower", max: 1, excludes: ["ricochet"], disables: ["pierce"],
    desc: "Shots explode on impact, damaging nearby enemies and food.", tradeoff: "Fire 35% slower; shots no longer pierce. Excludes Ricochet.",
    apply: (s) => { s.cd *= 1.35; },
  },
  {
    id: "ricochet", name: "Ricochet", archetype: "firepower", max: 1, excludes: ["explosive"],
    desc: "Shots bounce off walls.", tradeoff: "Ricochet shots deal 25% less damage. Excludes Explosive shots.", apply: () => {},
  },
  { id: "chain", name: "Chain reaction", archetype: "firepower", rarity: "rare", max: 2, requires: { explosive: 1 }, desc: "Explosions reach a third farther.", apply: (s) => { s.blast = Math.round(s.blast * 4 / 3); } },
  { id: "bank", name: "Bank shot", archetype: "firepower", rarity: "rare", max: 2, requires: { ricochet: 1 }, desc: "Ricochets bounce one more time.", apply: (s) => { s.bounces++; } },
  { id: "arm", name: "Thick hide", archetype: "survival", desc: "Take 15% less damage from monsters.", max: 4, apply: (s) => { s.armor *= 0.85; } },
  { id: "food", name: "Hearty eater", archetype: "survival", desc: "Food heals 40 more.", max: 3, apply: (s) => { s.food += 40; } },
  { id: "slow", name: "Slow burn", archetype: "survival", desc: "Health drains 20% slower.", max: 3, apply: (s) => { s.drain *= 0.8; } },
  { id: "ironGut", name: "Iron gut", archetype: "survival", rarity: "rare", max: 1, requires: { food: 1, slow: 1 }, desc: "Food heals half as much again.", apply: (s) => { s.food = Math.round(s.food * 1.5); } },
  { id: "surefooted", name: "Surefooted", archetype: "survival", rarity: "rare", desc: "Immune to spikes and crushing presses.", max: 1, apply: () => {} },
  { id: "antitoxin", name: "Antitoxin", archetype: "survival", rarity: "rare", desc: "Immune to poison clouds and bile pools, including their slowing effects.", max: 1, apply: () => {} },
  { id: "blastShield", name: "Blast shield", archetype: "survival", rarity: "rare", desc: "Immune to lobber bombs and falling rocks.", max: 1, apply: () => {} },
  { id: "spd", name: "Fleet feet", archetype: "mobility", desc: "Move 10% faster.", max: 4, apply: (s) => { s.speed *= 1.1; } },
  { id: "momentum", name: "Momentum", archetype: "mobility", rarity: "rare", max: 2, requires: { spd: 2 }, desc: "Your class ability recharges 25% faster.", apply: (s) => { s.abilityTime *= 0.75; } },
  {
    id: "scavenger", name: "Scavenger", archetype: "utility", max: 1,
    desc: "Destroyed spawners sometimes drop food.", tradeoff: "Spawners no longer grant their 10 XP bonus.", apply: () => {},
  },
  {
    id: "alchemist", name: "Potion alchemist", archetype: "utility", max: 1,
    desc: "Using a potion recharges your ability.", tradeoff: "Potion blast radius is 25% smaller.", apply: () => {},
  },
  { id: "pot", name: "Deep pockets", archetype: "utility", desc: "Gain a potion now.", max: REPEATABLE, apply: (_s, p) => { p.potions = Math.min(9, p.potions + 1); } },
  { id: "heal", name: "Second wind", archetype: "survival", desc: "Restore 150 health now.", max: REPEATABLE, apply: (_s, p) => { p.hp = Math.min(999, p.hp + 150); } },
];

export const upgradeById = (id: string) => UPGRADES.find((u) => u.id === id);
const rank = (p: Player, id: string) => p.ups[id] || 0;

/** True if the two upgrades can't both be held. */
export const conflicts = (a: Upgrade, b: Upgrade) => !!(a.excludes?.includes(b.id) || b.excludes?.includes(a.id));

export function isEligible(p: Player, u: Upgrade): boolean {
  if (rank(p, u.id) >= u.max) return false;
  if (u.id === "pot" && p.potions >= 9) return false;
  if (u.requires && Object.entries(u.requires).some(([id, n]) => rank(p, id) < n)) return false;
  for (const id in p.ups) {
    if (!p.ups[id]) continue;
    const held = upgradeById(id);
    if (!held) continue;
    if (conflicts(held, u) || held.disables?.includes(u.id)) return false;
  }
  return true;
}

export const eligibleUpgrades = (p: Player): Upgrade[] => UPGRADES.filter((u) => isEligible(p, u));

const weightOf = (u: Upgrade) => u.weight ?? RARITY_WEIGHT[u.rarity ?? "common"];

/** Weighted draw of up to `n` distinct eligible upgrades, never two mutually exclusive ones. */
export function rollOffer(p: Player, n = 3, random: () => number = Math.random): Upgrade[] {
  let pool = eligibleUpgrades(p);
  const out: Upgrade[] = [];
  while (pool.length && out.length < n) {
    let roll = random() * pool.reduce((sum, u) => sum + weightOf(u), 0);
    let index = 0;
    while (index < pool.length - 1 && (roll -= weightOf(pool[index])) >= 0) index++;
    const pick = pool.splice(index, 1)[0];
    out.push(pick);
    pool = pool.filter((u) => !conflicts(u, pick));
  }
  return out;
}

/** Take an upgrade if it is still eligible. Returns false (and changes nothing) otherwise. */
export function applyUpgrade(p: Player, u: Upgrade): boolean {
  if (!isEligible(p, u)) return false;
  p.ups[u.id] = rank(p, u.id) + 1;
  u.apply(p.st, p);
  return true;
}

type Line = [label: string, value: (s: PlayerStats, p: Player) => number, fmt: (v: number) => string];
const n0 = (v: number) => String(Math.round(v));
const LINES: Line[] = [
  ["Fire delay", (s) => s.cd, (v) => `${v.toFixed(3)}s`],
  ["Damage", (s) => s.dmg, n0],
  ["Shots per volley", (s) => 1 + s.split * 2, n0],
  ["Pierce", (s) => s.pierce, n0],
  ["Range", (s) => s.shotSpeed * s.life, (v) => `${Math.round(v)}px`],
  ["Blast radius", (s) => s.blast, (v) => `${Math.round(v)}px`],
  ["Wall bounces", (s) => s.bounces, n0],
  ["Monster damage taken", (s) => s.armor, (v) => `${Math.round(v * 100)}%`],
  ["Move speed", (s) => s.speed, n0],
  ["Ability cooldown", (s) => s.abilityTime, (v) => `${v.toFixed(1)}s`],
  ["Food heals", (s) => s.food, n0],
  ["Health drain", (s) => s.drain, (v) => `${v.toFixed(2)}/s`],
  ["Health", (_s, p) => p.hp, n0],
  ["Potions", (_s, p) => p.potions, n0],
];

/** Exact "before -> after" lines for the values this upgrade would change, without changing anything. */
export function upgradeChanges(p: Player, u: Upgrade): string[] {
  const st = { ...p.st }, after: Player = { ...p, st, ups: { ...p.ups } };
  u.apply(st, after);
  const out: string[] = [];
  for (const [label, value, fmt] of LINES) {
    const a = fmt(value(p.st, p)), b = fmt(value(st, after));
    if (a !== b) out.push(`${label} ${a} → ${b}`);
  }
  return out;
}

/** Name the run's build from its upgrades: the archetype with the most ranks, plus any shot style. */
export function buildName(ups: Record<string, number>): string {
  const ranks: Record<Archetype, number> = { firepower: 0, survival: 0, mobility: 0, utility: 0 };
  for (const [id, r] of Object.entries(ups)) {
    const u = upgradeById(id);
    if (u && u.max < REPEATABLE && r > 0) ranks[u.archetype] += r;
  }
  const sorted = (Object.keys(ranks) as Archetype[]).sort((a, b) => ranks[b] - ranks[a]);
  const [top, second] = sorted;
  if (!ranks[top]) return "Unshaped";
  const style = ups.explosive ? " · Explosive" : ups.ricochet ? " · Ricochet" : "";
  const base = ranks[second] === ranks[top] ? `${ARCHETYPES[top]}/${ARCHETYPES[second]} hybrid` : `${ARCHETYPES[top]} build`;
  return base + style;
}

let offer: Upgrade[] = [];

/** Pause and offer three random upgrades that aren't maxed out. */
export function openLevelUp() {
  const p = S.p;
  S.pending--;
  S.state = "levelup";
  input.keys.clear();
  releaseTouch();
  offer = rollOffer(p);
  $("lvTag").textContent = `Level ${p.level - S.pending} · ${buildName(p.ups)}`;
  const box = $("ups");
  box.innerHTML = "";
  offer.forEach((u, i) => {
    const b = document.createElement("button"), r = p.ups[u.id] || 0, rare = u.rarity === "rare";
    b.type = "button";
    b.className = rare ? "cls up rare" : "cls up";
    b.style.setProperty("--c", rare ? "var(--wisp)" : "var(--torch)");
    const name = document.createElement("b"), meta = document.createElement("small"), desc = document.createElement("span");
    name.textContent = u.name;
    const synergy = u.requires ? ` · Synergy: ${Object.keys(u.requires).map((id) => upgradeById(id)?.name ?? id).join(" + ")}` : "";
    meta.textContent = `${ARCHETYPES[u.archetype]}${rare ? " · Rare" : ""} · ${u.max < REPEATABLE ? `Rank ${r} → ${r + 1} of ${u.max}` : "Repeatable"}${synergy}`;
    desc.textContent = `${u.desc}${u.tradeoff ? ` ${u.tradeoff}` : ""} Press ${i + 1}.`;
    b.append(name, meta, desc);
    const changes = upgradeChanges(p, u);
    if (changes.length) {
      const list = document.createElement("span");
      list.className = "delta";
      list.textContent = changes.join(" · ");
      b.append(list);
    }
    b.addEventListener("click", () => chooseUpgrade(i));
    box.appendChild(b);
  });
  $("ovLvl").hidden = false;
  (box.firstChild as HTMLElement | null)?.focus();
}

export function chooseUpgrade(i: number) {
  const u = offer[i];
  if (!u || S.state !== "levelup") return;
  if (!applyUpgrade(S.p, u)) return;
  offer = [];
  $("ovLvl").hidden = true;
  S.state = "play";
  say(`${u.name}.`);
}
