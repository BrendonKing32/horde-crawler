import type { ClassId } from "./constants";
import { $, fmtTime } from "./dom";
import { releaseInput, releaseTouch } from "./input";
import { resetTutorial, say, tutorial } from "./narrator";
import { gameSettings, saveSettings, type GameSettings } from "./settings";
import { S, newFloor, setPaused, settings } from "./state";

export function pauseRun() {
  if (!setPaused(true)) return;
  releaseInput();
  $("ovPause").hidden = false;
  if (!document.hidden) $("goResume").focus();
}

export function resumeRun() {
  if (S.state !== "paused" || document.hidden || !setPaused(false)) return;
  releaseTouch();
  $("ovPause").hidden = true;
  $("stage").focus({ preventScroll: true });
}

export function startRun() {
  releaseTouch();
  newFloor();
  resetTutorial();
  S.state = "play";
  $("ovStart").hidden = true;
  $("ovEnd").hidden = true;
  say(S.depth > 1 ? `Floor ${S.depth}: ${S.area.name}.` : "Health drains every second. Keep moving.");
  tutorial("move", "Move with WASD or arrows, or drag the left side on touch.");
  if (S.bossFloor) tutorial("boss", "Champion ahead: dodge its charge and defeat it to unlock the exit.");
}

/** Carry the run onto the next floor. Clearing a floor is worth 100 x floor number. */
export function nextFloor() {
  const p = S.p;
  p.score += 100 * S.depth;
  newFloor({
    depth: S.depth + 1, hp: p.hp, potions: p.potions, score: p.score, time: S.time,
    kills: S.kills, smashed: S.smashed, st: p.st, level: p.level, xp: p.xp, ups: p.ups, pending: S.pending, feedback: S.feedback,
  });
  S.state = "play";
  releaseTouch();
  say(S.depth % 5 === 1 ? `Floor ${S.depth}: ${S.area.name}.` : `Floor ${S.depth}. Deeper and hungrier.`);
  if (S.bossFloor) tutorial("boss", "Champion ahead: dodge its charge and defeat it to unlock the exit.");
}

export function bossClear() {
  S.state = "bossclear";
  releaseTouch();
  $("ovBoss").hidden = false;
  $("bossContinue").focus();
}

export function endRun(won: boolean) {
  S.state = "over";
  releaseTouch();
  $("ovBoss").hidden = true;
  $("endTag").textContent = won ? "Area conquered" : "Run over";
  $("endTitle").textContent = won ? "You defeated the champion." : "You ran out of health.";
  $("rScore").textContent = String(S.p.score);
  $("rTime").textContent = fmtTime(S.time);
  $("rKills").textContent = String(S.kills);
  $("rGens").textContent = String(S.smashed);
  $("rFloor").textContent = String(S.depth);
  $("rLvl").textContent = String(S.p.level);
  const f = S.feedback;
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  $("rRecap").textContent = `Opened ${count(f.gates, "gate")} and found ${count(f.keys, "key")}. Ate ${f.food} food${f.foodLost ? ` and shot ${f.foodLost}` : ""}; used ${count(f.potions, "potion")}, stopped ${count(f.reapers, "reaper")}, and defeated ${count(f.bosses, "champion")}.`;
  resetTutorial();
  $("ovEnd").hidden = false;
  $("goAgain").focus();
}

export function pickClass(c: ClassId) {
  settings.cls = c;
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cls === c)));
}

/** Wire the start and end screens. */
export function bindScreens() {
  $("bPause").addEventListener("click", pauseRun);
  $("goResume").addEventListener("click", resumeRun);
  const sound = $<HTMLInputElement>("settingSound"), effects = $<HTMLInputElement>("settingEffects");
  const aim = $<HTMLSelectElement>("settingAim"), sensitivity = $<HTMLSelectElement>("settingSensitivity");
  sound.checked = gameSettings.sound;
  effects.checked = gameSettings.reducedEffects;
  aim.value = gameSettings.aimStyle;
  sensitivity.value = gameSettings.touchSensitivity;
  const applyEffects = () => document.documentElement.classList.toggle("reduced-effects", gameSettings.reducedEffects);
  applyEffects();
  sound.addEventListener("change", () => { gameSettings.sound = sound.checked; saveSettings(gameSettings); });
  effects.addEventListener("change", () => { gameSettings.reducedEffects = effects.checked; applyEffects(); saveSettings(gameSettings); });
  const joyHint = document.querySelector<HTMLElement>(".joyhint");
  const applyAim = () => {
    if (joyHint) joyHint.textContent = gameSettings.aimStyle === "pointer" ? "Drag left to move · right to aim" : "Drag left to move";
  };
  applyAim();
  aim.addEventListener("change", () => {
    gameSettings.aimStyle = aim.value as GameSettings["aimStyle"];
    applyAim();
    releaseTouch();
    saveSettings(gameSettings);
  });
  sensitivity.addEventListener("change", () => {
    gameSettings.touchSensitivity = sensitivity.value as GameSettings["touchSensitivity"];
    saveSettings(gameSettings);
  });
  const chips = [...document.querySelectorAll<HTMLButtonElement>(".chip")];
  for (const b of chips) b.addEventListener("click", () => {
    settings.startDepth = Number(b.dataset.depth);
    chips.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  });
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.addEventListener("click", () => pickClass(b.dataset.cls as ClassId)));
  $("goClass").addEventListener("click", () => { $("ovEnd").hidden = true; $("ovStart").hidden = false; $("goStart").focus(); });
  $("goStart").addEventListener("click", startRun);
  $("goAgain").addEventListener("click", startRun);
  $("bossContinue").addEventListener("click", () => { $("ovBoss").hidden = true; nextFloor(); });
  $("bossEnd").addEventListener("click", () => endRun(true));
}
