/**
 * Installable, offline play: registers the service worker (production builds only) and shows its state on
 * the start and end screens. Updates are never applied mid-run: a new version waits until the player
 * chooses to reload from a menu.
 */
export interface PwaState {
  online: boolean;
  /** This page is being served through the service worker, so it will load offline. */
  controlled: boolean;
  /** A new version is downloaded and waiting. */
  updateReady: boolean;
  /** The service worker finished its first install during this visit. */
  justInstalled: boolean;
}

/** What the menus say about offline play and updates. Pure so it can be tested without a browser. */
export function pwaNote(s: PwaState): { text: string; reload: boolean } | null {
  if (s.updateReady) return { text: s.online ? "A new version is ready." : "A new version is ready; reload when you're back online or now.", reload: true };
  if (!s.online) return { text: s.controlled ? "Offline: playing from the copy saved on this device." : "Offline. This page isn't saved for offline play yet.", reload: false };
  if (s.justInstalled) return { text: "Saved for offline play on this device.", reload: false };
  return null;
}

const state: PwaState = { online: true, controlled: false, updateReady: false, justInstalled: false };
let waiting: ServiceWorker | null = null;

function show() {
  const note = pwaNote(state);
  for (const id of ["pwaStart", "pwaEnd"]) {
    const box = document.getElementById(id);
    if (!box) continue;
    box.hidden = !note;
    if (!note) continue;
    box.querySelector("span")!.textContent = note.text;
    box.querySelector("button")!.hidden = !note.reload;
  }
}

function watch(worker: ServiceWorker | null) {
  if (!worker) return;
  const check = () => {
    if (worker.state !== "installed") return;
    // with no controller yet this is the first install, not an update
    if (navigator.serviceWorker.controller) { waiting = worker; state.updateReady = true; }
    else state.justInstalled = true;
    show();
  };
  worker.addEventListener("statechange", check);
  check();
}

export function initPwa() {
  state.online = navigator.onLine;
  addEventListener("online", () => { state.online = true; show(); });
  addEventListener("offline", () => { state.online = false; show(); });
  for (const id of ["pwaStart", "pwaEnd"]) document.getElementById(id)?.querySelector("button")?.addEventListener("click", () => {
    if (waiting) waiting.postMessage("skipWaiting");
    else location.reload();
  });
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) { show(); return; }

  state.controlled = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // only reload for an update the player accepted, not when the first install takes control
    if (waiting && !reloading) { reloading = true; location.reload(); }
    state.controlled = true;
  });
  navigator.serviceWorker.register("./sw.js").then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) watch(reg.waiting);
    watch(reg.installing);
    reg.addEventListener("updatefound", () => watch(reg.installing));
    // look for a new version when the player comes back to the tab
    document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
  }).catch(() => { /* unsupported or blocked (e.g. private mode): the game still runs online */ });
  show();
}
