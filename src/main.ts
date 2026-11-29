import "./styles.css";
import { CLASS_ORDER } from "./game/constants";
import { $ } from "./game/dom";
import { bindScreens, pauseRun, pickClass, resumeRun } from "./game/flow";
import { hud } from "./game/hud";
import { bindInput } from "./game/input";
import { chooseUpgrade } from "./game/progression";
import { initCanvas, render } from "./game/render";
import { S, newFloor } from "./game/state";
import { update } from "./game/update";

const stage = $("stage");
initCanvas($<HTMLCanvasElement>("cv"));
bindScreens();
bindInput(stage, {
  isPlaying: () => S.state === "play" && !document.hidden,
  onKey: (k, repeat) => {
    if (document.hidden) return false;
    if (k === "escape" || k === "p") {
      if (!repeat) {
        if (S.state === "play") pauseRun();
        else if (S.state === "paused") resumeRun();
      }
      return true;
    }
    if (S.state === "paused" && k === "tab") { $("goResume").focus(); return true; }
    if (S.state === "levelup" && ["1", "2", "3"].includes(k)) { chooseUpgrade(Number(k) - 1); return true; }
    // typing a seed must not pick a class
    const typing = document.activeElement instanceof HTMLInputElement;
    if (S.state !== "play" && !$("ovStart").hidden && !typing) {
      const cls = CLASS_ORDER[Number(k) - 1];
      if (cls) pickClass(cls);
    }
    return false;
  },
});

// a floor renders behind the start screen
newFloor();

let prev: number | null = null;
document.addEventListener("visibilitychange", () => {
  prev = null;
  if (document.hidden) pauseRun();
  else if (S.state === "paused") $("goResume").focus();
});

addEventListener("blur", pauseRun);

function frame(now: number) {
  if (S.state === "play" && !document.hidden) {
    const dt = prev === null ? 0 : Math.min(0.05, (now - prev) / 1000);
    prev = now;
    update(dt);
  } else prev = null;
  render();
  hud();
  $("bPause").hidden = S.state !== "play";
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
