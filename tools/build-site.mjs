#!/usr/bin/env node
/**
 * Build a clean static bundle in dist/.
 *
 * The repository root is already playable, but it also carries the Natural
 * Earth source files and data tooling. This script copies only what a browser
 * needs (plus licence notices) so the deployable folder stays small.
 *
 * Usage: npm run build
 */
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "dist");

const files = [
  "index.html",
  "404.html",
  "styles.css",
  "manifest.webmanifest",
  "sw.js",
  ".nojekyll",
  "LICENSE",
  "NOTICE.md",
];

const directories = [
  ["js", "js"],
  ["vendor", "vendor"],
  ["icons", "icons"],
  ["fonts", "fonts"],
  ["data/globe-data.js", "data/globe-data.js"],
];

function copyFile(source, target = source) {
  const from = join(root, source);
  const to = join(out, target);
  if (!existsSync(from)) throw new Error(`Missing required file: ${source}`);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
  return to;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const file of files) copyFile(file);
for (const [source, target] of directories) {
  const from = join(root, source);
  if (!existsSync(from)) throw new Error(`Missing required path: ${source}`);
  const to = join(out, target);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, {
    recursive: true,
    filter: (path) => statSync(path).isDirectory() || !path.endsWith(".DS_Store"),
  });
}

// Fail loudly if the app shell is incomplete.
const required = [
  "index.html",
  "404.html",
  "styles.css",
  "sw.js",
  "manifest.webmanifest",
  "js/core.js",
  "js/globe.js",
  "js/ui.js",
  "js/game.js",
  "data/globe-data.js",
  "vendor/d3.v7.min.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/favicon.svg",
  "fonts/TwemojiCountryFlags.woff2",
];
for (const file of required) {
  if (!existsSync(join(out, file))) throw new Error(`Build output is missing ${file}`);
}

let bytes = 0;
const { readdirSync } = await import("node:fs");
function walk(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) walk(full);
    else bytes += statSync(full).size;
  }
}
walk(out);

console.log(`Built ${relative(root, out)}/ (${(bytes / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Deploy the ${relative(root, out)} folder, or run: npm run serve:dist`);
