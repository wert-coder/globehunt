#!/usr/bin/env node
/* Daily round-recovery regressions. Run with: node tools/test-game.mjs */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const dataSource = readFileSync(resolve(root, "data/globe-data.js"), "utf8");
const coreSource = readFileSync(resolve(root, "js/core.js"), "utf8");
const gameSource = readFileSync(resolve(root, "js/game.js"), "utf8");

const noop = () => {};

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

function makeStore(entries = {}) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    api: {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem(key, value) {
        store.set(key, String(value));
      },
      removeItem(key) {
        store.delete(key);
      },
    },
  };
}

function boot(storeApi) {
  const sandbox = {
    console,
    performance,
    setTimeout: () => 1,
    clearTimeout: noop,
    setInterval: () => 1,
    clearInterval: noop,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: noop,
    localStorage: storeApi,
    navigator: { onLine: true, standalone: false },
    document: {
      readyState: "complete",
      visibilityState: "visible",
      documentElement: { dataset: {} },
      addEventListener: noop,
      removeEventListener: noop,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
    },
  };
  sandbox.window = sandbox;
  sandbox.window.location = { protocol: "http:", reload: noop };
  sandbox.window.matchMedia = () => ({
    matches: false,
    addEventListener: noop,
    removeEventListener: noop,
    addListener: noop,
    removeListener: noop,
  });
  sandbox.window.addEventListener = noop;
  sandbox.window.removeEventListener = noop;
  sandbox.window.scrollTo = noop;
  sandbox.window.scrollY = 0;
  sandbox.window.innerWidth = 1280;
  sandbox.window.innerHeight = 800;
  sandbox.window.devicePixelRatio = 1;

  vm.createContext(sandbox);
  vm.runInContext(dataSource, sandbox, { filename: "data/globe-data.js" });
  vm.runInContext(coreSource, sandbox, { filename: "js/core.js" });
  const core = sandbox.window.GH.core;

  const ui = {
    els: new Proxy({}, { get: () => null }),
    HINTS: [],
    init: noop,
    setMode: noop,
    renderRound: noop,
    renderGlobeInspect: noop,
    hideGlobeInspect: noop,
    repositionGlobeInspect: noop,
    renderResult: noop,
    renderStats: noop,
    renderFilters: noop,
    setStageState: noop,
    setDailyTimer: noop,
    setResultCountdown: noop,
    setOfflineStatus: noop,
    setInstallAvailable: noop,
    setInstalled: noop,
    setSpellingSuggestion: noop,
    showFormError: noop,
    scrollGuessesTop: noop,
    syncSettings: noop,
    toast: noop,
    openDialog: noop,
    closeDialog: noop,
    confirm: async () => false,
    shareRound: async () => {},
    getHint: () => "",
    effectiveTheme: () => "light",
  };
  sandbox.window.GH.ui = ui;
  sandbox.window.GH.Globe = class {
    constructor() {
      this.selectedId = null;
    }
    setSelected() {}
    setHovered() {}
    refresh() {}
    focusCountry() {}
  };

  vm.runInContext(gameSource, sandbox, { filename: "js/game.js" });
  return {
    core,
    stats: core.loadStats(),
    daily: core.readJSON("daily", null),
  };
}

console.log("GlobeHunt daily round-recovery checks\n");

const probeStore = makeStore();
const probe = boot(probeStore.api);
const today = probe.core.localDateKey();
const answer = probe.core.dailyCountry(today);
const baseDaily = {
  countryId: answer.id,
  date: today,
  number: 0,
  guesses: [answer.id],
  hintsUsed: [],
  finished: false,
  solved: false,
  gaveUp: false,
  dataVersion: probe.core.DATA.version,
  updatedAt: Date.now(),
};

{
  const { store, api } = makeStore({
    "globehunt:v1:daily": JSON.stringify(baseDaily),
  });
  const result = boot(api);
  check(
    "a winning guess saved before the result is recovered into the stats",
    result.stats.daily.played === 1 &&
      result.stats.daily.wins === 1 &&
      result.stats.daily.streak === 1 &&
      result.stats.daily.distribution[0] === 1 &&
      result.stats.daily.lastDate === today &&
      result.stats.daily.lastWinDate === today,
    JSON.stringify(result.stats.daily)
  );
  check(
    "the recovered round is persisted as solved",
    result.daily.finished === true && result.daily.solved === true,
    JSON.stringify({ finished: result.daily.finished, solved: result.daily.solved })
  );

  const reloaded = boot(api);
  check(
    "reloading a completed daily does not record it twice",
    reloaded.stats.daily.played === 1 && reloaded.stats.daily.wins === 1,
    JSON.stringify(reloaded.stats.daily)
  );

  const interrupted = makeStore(Object.fromEntries(store));
  interrupted.store.set("globehunt:v1:daily", JSON.stringify(baseDaily));
  const afterInterrupted = boot(interrupted.api);
  check(
    "a result saved before the round payload is not counted twice",
    afterInterrupted.stats.daily.played === 1 &&
      afterInterrupted.stats.daily.wins === 1 &&
      afterInterrupted.daily.finished === true,
    JSON.stringify(afterInterrupted.stats.daily)
  );

  const reset = makeStore(Object.fromEntries(store));
  reset.store.delete("globehunt:v1:stats");
  const afterReset = boot(reset.api);
  check(
    "a deliberate stats reset is not undone by a completed saved round",
    afterReset.stats.daily.played === 0 && afterReset.stats.daily.wins === 0,
    JSON.stringify(afterReset.stats.daily)
  );
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
