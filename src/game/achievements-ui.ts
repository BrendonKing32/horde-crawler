/** The achievements overlay, trail / modifier pickers, backup controls, and the run-start / run-end hooks. */
import { safeStore } from "./challenge";
import { $ } from "./dom";
import {
  ACHIEVEMENTS, MODIFIERS, TRAILS, activeModifier, exportBackup, importBackup, readMeta, recordOutcome,
  unlockedModifiers, unlockedTrails, writeMeta, type Achievement, type MetaData, type ModifierId, type RunOutcome, type TrailId,
} from "./meta";
import { settings } from "./state";

let meta: MetaData = readMeta(null);

const rewardText = (a: Achievement) =>
  !a.unlocks ? "" : "trail" in a.unlocks ? `Unlocks the ${TRAILS[a.unlocks.trail].name} trail` : `Unlocks the ${MODIFIERS[a.unlocks.modifier].name} modifier`;

/** Settle this run's modifier and trail from saved meta progress. Call before newFloor() for a fresh run. */
export function applyMetaToRun() {
  settings.modifier = activeModifier(meta, !!settings.challenge);
  settings.trail = meta.trail;
}

/** Record a finished run; returns the names of achievements it earned. */
export function recordRunMeta(run: RunOutcome): string[] {
  const store = safeStore();
  // re-read first so another tab's progress isn't overwritten
  const { meta: next, earned } = recordOutcome(readMeta(store), run);
  meta = next;
  writeMeta(store, meta);
  return earned.map((a) => a.name);
}

function option(value: string, label: string, selected: boolean): HTMLOptionElement {
  const o = document.createElement("option");
  o.value = value; o.textContent = label; o.selected = selected;
  return o;
}

function render() {
  const list = $("achList");
  list.replaceChildren();
  let done = 0;
  for (const a of ACHIEVEMENTS) {
    const at = meta.achievements[a.id];
    if (at) done++;
    const li = document.createElement("li"), name = document.createElement("b"), rule = document.createElement("span");
    li.className = at ? "got" : "";
    // state is spelled out, not only shown by colour
    name.textContent = `${at ? "✓ " : "○ "}${a.name}`;
    const reward = rewardText(a);
    rule.textContent = `${a.rule}${reward ? ` ${reward}.` : ""}${at ? ` Earned ${new Date(at).toLocaleDateString()}.` : ""}`;
    li.setAttribute("aria-label", `${a.name}: ${at ? "earned" : "not earned"}. ${rule.textContent}`);
    li.append(name, rule);
    list.append(li);
  }
  $("achCount").textContent = `${done} of ${ACHIEVEMENTS.length} earned · ${meta.stats.runs} run${meta.stats.runs === 1 ? "" : "s"} finished · best floor ${meta.stats.bestDepth}`;

  const trails = unlockedTrails(meta), trail = $<HTMLSelectElement>("achTrail");
  trail.replaceChildren(option("", "None", !meta.trail), ...trails.map((t) => option(t, TRAILS[t].name, meta.trail === t)));
  trail.disabled = !trails.length;
  const mods = unlockedModifiers(meta), mod = $<HTMLSelectElement>("achModifier");
  mod.replaceChildren(option("", "None", !meta.modifier), ...mods.map((m) => option(m, `${MODIFIERS[m].name}: ${MODIFIERS[m].desc}`, meta.modifier === m)));
  mod.disabled = !mods.length;
  showModifier();
}

/** The start screen names an active modifier so a harder run is never a surprise. */
function showModifier() {
  const line = $("modLine"), m = meta.modifier;
  line.hidden = !m;
  if (m) line.textContent = `Modifier on: ${MODIFIERS[m].name}. ${MODIFIERS[m].desc} Not used in challenges.`;
}

function save() {
  writeMeta(safeStore(), meta);
  showModifier();
}

export function bindAchievements() {
  meta = readMeta(safeStore());
  showModifier();
  let source = "ovStart";
  const open = (from: string) => {
    source = from;
    meta = readMeta(safeStore());
    render();
    $("backupStatus").textContent = "";
    $(from).hidden = true;
    $("ovAch").hidden = false;
    $("closeAch").focus();
  };
  $("startAch").addEventListener("click", () => open("ovStart"));
  $("endAch").addEventListener("click", () => open("ovEnd"));
  $("closeAch").addEventListener("click", () => {
    $("ovAch").hidden = true;
    $(source).hidden = false;
    $(source === "ovStart" ? "startAch" : "endAch").focus();
  });
  $<HTMLSelectElement>("achTrail").addEventListener("change", (e) => {
    meta.trail = ((e.target as HTMLSelectElement).value || null) as TrailId | null;
    save();
  });
  $<HTMLSelectElement>("achModifier").addEventListener("change", (e) => {
    meta.modifier = ((e.target as HTMLSelectElement).value || null) as ModifierId | null;
    save();
  });
  const box = $<HTMLTextAreaElement>("backupText"), status = $("backupStatus");
  $("backupExport").addEventListener("click", async () => {
    box.value = exportBackup(safeStore());
    box.select();
    try { await navigator.clipboard.writeText(box.value); status.textContent = "Backup copied. Keep it somewhere safe."; }
    catch { status.textContent = "Backup shown below; copy it somewhere safe."; }
  });
  $("backupImport").addEventListener("click", () => {
    if (!box.value.trim()) { status.textContent = "Paste a backup first."; return; }
    if (!importBackup(safeStore(), box.value)) { status.textContent = "That backup couldn't be read, so nothing was changed."; return; }
    // settings, class pick and history are read at startup, so reload to apply everything at once
    status.textContent = "Backup restored. Reloading…";
    setTimeout(() => location.reload(), 600);
  });
}
