/**
 * Build-time service worker generation (Node side, used by vite.config.ts). After Vite writes the build,
 * this lists every output file, versions the cache by their contents, and writes dist/sw.js from
 * build/sw-template.js. No runtime dependency: the worker is ~40 lines of plain JS.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Plugin } from "vite";

/** Files that are served but must not be precached: the worker itself and Cloudflare's config. */
const SKIP = new Set(["sw.js", "_headers"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** The worker source for a finished build directory: its precache list and a version hash of the contents. */
export function buildServiceWorker(outDir: string, template: string): { source: string; files: string[]; version: string } {
  const paths = walk(outDir).filter((p) => !SKIP.has(relative(outDir, p).split(sep).join("/"))).sort();
  // the template is part of the version too, so a change to the worker's own logic gets a fresh cache
  const hash = createHash("sha256").update(template);
  const files = paths.map((p) => {
    const rel = relative(outDir, p).split(sep).join("/");
    hash.update(rel).update(readFileSync(p));
    return rel === "index.html" ? "./" : `./${rel}`;
  });
  // index.html is cached as "./" only: hosts like Cloudflare redirect /index.html to /, and a redirected
  // response can't answer a navigation. The worker serves "./" for every offline page load.
  const version = hash.digest("hex").slice(0, 12);
  for (const token of ["__VERSION__", "__PRECACHE__"])
    if (template.split(token).length !== 2) throw new Error(`sw-template.js must contain ${token} exactly once`);
  const source = template.replace("__VERSION__", version).replace("__PRECACHE__", JSON.stringify(files, null, 2));
  return { source, files, version };
}

export function serviceWorker(): Plugin {
  let outDir = "dist";
  return {
    name: "horde-crawler-sw",
    apply: "build",
    configResolved(config) { outDir = join(config.root, config.build.outDir); },
    closeBundle() {
      const template = readFileSync(new URL("./sw-template.js", import.meta.url), "utf8");
      const { source, files, version } = buildServiceWorker(outDir, template);
      writeFileSync(join(outDir, "sw.js"), source);
      this.info?.(`service worker ${version}: ${files.length} files precached`);
    },
  };
}
