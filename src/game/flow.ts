import type { ClassId } from "./constants";
import { $, fmtTime } from "./dom";
import { releaseTouch } from "./input";
import { say } from "./narrator";
import { UPGRADES } from "./progression";
import { S, newFloor, settings } from "./state";
import { loadRuns, loadSettings, saveRun, saveSettings, type RunSummary } from "./storage";

export function startRun() {
  releaseTouch();
  newFloor();
  S.state = "play";
  $("ovStart").hidden = true;
  $("ovEnd").hidden = true;
  say(S.depth > 1 ? `Floor ${S.depth}: ${S.area.name}.` : "Health drains every second. Keep moving.");
}

/** Carry the run onto the next floor. Clearing a floor is worth 100 x floor number. */
export function nextFloor() {
  const p = S.p;
  p.score += 100 * S.depth;
  newFloor({
    depth: S.depth + 1, hp: p.hp, potions: p.potions, score: p.score, time: S.time,
    kills: S.kills, smashed: S.smashed, st: p.st, level: p.level, xp: p.xp, ups: p.ups, pending: S.pending,
  });
  S.state = "play";
  releaseTouch();
  say(S.depth % 5 === 1 ? `Floor ${S.depth}: ${S.area.name}.` : `Floor ${S.depth}. Deeper and hungrier.`);
}

export function bossClear() {
  S.state = "bossclear";
  releaseTouch();
  $("ovBoss").hidden = false;
  $("bossContinue").focus();
}

export function endRun(won: boolean) {
  if (S.state === "over") return;
  const saved = saveRun({
    endedAt: Date.now(), score: S.p.score, floor: S.depth, time: S.time, kills: S.kills,
    spawners: S.smashed, level: S.p.level, cls: settings.cls, upgrades: { ...S.p.ups },
    reason: won ? "victory" : "death",
  });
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
  $("saveNotice").hidden = saved;
  $("ovEnd").hidden = false;
  $("goAgain").focus();
}

export function pickClass(c: ClassId) {
  settings.cls = c;
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cls === c)));
  saveSettings(settings.cls, settings.startDepth);
}

function renderRuns(id: string, runs: RunSummary[]) {
  const list = $(id);
  list.replaceChildren();
  for (const run of runs) {
    const item = document.createElement("li"), heading = document.createElement("b");
    const details = document.createElement("span"), upgrades = document.createElement("span");
    heading.textContent = `${run.score} points · floor ${run.floor} · ${run.cls === "warden" ? "Warden" : "Ranger"}`;
    details.textContent = `${run.reason === "victory" ? "Victory" : "Out of health"} · ${fmtTime(run.time)} · ${run.kills} kills · ${run.spawners} spawners · level ${run.level} · ${new Date(run.endedAt).toLocaleDateString()}`;
    const names = Object.entries(run.upgrades).map(([id, rank]) => `${UPGRADES.find((u) => u.id === id)?.name ?? id} ×${rank}`);
    upgrades.textContent = `Upgrades: ${names.length ? names.join(", ") : "none"}`;
    item.append(heading, details, upgrades);
    list.append(item);
  }
}

/** Wire the start and end screens. */
export function bindScreens() {
  const chips = [...document.querySelectorAll<HTMLButtonElement>(".chip")];
  const stored = loadSettings();
  if (stored) {
    settings.cls = stored.cls;
    settings.startDepth = stored.startDepth;
  }
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cls === settings.cls)));
  chips.forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.depth) === settings.startDepth)));
  for (const b of chips) b.addEventListener("click", () => {
    settings.startDepth = Number(b.dataset.depth);
    chips.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    saveSettings(settings.cls, settings.startDepth);
  });
  let historySource = "ovStart";
  const openHistory = (source: string) => {
    historySource = source;
    const { runs, available } = loadRuns();
    renderRuns("highScores", runs.highScores);
    renderRuns("runHistory", runs.history);
    $("scoresEmpty").hidden = runs.highScores.length > 0;
    $("historyEmpty").hidden = runs.history.length > 0;
    $("historyNotice").hidden = available;
    $(source).hidden = true;
    $("ovHistory").hidden = false;
    $("closeHistory").focus();
  };
  $("startHistory").addEventListener("click", () => openHistory("ovStart"));
  $("endHistory").addEventListener("click", () => openHistory("ovEnd"));
  $("closeHistory").addEventListener("click", () => {
    $("ovHistory").hidden = true;
    $(historySource).hidden = false;
    $(historySource === "ovStart" ? "startHistory" : "endHistory").focus();
  });
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.addEventListener("click", () => pickClass(b.dataset.cls as ClassId)));
  $("goClass").addEventListener("click", () => { $("ovEnd").hidden = true; $("ovStart").hidden = false; $("goStart").focus(); });
  $("goStart").addEventListener("click", startRun);
  $("goAgain").addEventListener("click", startRun);
  $("bossContinue").addEventListener("click", () => { $("ovBoss").hidden = true; nextFloor(); });
  $("bossEnd").addEventListener("click", () => endRun(true));
}
