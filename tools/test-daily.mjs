#!/usr/bin/env node
/* Daily-rollover validation for GlobeHunt. Run with: node tools/test-daily.mjs */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = readFileSync(resolve(root, "data/globe-data.js"), "utf8");
const coreSource = readFileSync(resolve(root, "js/core.js"), "utf8");

const store = new Map();
const sandbox = {
  window: {
    localStorage: {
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
  },
};

vm.runInNewContext(source, sandbox, { filename: "globe-data.js" });
vm.runInNewContext(coreSource, sandbox, { filename: "core.js" });
const core = sandbox.window.GH.core;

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

console.log("GlobeHunt daily rollover validation\n");

check(
  "local date keys pad month and day",
  core.localDateKey(new Date(2026, 0, 5, 12, 0, 0)) === "2026-01-05",
  core.localDateKey(new Date(2026, 0, 5, 12, 0, 0))
);
check(
  "date keys shift across month, year and leap boundaries",
  core.shiftDateKey("2026-03-01", -1) === "2026-02-28" &&
    core.shiftDateKey("2027-01-01", -1) === "2026-12-31" &&
    core.shiftDateKey("2028-03-01", -1) === "2028-02-29"
);
check(
  "next-challenge countdown targets local midnight",
  core.msUntilTomorrow(new Date(2026, 5, 15, 23, 59, 50, 500)) === 9500 &&
    core.formatCountdown(9500) === "00:00:09",
  `${core.msUntilTomorrow(new Date(2026, 5, 15, 23, 59, 50, 500))} ms`
);

const stats = core.defaultStats();
check(
  "first daily win records the streak and guess bucket",
  core.recordDailyResult(stats, true, 3, "2026-12-05") === true &&
    stats.daily.played === 1 &&
    stats.daily.wins === 1 &&
    stats.daily.streak === 1 &&
    stats.daily.maxStreak === 1 &&
    stats.daily.distribution[2] === 1 &&
    stats.daily.lastDate === "2026-12-05" &&
    stats.daily.lastWinDate === "2026-12-05",
  JSON.stringify(stats.daily)
);
const afterFirst = JSON.stringify(stats.daily);
check(
  "a second result on the same date is ignored",
  core.recordDailyResult(stats, true, 1, "2026-12-05") === false &&
    JSON.stringify(stats.daily) === afterFirst
);
check(
  "consecutive daily wins extend the streak",
  core.recordDailyResult(stats, true, 2, "2026-12-06") === true &&
    stats.daily.played === 2 &&
    stats.daily.wins === 2 &&
    stats.daily.streak === 2 &&
    stats.daily.maxStreak === 2 &&
    stats.daily.distribution[1] === 1,
  JSON.stringify(stats.daily)
);
check(
  "a missed day restarts the streak without lowering the best",
  core.recordDailyResult(stats, true, 1, "2026-12-08") === true &&
    stats.daily.streak === 1 &&
    stats.daily.maxStreak === 2 &&
    stats.daily.played === 3,
  JSON.stringify(stats.daily)
);
check(
  "a daily loss resets the streak and still counts as played",
  core.recordDailyResult(stats, false, 0, "2026-12-09") === true &&
    stats.daily.played === 4 &&
    stats.daily.wins === 3 &&
    stats.daily.streak === 0 &&
    stats.daily.lastDate === "2026-12-09" &&
    stats.daily.lastWinDate === "2026-12-08",
  JSON.stringify(stats.daily)
);

const monotonic = core.defaultStats();
core.recordDailyResult(monotonic, true, 2, "2026-12-10");
const afterToday = JSON.stringify(monotonic.daily);
check(
  "an older daily date cannot be replayed",
  core.recordDailyResult(monotonic, true, 1, "2026-12-09") === false &&
    JSON.stringify(monotonic.daily) === afterToday,
  JSON.stringify(monotonic.daily)
);
check(
  "the latest daily date cannot be recorded twice",
  core.recordDailyResult(monotonic, true, 1, "2026-12-10") === false &&
    JSON.stringify(monotonic.daily) === afterToday
);

const stale = {
  date: "2026-12-10",
  guesses: [],
  hintsUsed: [],
  finished: false,
  solved: false,
  updatedAt: 1,
};
const complete = {
  date: "2026-12-10",
  guesses: ["CAN"],
  hintsUsed: [],
  finished: true,
  solved: true,
  updatedAt: 2,
};
check(
  "a finished daily beats a stale empty payload",
  core.chooseRoundPayload(stale, complete) === complete &&
    core.chooseRoundPayload(complete, stale) === complete
);
check(
  "more guesses win when neither payload is finished",
  core.chooseRoundPayload(
    { ...stale, updatedAt: 5 },
    { ...stale, guesses: ["CAN"], updatedAt: 2 }
  ).guesses.length === 1
);
check(
  "the newest write wins when progress is equal",
  core.chooseRoundPayload({ ...stale, updatedAt: 5 }, { ...stale, updatedAt: 4 }).updatedAt === 5
);
check(
  "different dates are never merged",
  core.chooseRoundPayload({ ...stale, date: "2026-12-11" }, complete).date === "2026-12-11"
);
check(
  "a stale tab cannot overwrite a newer stored day",
  core.chooseRoundPayload({ ...stale, date: "2026-12-09", updatedAt: 9 }, complete) === complete
);
const stalePractice = { ...complete, date: "2026-12-10", number: 5, finished: true };
const freshPractice = { ...stale, date: "2026-12-10", number: 6, finished: false };
check(
  "a finished older practice round cannot replace a newer round",
  core.chooseRoundPayload(stalePractice, freshPractice) === freshPractice
);
check(
  "a newer practice round still replaces an older stored one",
  core.chooseRoundPayload(freshPractice, stalePractice) === freshPractice
);

const newYear = core.defaultStats();
core.recordDailyResult(newYear, true, 1, "2026-12-31");
check(
  "a daily streak crosses the year boundary",
  core.recordDailyResult(newYear, true, 1, "2027-01-01") === true &&
    newYear.daily.streak === 2 &&
    newYear.daily.maxStreak === 2 &&
    newYear.daily.lastWinDate === "2027-01-01",
  JSON.stringify(newYear.daily)
);

const currentStreak = core.defaultStats();
currentStreak.daily.streak = 4;
currentStreak.daily.lastWinDate = "2026-12-06";
check("current streak counts a win from today", core.currentDailyStreak(currentStreak, "2026-12-06") === 4);
check("current streak survives the next day until it is missed", core.currentDailyStreak(currentStreak, "2026-12-07") === 4);
check("current streak is zero once a day has been missed", core.currentDailyStreak(currentStreak, "2026-12-08") === 0);
const newYearStreak = core.defaultStats();
newYearStreak.daily.streak = 4;
newYearStreak.daily.lastWinDate = "2026-12-31";
check("current streak follows the year boundary", core.currentDailyStreak(newYearStreak, "2027-01-01") === 4);
check("current streak is zero after a loss or with no win", core.currentDailyStreak(core.defaultStats(), "2026-12-07") === 0);

const longRound = core.defaultStats();
core.recordDailyResult(longRound, true, 14, "2026-06-01");
check(
  "wins with 10 or more guesses use the final distribution row",
  longRound.daily.distribution[9] === 1 &&
    longRound.daily.distribution.reduce((sum, value) => sum + value, 0) === 1,
  JSON.stringify(longRound.daily.distribution)
);

const lost = core.defaultStats();
core.recordDailyResult(lost, false, 0, "2026-06-01");
check(
  "giving up before guessing records a loss with no distribution entry",
  lost.daily.played === 1 &&
    lost.daily.wins === 0 &&
    lost.daily.streak === 0 &&
    lost.daily.distribution.every((value) => value === 0),
  JSON.stringify(lost.daily)
);

store.clear();
store.set(
  "globehunt:v1:stats",
  JSON.stringify({
    daily: {
      played: 1,
      wins: 5,
      streak: 9,
      maxStreak: 2,
      distribution: [9, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      lastDate: "not-a-date",
      lastWinDate: "2026-13-99",
    },
    practice: { played: 1, wins: 5, best: 3, totalGuesses: 2 },
  })
);
const normalized = core.loadStats();
check(
  "loadStats clamps impossible daily counters",
  normalized.daily.played === 1 &&
    normalized.daily.wins === 1 &&
    normalized.daily.streak <= normalized.daily.wins &&
    normalized.daily.maxStreak <= normalized.daily.wins &&
    normalized.daily.distribution.every((value) => value === 0) &&
    normalized.daily.lastDate === null &&
    normalized.daily.lastWinDate === null,
  JSON.stringify(normalized.daily)
);
check(
  "loadStats clamps impossible practice counters",
  normalized.practice.played === 1 &&
    normalized.practice.wins === 1 &&
    normalized.practice.totalGuesses >= normalized.practice.wins,
  JSON.stringify(normalized.practice)
);

store.clear();
const persisted = core.defaultStats();
core.recordDailyResult(persisted, true, 4, "2026-12-06");
const reloaded = core.loadStats();
check(
  "daily results persist and reload with the saved date",
  reloaded.daily.played === 1 &&
    reloaded.daily.wins === 1 &&
    reloaded.daily.streak === 1 &&
    reloaded.daily.distribution[3] === 1 &&
    reloaded.daily.lastDate === "2026-12-06",
  JSON.stringify(reloaded.daily)
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
