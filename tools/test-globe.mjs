#!/usr/bin/env node
/* Globe motion regressions. Run with: node tools/test-globe.mjs */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = readFileSync(resolve(root, "js/globe.js"), "utf8");
const motion = { reduced: false };
const noop = () => {};

const sandbox = {
  window: {
    GH: { core: {} },
    d3: {},
    matchMedia(query) {
      return {
        matches: motion.reduced && query === "(prefers-reduced-motion: reduce)",
        addEventListener: noop,
        addListener: noop,
      };
    },
    clearTimeout,
    setTimeout,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: noop,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: noop,
    removeEventListener: noop,
  },
  document: {
    documentElement: { dataset: { theme: "light" } },
    addEventListener: noop,
    removeEventListener: noop,
    getElementById: () => null,
  },
  performance,
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: noop,
  console,
};

vm.runInNewContext(source, sandbox, { filename: "globe.js" });
const Globe = sandbox.window.GH.Globe;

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

function makeGlobe() {
  const globe = Object.create(Globe.prototype);
  globe.rotation = [40, 20];
  globe.zoom = 1;
  globe.zoomTarget = 1;
  globe.quality = "full";
  globe.needsRender = false;
  globe.lastInteraction = 0;
  globe.idleTimer = null;
  globe.settleTimer = null;
  globe.anim = null;
  globe.inertia = null;
  globe.notifyViewChange = noop;
  globe.requestFrame = noop;
  globe.scheduleIdle = noop;
  globe.scheduleSettle = noop;
  globe.setHovered = noop;
  globe.updateProjection = noop;
  globe.touchInteraction = noop;
  return globe;
}

console.log("GlobeHunt globe-motion regression checks\n");

{
  const globe = makeGlobe();
  globe.anim = { onArrive: noop };
  globe.inertia = { vx: 3, vy: 1 };
  globe.resetView(false);
  check("resetView(false) cancels an in-flight fly-to", globe.anim === null);
  check("resetView(false) cancels flick inertia", globe.inertia === null);
  check(
    "resetView(false) restores the initial camera",
    globe.rotation[0] === -12 && globe.rotation[1] === -18 && globe.zoom === 1 && globe.zoomTarget === 1,
    `rotation ${globe.rotation.join(",")} zoom ${globe.zoom}`
  );
}

{
  motion.reduced = true;
  const globe = makeGlobe();
  globe.anim = { onArrive: noop };
  globe.inertia = { vx: 30, vy: 2.5 };
  let arrived = 0;
  globe.flyTo([10, 20], { zoom: 2, onArrive: () => (arrived += 1) });
  check("reduced-motion fly-to clears an older fly-to", globe.anim === null);
  check("reduced-motion fly-to clears flick inertia", globe.inertia === null);
  check(
    "reduced-motion fly-to jumps to the target",
    globe.rotation[0] === -10 && globe.rotation[1] === -20 && globe.zoom === 2
  );
  check("reduced-motion fly-to still calls onArrive once", arrived === 1);
  motion.reduced = false;
}

{
  motion.reduced = false;
  const globe = makeGlobe();
  globe.anim = { onArrive: noop };
  globe.inertia = { vx: 3, vy: 1 };
  globe.flyTo([30, 10], { duration: 500, zoom: 1.8 });
  check("animated fly-to replaces the previous flight", Boolean(globe.anim) && globe.anim.toZoom === 1.8);
  check("animated fly-to clears flick inertia", globe.inertia === null);
}

{
  const globe = makeGlobe();
  globe.zoomTarget = 2.5;
  let prevented = false;
  let touched = 0;
  let notified = 0;
  let hovered = 0;
  globe.touchInteraction = () => (touched += 1);
  globe.notifyViewChange = () => (notified += 1);
  globe.setHovered = () => (hovered += 1);
  globe.onWheel({
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    preventDefault: () => (prevented = true),
  });
  check(
    "a horizontal-only wheel gesture is ignored",
    !prevented && touched === 0 && notified === 0 && hovered === 0 && globe.zoomTarget === 2.5
  );
}

{
  const globe = makeGlobe();
  globe.zoomTarget = 1;
  let prevented = false;
  let touched = 0;
  globe.touchInteraction = () => (touched += 1);
  globe.onWheel({
    deltaY: -100,
    deltaMode: 0,
    ctrlKey: false,
    preventDefault: () => (prevented = true),
  });
  check(
    "a vertical wheel gesture still zooms",
    prevented && touched === 1 && globe.zoomTarget > 1 && globe.needsRender === true
  );
}

{
  motion.reduced = false;
  let pending = null;
  sandbox.requestAnimationFrame = (callback) => {
    pending = callback;
    return 1;
  };
  sandbox.cancelAnimationFrame = () => {
    pending = null;
  };
  const context = {
    setTransform: noop,
    clearRect: noop,
    save: noop,
    translate: noop,
    rotate: noop,
    beginPath: noop,
    arc: noop,
    fill: noop,
    fillRect: noop,
    restore: noop,
  };
  const canvas = { dataset: {}, width: 0, height: 0, getContext: () => context };
  const originalGetElement = sandbox.document.getElementById;
  sandbox.document.getElementById = (id) => (id === "confetti-canvas" ? canvas : null);

  const confetti = sandbox.window.GH.confetti;
  confetti.burst();
  check("a confetti burst starts with one screen of particles", confetti.particleCount === 160, `${confetti.particleCount}`);
  let now = performance.now();
  for (let i = 0; i < 250 && pending; i += 1) {
    const tick = pending;
    pending = null;
    now += 34;
    tick(now);
  }
  check("finished confetti particles are released", confetti.particleCount === 0, `${confetti.particleCount}`);
  confetti.burst();
  check("a later burst does not accumulate dead particles", confetti.particleCount === 160, `${confetti.particleCount}`);

  sandbox.document.getElementById = originalGetElement;
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
