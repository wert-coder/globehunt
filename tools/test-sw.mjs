#!/usr/bin/env node
/* Service-worker cache-scope regressions. Run with: node tools/test-sw.mjs */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = readFileSync(resolve(root, "sw.js"), "utf8");

const origin = "https://example.test";
const scope = `${origin}/globehunt/`;
const version = (source.match(/const VERSION = "([^"]+)";/) || [])[1];
if (!version) throw new Error("sw.js does not declare a cache version");

class MockCache {
  constructor() {
    this.entries = new Map();
    this.puts = [];
  }

  addAll(paths) {
    for (const path of paths) {
      this.entries.set(
        path,
        new Response(`cached:${path}`, {
          headers: { "Content-Type": path === "./" ? "text/html" : "text/plain" },
        })
      );
    }
    return Promise.resolve();
  }

  put(key, response) {
    this.puts.push(String(key));
    this.entries.set(String(key), response);
    return Promise.resolve();
  }
}

const cacheMap = new Map();
const caches = {
  open(name) {
    if (!cacheMap.has(name)) cacheMap.set(name, new MockCache());
    return Promise.resolve(cacheMap.get(name));
  },
  keys() {
    return Promise.resolve([...cacheMap.keys()]);
  },
  delete(name) {
    cacheMap.delete(name);
    return Promise.resolve(true);
  },
  match(key) {
    for (const cache of cacheMap.values()) {
      if (cache.entries.has(key)) return Promise.resolve(cache.entries.get(key).clone());
    }
    return Promise.resolve(undefined);
  },
};

const listeners = {};
const self = {
  registration: { scope },
  location: { origin },
  addEventListener(type, listener) {
    (listeners[type] ||= []).push(listener);
  },
  skipWaiting: () => Promise.resolve(),
  clients: { claim: () => Promise.resolve() },
};

let fetchImpl = async () =>
  new Response("<html>network shell</html>", {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

const sandbox = {
  self,
  caches,
  fetch: (...args) => fetchImpl(...args),
  Response,
  URL,
  console,
};
vm.runInNewContext(source, sandbox, { filename: "sw.js" });

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function dispatchLifecycle(type) {
  const waits = [];
  const event = { waitUntil: (promise) => waits.push(promise) };
  for (const listener of listeners[type] || []) listener(event);
  await Promise.all(waits);
}

async function navigate(url) {
  const event = {
    request: { method: "GET", mode: "navigate", url },
    waits: [],
    response: null,
    respondWith(promise) {
      this.response = promise;
    },
    waitUntil(promise) {
      this.waits.push(promise);
    },
  };
  for (const listener of listeners.fetch || []) listener(event);
  const response = event.response ? await event.response : null;
  await Promise.all(event.waits);
  return response;
}

console.log("GlobeHunt service-worker scope checks\n");

await dispatchLifecycle("install");
const cache = cacheMap.get(version);
check("install caches the app shell", Boolean(cache && cache.entries.has("./")), version);

cacheMap.set("globehunt-v0.9.0", new MockCache());
cacheMap.set("other-app-v1", new MockCache());
await dispatchLifecycle("activate");
check("activation removes only older GlobeHunt caches", !cacheMap.has("globehunt-v0.9.0"));
check("activation preserves unrelated origin caches", cacheMap.has("other-app-v1"));

fetchImpl = async () => {
  throw new Error("offline");
};
const installOffline = await navigate(scope);
check(
  "an offline shell navigation uses the installed app cache",
  (await installOffline.text()).includes("cached:./")
);

fetchImpl = async () =>
  new Response("<html>network shell</html>", {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
const rootResponse = await navigate(scope);
const rootBody = await rootResponse.text();
check("a shell navigation is cached", cache.puts.includes("./"), cache.puts.join(", "));
check("the root request returns the network response", rootBody.includes("network shell"));

cache.puts.length = 0;
const notFoundResponse = await navigate(`${scope}404.html`);
const notFoundBody = await notFoundResponse.text();
check("a 404 navigation does not replace the app shell", !cache.puts.includes("./"), cache.puts.join(", "));
check("the 404 navigation still returns its own document", notFoundBody.includes("network shell"));

cache.puts.length = 0;
fetchImpl = async () => {
  throw new Error("offline");
};
const offlineRoot = await navigate(scope);
check(
  "the latest cached shell still serves offline",
  (await offlineRoot.text()).includes("network shell")
);
const offlineNotFound = await navigate(`${scope}404.html`);
check("an offline non-shell navigation returns 503", offlineNotFound.status === 503, String(offlineNotFound.status));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
