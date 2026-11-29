import { $ } from "./dom";
import { S } from "./state";
import type { Pop } from "./types";

let sayT = 0;

/** Show a narrator line at the top of the stage for a couple of seconds. */
export function say(text: string) {
  const el = $("say");
  el.textContent = text;
  el.classList.add("on");
  sayT = 2.4;
}

/** Say a line only the first time `key` comes up on this floor. */
export function sayOnce(key: string, text: string) {
  if (S.said[key]) return;
  S.said[key] = true;
  say(text);
}

/** Champion guidance: every pattern telegraphs with a ring and a label before it acts. */
export const BOSS_TIP = "Champion ahead: a ring and a warning mean it is winding up an attack. Defeat it to unlock the exit.";

const TIPS_KEY = "horde-crawler:tips";

/** Tips already shown to this player; kept across runs (and reloads, where storage allows) so the tutorial is first-run only. */
let seenTips: Record<string, boolean> = loadTips();

function loadTips(): Record<string, boolean> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(TIPS_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch { return {}; }
}

export const tipSeen = (key: string) => !!seenTips[key];

/** Forget every shown tip so the tutorial plays again. */
export function forgetTips() {
  seenTips = {};
  try { localStorage.removeItem(TIPS_KEY); } catch { /* storage unavailable */ }
}

/** Queue first-encounter guidance separately from short-lived action messages. */
export function tutorial(key: string, text: string) {
  const f = S.feedback;
  if (seenTips[key]) return;
  seenTips[key] = true;
  try { localStorage.setItem(TIPS_KEY, JSON.stringify(seenTips)); } catch { /* storage unavailable */ }
  f.tipQueue.push(text);
  if (f.tipQueue.length === 1) showTutorial();
}

function showTutorial() {
  const el = $("tutorial");
  el.textContent = S.feedback.tipQueue[0] ?? "";
  el.hidden = !S.feedback.tipQueue.length;
  S.feedback.tipTime = S.feedback.tipQueue.length ? 5 : 0;
}

export function resetTutorial() {
  $("tutorial").hidden = true;
  $("tutorial").textContent = "";
}

export function tickNarrator(dt: number) {
  if (sayT > 0) { sayT -= dt; if (sayT <= 0) $("say").classList.remove("on"); }
  const f = S.feedback;
  if (f.tipQueue.length && (f.tipTime -= dt) <= 0) {
    f.tipQueue.shift();
    showTutorial();
  }
}

/** Floating text in world space. */
export function pop(x: number, y: number, text: string, color: string): Pop {
  const q = { x, y, text, color, t: 0.9 };
  S.pops.push(q);
  return q;
}
