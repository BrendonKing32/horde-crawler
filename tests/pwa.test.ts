import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import { buildServiceWorker } from "../build/pwa";
import { pwaNote, type PwaState } from "../src/pwa";

const root = new URL("..", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const template = read("build/sw-template.js").toString();

function fakeBuild(js = "console.log(1)") {
  const dir = mkdtempSync(join(tmpdir(), "hc-build-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html>");
  writeFileSync(join(dir, "assets", "index-abc.js"), js);
  writeFileSync(join(dir, "manifest.webmanifest"), "{}");
  writeFileSync(join(dir, "sw.js"), "old worker");
  writeFileSync(join(dir, "_headers"), "/sw.js\n  Cache-Control: no-cache");
  return dir;
}

describe("service worker build", () => {
  it("precaches every build file except the worker and host config, with index.html as ./", () => {
    const { files, source, version } = buildServiceWorker(fakeBuild(), template);
    expect(files).toEqual(["./assets/index-abc.js", "./", "./manifest.webmanifest"]);
    expect(source).toContain(`const VERSION = "${version}";`);
    expect(source).toContain('"./assets/index-abc.js"');
    expect(source).not.toMatch(/__VERSION__|__PRECACHE__/);
    // the generated worker must still be valid JavaScript
    expect(() => new Function(source)).not.toThrow();
  });

  it("changes version when any build file or the worker template changes, and only then", () => {
    const a = buildServiceWorker(fakeBuild(), template).version;
    expect(buildServiceWorker(fakeBuild(), template).version).toBe(a);
    expect(buildServiceWorker(fakeBuild("console.log(2)"), template).version).not.toBe(a);
    expect(buildServiceWorker(fakeBuild(), `${template}\n// tweak`).version).not.toBe(a);
  });

  it("refuses a template whose placeholders are missing or repeated", () => {
    expect(() => buildServiceWorker(fakeBuild(), template.replace("__PRECACHE__", "[]"))).toThrow(/__PRECACHE__/);
    expect(() => buildServiceWorker(fakeBuild(), `// __VERSION__\n${template}`)).toThrow(/__VERSION__/);
  });

  it("never skips waiting on its own, so updates wait for the player", () => {
    expect(template).toMatch(/event\.data === "skipWaiting"/);
    expect(template.match(/skipWaiting\(\)/g)).toHaveLength(1);
  });
});

describe("install metadata", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest").toString());

  it("is linked from the page with relative URLs", () => {
    expect(html).toContain('<link rel="manifest" href="./manifest.webmanifest">');
    expect(html).toContain('rel="apple-touch-icon" href="./icons/icon-180.png"');
    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.display).toBe("standalone");
  });

  it("lists icons that exist at their declared sizes, including a maskable one", () => {
    const pngSize = (buf: Buffer) => `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
    for (const icon of manifest.icons) {
      const file = read(`public/${icon.src}`);
      if (icon.type === "image/png") expect(pngSize(file), icon.src).toBe(icon.sizes);
    }
    expect(manifest.icons.some((i: { purpose: string; sizes: string }) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
    expect(pngSize(read("public/icons/icon-180.png"))).toBe("180x180");
  });

  it("tells the host to revalidate the page and worker but cache hashed assets", () => {
    const headers = read("public/_headers").toString();
    for (const path of ["/sw.js", "/index.html", "/manifest.webmanifest"])
      expect(headers).toMatch(new RegExp(`^${path.replace(".", "\\.")}\\n\\s+Cache-Control: no-cache`, "m"));
    expect(headers).toMatch(/^\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/m);
  });
});

describe("offline and update messages", () => {
  const base: PwaState = { online: true, controlled: true, updateReady: false, justInstalled: false };
  it("say nothing in the normal online case", () => expect(pwaNote(base)).toBeNull());
  it("confirm the first install", () => expect(pwaNote({ ...base, justInstalled: true })?.text).toMatch(/Saved for offline play/));
  it("explain offline play, and warn when the page isn't saved yet", () => {
    expect(pwaNote({ ...base, online: false })).toEqual({ text: expect.stringMatching(/playing from the copy saved/), reload: false });
    expect(pwaNote({ ...base, online: false, controlled: false })?.text).toMatch(/isn't saved for offline play yet/);
  });
  it("offer a reload, never forced, when an update is waiting", () => {
    expect(pwaNote({ ...base, updateReady: true })).toEqual({ text: "A new version is ready.", reload: true });
    expect(pwaNote({ ...base, updateReady: true, online: false })?.reload).toBe(true);
  });
});
