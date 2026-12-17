import {
  challengeFor, parseSeed, readBoard, readLastSeed, recordEntry, safeStore, seedLink, writeLastSeed,
  type BoardEntry, type ChallengeKind,
} from "./challenge";
import { applyMetaToRun, bindAchievements, recordRunMeta } from "./achievements-ui";
import { BOSS_TIP, type ClassId } from "./constants";
import { $, fmtTime } from "./dom";
import { releaseInput, releaseTouch } from "./input";
import { resetTutorial, say, tutorial } from "./narrator";
import { buildName, upgradeById } from "./progression";
import { MODIFIERS } from "./meta";
import { gameSettings, saveSettings, type GameSettings, type TextScale } from "./settings";
import { S, newFloor, setPaused, settings } from "./state";
import { loadClass, loadRuns, saveClass, saveRun, type RunSummary } from "./storage";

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

/** The run type picked on the start screen; a challenge seed is resolved when the run starts. */
let runKind: ChallengeKind | null = null;

export function startRun() {
  releaseTouch();
  settings.challenge = runKind ? challengeFor(runKind) : null;
  settings.seed = parseSeed($<HTMLInputElement>("seedIn").value);
  applyMetaToRun();
  newFloor();
  // challenge seeds stay out of "Replay last": that button is for free runs
  if (!settings.challenge) writeLastSeed(safeStore(), settings.runSeed);
  showSeed();
  resetTutorial();
  S.state = "play";
  $("ovStart").hidden = true;
  $("ovEnd").hidden = true;
  const c = settings.challenge;
  if (c) say(`${c.label} challenge. Everyone gets the same floors.`);
  else if (settings.modifier) say(`${MODIFIERS[settings.modifier].name}: ${MODIFIERS[settings.modifier].desc}`);
  else say(S.depth > 1 ? `Floor ${S.depth}: ${S.area.name}.` : "Health drains every second. Keep moving.");
  tutorial("move", "Move with WASD or arrows, or drag the left side on touch.");
  if (S.bossFloor) tutorial("boss", BOSS_TIP);
}

function showSeed() {
  const seed = String(settings.runSeed);
  $("pSeed").textContent = seed;
  $("eSeed").textContent = seed;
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
  if (S.bossFloor) tutorial("boss", BOSS_TIP);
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
    reason: won ? "victory" : "death", ...(settings.challenge ? { challenge: settings.challenge.label } : {}),
    ...(settings.modifier ? { modifier: settings.modifier } : {}),
  });
  const earned = recordRunMeta({
    depth: S.depth, cls: settings.cls, bosses: S.feedback.bosses, build: buildName(S.p.ups),
    challenge: !!settings.challenge, modifier: settings.modifier,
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
  $("rBuild").textContent = buildName(S.p.ups);
  const c = settings.challenge, line = $("eChallenge");
  line.hidden = !c;
  if (c) {
    const entry: BoardEntry = { score: S.p.score, depth: S.depth, time: Math.round(S.time), cls: settings.cls, build: buildName(S.p.ups), at: Date.now() };
    const { rank, board } = recordEntry(safeStore(), c.key, entry);
    line.textContent = rank ? `${c.label}: rank ${rank} of ${board.length} on this device.` : `${c.label}: outside this device's top ${board.length}.`;
  }
  const f = S.feedback;
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  $("rRecap").textContent = `Opened ${count(f.gates, "gate")} and found ${count(f.keys, "key")}. Ate ${f.food} food${f.foodLost ? ` and shot ${f.foodLost}` : ""}; used ${count(f.potions, "potion")}, stopped ${count(f.reapers, "reaper")}, and defeated ${count(f.bosses, "champion")}.`;
  resetTutorial();
  $("saveNotice").hidden = saved;
  const got = $("eAch");
  got.hidden = !earned.length;
  got.textContent = `Achievement${earned.length === 1 ? "" : "s"} earned: ${earned.join(", ")}.`;
  $("ovEnd").hidden = false;
  $("goAgain").focus();
}

/** Show the local leaderboard for the selected challenge. */
function showBoard() {
  const box = $("board");
  box.hidden = !runKind;
  if (!runKind) return;
  const c = challengeFor(runKind), list = $("boardList");
  $("boardTitle").textContent = `${c.label} · seed ${c.seed} · best on this device`;
  list.innerHTML = "";
  const board = readBoard(safeStore(), c.key);
  if (!board.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No finished runs yet.";
    list.append(li);
  }
  for (const e of board) {
    const li = document.createElement("li");
    li.textContent = `${e.score} · floor ${e.depth} · ${fmtTime(e.time)} · ${e.cls} · ${e.build}`;
    list.append(li);
  }
}

function refreshReplay() {
  const last = readLastSeed(safeStore()), replay = $("lastSeed");
  replay.hidden = last === null;
  replay.textContent = `Replay last (${last})`;
}

function pickRunKind(kind: ChallengeKind | null) {
  runKind = kind;
  document.querySelectorAll<HTMLElement>(".chip[data-challenge]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.challenge || null) === kind)));
  $<HTMLInputElement>("seedIn").disabled = !!kind;
  showBoard();
}

/** Copy a link that replays this seed; fall back to showing the seed if the clipboard is unavailable. */
async function copySeed(button: HTMLElement) {
  const link = seedLink(location.href, settings.runSeed);
  try {
    await navigator.clipboard.writeText(link);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
    button.title = link;
  }
  setTimeout(() => { button.textContent = "Copy link"; }, 1800);
}

export function pickClass(c: ClassId) {
  settings.cls = c;
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cls === c)));
  saveClass(c);
}

function renderRuns(id: string, runs: RunSummary[]) {
  const list = $(id);
  list.replaceChildren();
  for (const run of runs) {
    const item = document.createElement("li"), heading = document.createElement("b");
    const details = document.createElement("span"), build = document.createElement("span");
    const mod = run.modifier ? ` · ${MODIFIERS[run.modifier].name}` : "";
    heading.textContent = `${run.score} points · floor ${run.floor} · ${run.cls[0].toUpperCase()}${run.cls.slice(1)}${run.challenge ? ` · ${run.challenge}` : ""}${mod}`;
    details.textContent = `${run.reason === "victory" ? "Victory" : "Out of health"} · ${fmtTime(run.time)} · ${run.kills} kills · ${run.spawners} spawners · level ${run.level} · ${new Date(run.endedAt).toLocaleDateString()}`;
    const names = Object.entries(run.upgrades).map(([id, rank]) => `${upgradeById(id)?.name ?? id} ×${rank}`);
    build.textContent = `${buildName(run.upgrades)} · upgrades: ${names.length ? names.join(", ") : "none"}`;
    item.append(heading, details, build);
    list.append(item);
  }
}

/** Swap an overlay for the run history and back again. */
function bindHistory() {
  let source = "ovStart";
  const open = (from: string) => {
    source = from;
    const { runs, available } = loadRuns();
    renderRuns("highScores", runs.highScores);
    renderRuns("runHistory", runs.history);
    $("scoresEmpty").hidden = runs.highScores.length > 0;
    $("historyEmpty").hidden = runs.history.length > 0;
    $("historyNotice").hidden = available;
    $(from).hidden = true;
    $("ovHistory").hidden = false;
    $("closeHistory").focus();
  };
  $("startHistory").addEventListener("click", () => open("ovStart"));
  $("endHistory").addEventListener("click", () => open("ovEnd"));
  $("closeHistory").addEventListener("click", () => {
    $("ovHistory").hidden = true;
    $(source).hidden = false;
    $(source === "ovStart" ? "startHistory" : "endHistory").focus();
  });
}

/** Area shortcuts are a development aid: hidden in production builds, so real runs start on floor 1. */
export function bindTestAreas(dev = import.meta.env.DEV) {
  if (!dev) return;
  $("testAreas").hidden = false;
  const chips = [...document.querySelectorAll<HTMLButtonElement>(".chip[data-depth]")];
  for (const b of chips) {
    b.setAttribute("aria-pressed", String(Number(b.dataset.depth) === settings.startDepth));
    b.addEventListener("click", () => {
      settings.startDepth = Number(b.dataset.depth);
      chips.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    });
  }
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
  const flashing = $<HTMLInputElement>("settingFlashing"), contrast = $<HTMLInputElement>("settingContrast");
  const textScale = $<HTMLSelectElement>("settingTextScale");
  flashing.checked = gameSettings.reduceFlashing;
  contrast.checked = gameSettings.highContrast;
  textScale.value = String(gameSettings.textScale);
  const applyDisplay = () => {
    const root = document.documentElement;
    root.classList.toggle("high-contrast", gameSettings.highContrast);
    root.style.setProperty("--ts-user", String(gameSettings.textScale));
  };
  applyDisplay();
  flashing.addEventListener("change", () => { gameSettings.reduceFlashing = flashing.checked; saveSettings(gameSettings); });
  contrast.addEventListener("change", () => { gameSettings.highContrast = contrast.checked; applyDisplay(); saveSettings(gameSettings); });
  textScale.addEventListener("change", () => { gameSettings.textScale = Number(textScale.value) as TextScale; applyDisplay(); saveSettings(gameSettings); });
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
  bindTestAreas();
  bindHistory();
  bindAchievements();
  const storedClass = loadClass();
  if (storedClass) pickClass(storedClass);
  document.querySelectorAll<HTMLElement>(".cls[data-cls]").forEach((b) => b.addEventListener("click", () => pickClass(b.dataset.cls as ClassId)));
  $("goClass").addEventListener("click", () => { $("ovEnd").hidden = true; $("ovStart").hidden = false; showBoard(); refreshReplay(); $("goStart").focus(); });
  const seedIn = $<HTMLInputElement>("seedIn");
  const linked = new URLSearchParams(location.search).get("seed");
  if (parseSeed(linked) !== null) seedIn.value = linked!.trim();
  $("lastSeed").addEventListener("click", () => {
    const last = readLastSeed(safeStore());
    if (last !== null) { pickRunKind(null); seedIn.value = String(last); }
  });
  refreshReplay();
  document.querySelectorAll<HTMLElement>(".chip[data-challenge]").forEach((b) =>
    b.addEventListener("click", () => pickRunKind((b.dataset.challenge || null) as ChallengeKind | null)));
  document.querySelectorAll<HTMLElement>(".copy").forEach((b) => b.addEventListener("click", () => { void copySeed(b); }));
  $("goStart").addEventListener("click", startRun);
  $("goAgain").addEventListener("click", startRun);
  $("bossContinue").addEventListener("click", () => { $("ovBoss").hidden = true; nextFloor(); });
  $("bossEnd").addEventListener("click", () => endRun(true));
}
