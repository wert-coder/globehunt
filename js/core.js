/* ==========================================================================
   GlobeHunt — core data, storage, game math and shared utilities
   ========================================================================== */
(function () {
  "use strict";

  const GH = (window.GH = window.GH || {});
  const DATA = window.GH_DATA;

  if (!DATA || !Array.isArray(DATA.countries)) {
    document.documentElement.classList.add("fatal");
    const message = document.createElement("div");
    message.style.cssText =
      "position:fixed;inset:0;z-index:999;display:grid;place-items:center;padding:32px;background:#07111f;color:#eef6ff;font:16px/1.6 system-ui,sans-serif;text-align:center";
    message.innerHTML =
      "<div><h1 style='margin:0 0 8px'>GlobeHunt could not load its map</h1><p style='margin:0;color:#93a7bd'>Make sure the <code>data/globe-data.js</code> file is present next to this page, then reload.</p></div>";
    document.body.appendChild(message);
    throw new Error("GlobeHunt data missing");
  }

  const COUNTRIES = DATA.countries;
  const BY_ID = new Map();
  const INDEX_OF = new Map();

  COUNTRIES.forEach((country, index) => {
    country.index = index;
    BY_ID.set(country.id, country);
    INDEX_OF.set(country.id, index);
  });

  const CONTINENTS = ["Africa", "Asia", "Europe", "North America", "Oceania", "South America"];

  /* ------------------------------------------------------------------------
     Storage
     ------------------------------------------------------------------------ */

  const PREFIX = "globehunt:v1:";
  const memory = new Map();

  function readJSON(key, fallback) {
    if (memory.has(key)) return clone(memory.get(key));
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      if (raw == null) return clone(fallback);
      return JSON.parse(raw);
    } catch (error) {
      return clone(fallback);
    }
  }

  function writeJSON(key, value) {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      memory.delete(key);
      return true;
    } catch (error) {
      memory.set(key, clone(value));
      return false;
    }
  }

  function removeKey(key) {
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch (error) {
      /* ignore */
    }
    memory.delete(key);
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  /* ------------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------------ */

  const DEFAULT_SETTINGS = {
    theme: "light",
    units: "km",
    colorblind: false,
    autofocus: true,
    arcs: true,
    spin: true,
    sound: false,
  };

  const THEME_MIGRATION_KEY = "theme-light-default";

  function loadSettings() {
    const stored = readJSON("settings", {});
    const settings = Object.assign({}, DEFAULT_SETTINGS);
    if (stored && typeof stored === "object") {
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (typeof stored[key] === typeof DEFAULT_SETTINGS[key]) settings[key] = stored[key];
      }
    }
    if (!["auto", "light", "dark"].includes(settings.theme)) settings.theme = "light";
    if (!["km", "mi"].includes(settings.units)) settings.units = "km";

    // One-time migration: the old default was "auto", which made the game
    // dark on dark systems. Move that previous default to the new light
    // default, while preserving anyone who explicitly picked light or dark.
    if (!readJSON(THEME_MIGRATION_KEY, false)) {
      if (!stored || !stored.theme || stored.theme === "auto") settings.theme = "light";
      writeJSON(THEME_MIGRATION_KEY, true);
      saveSettings(settings);
    }
    return settings;
  }

  function saveSettings(settings) {
    writeJSON("settings", settings);
  }

  /* ------------------------------------------------------------------------
     Stats
     ------------------------------------------------------------------------ */

  function emptyDistribution() {
    return new Array(10).fill(0);
  }

  function defaultStats() {
    return {
      daily: {
        played: 0,
        wins: 0,
        streak: 0,
        maxStreak: 0,
        distribution: emptyDistribution(),
        lastDate: null,
        lastWinDate: null,
      },
      practice: {
        played: 0,
        wins: 0,
        best: null,
        totalGuesses: 0,
      },
    };
  }

  function loadStats() {
    const stored = readJSON("stats", null);
    const base = defaultStats();
    if (!stored || typeof stored !== "object") return base;

    const daily = stored.daily && typeof stored.daily === "object" ? stored.daily : {};
    const practice = stored.practice && typeof stored.practice === "object" ? stored.practice : {};

    base.daily.played = toCount(daily.played);
    // Counters can be corrupt, hand-edited or left inconsistent by an older
    // build. Keep the stored history but clamp impossible relationships so the
    // statistics dialog never shows a win rate above 100%.
    base.daily.wins = Math.min(toCount(daily.wins), base.daily.played);
    base.daily.streak = Math.min(toCount(daily.streak), base.daily.wins);
    base.daily.maxStreak = Math.min(
      Math.max(base.daily.streak, toCount(daily.maxStreak)),
      base.daily.wins
    );
    base.daily.lastDate = isDateKey(daily.lastDate) ? daily.lastDate : null;
    base.daily.lastWinDate = isDateKey(daily.lastWinDate) ? daily.lastWinDate : null;
    if (Array.isArray(daily.distribution)) {
      for (let i = 0; i < 10; i += 1) base.daily.distribution[i] = toCount(daily.distribution[i]);
    }
    if (base.daily.distribution.reduce((sum, value) => sum + value, 0) > base.daily.wins) {
      base.daily.distribution = emptyDistribution();
    }

    base.practice.played = toCount(practice.played);
    base.practice.wins = Math.min(toCount(practice.wins), base.practice.played);
    base.practice.best = Number.isFinite(practice.best) && practice.best > 0 ? Math.round(practice.best) : null;
    base.practice.totalGuesses = Math.max(toCount(practice.totalGuesses), base.practice.wins);
    return base;
  }

  function isDateKey(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }

  function toCount(value) {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  function saveStats(stats) {
    writeJSON("stats", stats);
  }

  function recordDailyResult(stats, won, guesses, dateKey) {
    const daily = stats.daily;
    if (!isDateKey(dateKey)) return false;
    // Dates only move forward. Rejecting the current date prevents a double
    // count, and rejecting older dates prevents replay after a clock rollback.
    if (daily.lastDate && dateKey <= daily.lastDate) return false;

    daily.played += 1;
    if (won) {
      daily.wins += 1;
      daily.distribution[Math.min(9, Math.max(0, guesses - 1))] += 1;
      const yesterday = shiftDateKey(dateKey, -1);
      daily.streak = daily.lastWinDate === yesterday ? daily.streak + 1 : 1;
      daily.maxStreak = Math.max(daily.maxStreak, daily.streak);
      daily.lastWinDate = dateKey;
    } else {
      daily.streak = 0;
    }
    daily.lastDate = dateKey;
    saveStats(stats);
    return true;
  }

  function recordPracticeResult(stats, won, guesses) {
    const practice = stats.practice;
    practice.played += 1;
    practice.totalGuesses += guesses;
    if (won) {
      practice.wins += 1;
      if (!practice.best || guesses < practice.best) practice.best = guesses;
    }
    saveStats(stats);
    return true;
  }

  // Two tabs can hold the same day's round. When one saves, keep whichever
  // payload has made more progress instead of letting a stale tab erase a
  // finished round. Equal progress falls back to the newest write.
  function chooseRoundPayload(current, stored) {
    if (!stored || typeof stored !== "object") return current;
    if (!current || typeof current !== "object") return stored;
    if (stored.date !== current.date) {
      // A tab that stayed open across midnight can still hold yesterday's
      // round. Never let that stale payload replace a newer stored day.
      const currentDate = typeof current.date === "string" ? current.date : "";
      const storedDate = typeof stored.date === "string" ? stored.date : "";
      return storedDate > currentDate ? stored : current;
    }

    // Practice rounds increment their number. A stale tab that still holds an
    // older, more advanced round must not resurrect it over a newer one.
    const currentNumber = Number(current.number) || 0;
    const storedNumber = Number(stored.number) || 0;
    if (storedNumber !== currentNumber) {
      return storedNumber > currentNumber ? stored : current;
    }

    const progress = (payload) => {
      const guesses = Array.isArray(payload.guesses) ? payload.guesses.length : 0;
      const hints = Array.isArray(payload.hintsUsed) ? payload.hintsUsed.length : 0;
      return guesses * 10 + hints + (payload.finished ? 10000 : 0) + (payload.solved ? 100 : 0);
    };

    const currentProgress = progress(current);
    const storedProgress = progress(stored);
    if (storedProgress !== currentProgress) {
      return storedProgress > currentProgress ? stored : current;
    }

    const currentUpdated = Number.isFinite(current.updatedAt) ? current.updatedAt : 0;
    const storedUpdated = Number.isFinite(stored.updatedAt) ? stored.updatedAt : 0;
    return storedUpdated > currentUpdated ? stored : current;
  }

  function currentDailyStreak(stats, todayKey = localDateKey()) {
    const daily = stats && stats.daily;
    if (!daily || !daily.streak || !daily.lastWinDate) return 0;
    const yesterday = shiftDateKey(todayKey, -1);
    return daily.lastWinDate === todayKey || daily.lastWinDate === yesterday ? daily.streak : 0;
  }

  /* ------------------------------------------------------------------------
     Dates
     ------------------------------------------------------------------------ */

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function localDateKey(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function dateKeyToUTC(key) {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function shiftDateKey(key, days) {
    const date = new Date(dateKeyToUTC(key) + days * 86400000);
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  }

  function dayNumber(key) {
    return Math.floor(dateKeyToUTC(key) / 86400000);
  }

  function prettyDate(key) {
    const [y, m, d] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${d}, ${y}`;
  }

  function shortDate(key) {
    const [y, m, d] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${d}`;
  }

  function dailyCountry(dateKey = localDateKey()) {
    // A prime stride makes consecutive days land far apart in the list.
    const index = (((dayNumber(dateKey) * 47 + 13) % COUNTRIES.length) + COUNTRIES.length) % COUNTRIES.length;
    return COUNTRIES[index];
  }

  function msUntilTomorrow(now = new Date()) {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    return Math.max(0, next.getTime() - now.getTime());
  }

  function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }

  /* ------------------------------------------------------------------------
     Country data helpers
     ------------------------------------------------------------------------ */

  function countryById(id) {
    return BY_ID.get(id) || null;
  }

  function distanceKm(idA, idB) {
    const a = INDEX_OF.get(idA);
    const b = INDEX_OF.get(idB);
    if (a == null || b == null) return Infinity;
    return DATA.distances[a][b];
  }

  function neighborsOf(id) {
    return COUNTRIES.filter((country) => country.id !== id && distanceKm(id, country.id) === 0).map(
      (country) => country.id
    );
  }

  function bestSearchEntry(predicate) {
    let best = null;
    let ambiguous = false;
    for (const entry of SEARCH_ENTRIES) {
      if (!predicate(entry)) continue;
      if (!best || entry.priority > best.priority) {
        best = entry;
        ambiguous = false;
      } else if (entry.priority === best.priority && entry.country.id !== best.country.id) {
        ambiguous = true;
      }
    }
    return { entry: best, ambiguous };
  }

  function countryByAlias(value) {
    const normalized = normalize(value);
    if (!normalized) return null;
    const compacted = normalized.replace(/\s+/g, "");

    // Prefer an exact alias match over a punctuation-stripped one. This keeps
    // dotted abbreviations such as "B.H." (Bosnia and Herzegovina) from being
    // read as the compact ISO code "BH" (Bahrain). Some abbreviations are
    // genuinely shared (S.L. is both Sierra Leone and Saint Lucia), so an
    // ambiguous exact match resolves to nothing instead of a wrong country.
    const exact = bestSearchEntry((entry) => entry.normalized === normalized);
    if (exact.entry) return exact.ambiguous ? null : exact.entry.country;

    const compactMatch = bestSearchEntry((entry) => entry.normalizedCompact === compacted);
    return compactMatch.entry && !compactMatch.ambiguous ? compactMatch.entry.country : null;
  }

  function filterPool(continents) {
    const set = new Set(continents && continents.length ? continents : CONTINENTS);
    return COUNTRIES.filter((country) => set.has(country.continent));
  }

  /* ------------------------------------------------------------------------
     Search
     ------------------------------------------------------------------------ */

  const EXTRA_ALIASES = {
    USA: ["usa", "us", "united states of america", "the united states", "america"],
    GBR: ["uk", "britain", "great britain", "england", "scotland", "wales", "northern ireland"],
    NLD: ["holland"],
    ARE: ["uae", "emirates"],
    COD: ["drc", "dr congo", "congo kinshasa", "zaire"],
    COG: ["congo brazzaville", "republic of the congo"],
    CIV: ["ivory coast"],
    TUR: ["turkey"],
    MMR: ["burma"],
    SWZ: ["swaziland"],
    MKD: ["macedonia"],
    CPV: ["cape verde"],
    TLS: ["east timor"],
    VAT: ["vatican", "the vatican", "holy see"],
    PSE: ["palestinian territories", "west bank", "gaza"],
    TWN: ["chinese taipei", "republic of china"],
    KOR: ["korea", "south korea", "republic of korea"],
    PRK: ["north korea", "dprk"],
    RUS: ["russian federation"],
    CZE: ["czech republic"],
    STP: ["sao tome", "sao tome and principe"],
    VCT: ["st vincent", "saint vincent"],
    KNA: ["st kitts", "saint kitts"],
    ATG: ["antigua", "barbuda"],
    TTO: ["trinidad", "tobago"],
    BIH: ["bosnia"],
    DOM: ["dominican rep"],
    CAF: ["car"],
    SSD: ["s sudan"],
    LAO: ["lao"],
    BRN: ["brunei darussalam"],
    FSM: ["micronesia federated states"],
    MHL: ["marshall islands"],
    SLB: ["solomon isles"],
    NZL: ["aotearoa"],
    IRN: ["persia"],
    LKA: ["ceylon"],
    ZWE: ["rhodesia"],
    BFA: ["upper volta"],
    BEN: ["dahomey"],
    THA: ["siam"],
    ETH: ["abyssinia"],
    DNK: ["danmark"],
    DEU: ["deutschland"],
    ESP: ["espana"],
    FRA: ["frankrike"],
    ITA: ["italia"],
    JPN: ["nippon"],
    CHN: ["prc", "mainland china"],
    IND: ["bharat"],
    EGY: ["misr"],
    GRC: ["hellas"],
    HUN: ["magyarorszag"],
    POL: ["polska"],
    ROU: ["romania"],
    SWE: ["sverige"],
    NOR: ["norge"],
    FIN: ["suomi"],
    ISL: ["island"],
    PRT: ["portugal"],
    IRL: ["eire"],
    AUS: ["oz"],
  };

  function normalize(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compact(value) {
    return normalize(value).replace(/\s+/g, "");
  }

  const SEARCH_ENTRIES = [];

  function addEntry(term, country, priority) {
    const normalized = normalize(term);
    if (!normalized) return;
    SEARCH_ENTRIES.push({ normalized, normalizedCompact: compact(normalized), country, priority });
  }

  for (const country of COUNTRIES) {
    addEntry(country.name, country, 30);
    addEntry(country.iso2, country, 26);
    addEntry(country.iso3, country, 26);
    const aliases = Array.isArray(country.aliases) ? country.aliases : [];
    for (const alias of aliases) addEntry(alias, country, 20);
    for (const alias of EXTRA_ALIASES[country.id] || []) addEntry(alias, country, 18);
  }

  function territoryByName(value) {
    const normalized = normalize(value);
    if (!normalized) return null;
    const normalizedCompact = normalized.replace(/\s+/g, "");
    return (
      (DATA.territories || []).find((territory) => {
        const name = normalize(territory.name);
        return name === normalized || name.replace(/\s+/g, "") === normalizedCompact;
      }) || null
    );
  }

  // Optimal string alignment distance, capped by `max`. Used only for the
  // "very close spelling" hint, so it must stay strict: one edit for short
  // names, two for long ones.
  function editDistance(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;

    let prevPrev = null;
    let prev = [];
    for (let column = 0; column <= b.length; column += 1) prev[column] = column;

    for (let row = 1; row <= a.length; row += 1) {
      const current = [row];
      for (let column = 1; column <= b.length; column += 1) {
        const cost = a[row - 1] === b[column - 1] ? 0 : 1;
        let value = Math.min(
          prev[column] + 1,
          current[column - 1] + 1,
          prev[column - 1] + cost
        );
        if (
          prevPrev &&
          row > 1 &&
          column > 1 &&
          a[row - 1] === b[column - 2] &&
          a[row - 2] === b[column - 1]
        ) {
          value = Math.min(value, prevPrev[column - 2] + 1);
        }
        current[column] = value;
      }
      prevPrev = prev;
      prev = current;
    }

    return prev[b.length];
  }

  // Return a country only when the typed value is an unmistakably close
  // misspelling of one country. Partial words, broad prefixes and ambiguous
  // spellings return null so the player always has to type the name.
  function suggestCountry(value) {
    const normalized = normalize(value);
    const compactQuery = normalized.replace(/\s+/g, "");
    if (compactQuery.length < 4) return null;
    if (countryByAlias(value)) return null;

    const maxDistance = compactQuery.length >= 8 ? 2 : 1;
    const matches = new Map();
    const prefixes = new Set();

    for (const entry of SEARCH_ENTRIES) {
      const target = entry.normalizedCompact;
      if (!target) continue;
      if (target.startsWith(compactQuery)) prefixes.add(entry.country.id);
      if (Math.abs(target.length - compactQuery.length) > maxDistance) continue;
      const distance = editDistance(compactQuery, target, maxDistance);
      if (distance > maxDistance) continue;
      const current = matches.get(entry.country.id);
      if (!current || distance < current.distance) {
        matches.set(entry.country.id, { country: entry.country, distance });
      }
    }

    if (matches.size !== 1) return null;
    const only = Array.from(matches.values())[0];
    // If the text is also a prefix of a different country (for example
    // "Dominican" for Dominican Republic), do not guess which one is meant.
    if (prefixes.size > 1) return null;
    if (prefixes.size === 1 && !prefixes.has(only.country.id)) return null;
    return only.country;
  }

  /* ------------------------------------------------------------------------
     Heat scale
     ------------------------------------------------------------------------ */

  const HEAT_THRESHOLDS = [0, 250, 750, 1500, 3000, 5000, 8000];
  const PALETTES = {
    standard: ["#9f1239", "#dc2626", "#ea580c", "#f59e0b", "#fbbf24", "#fde68a", "#fefce8"],
    colorblind: ["#1e3a8a", "#1d4ed8", "#0369a1", "#0891b2", "#0d9488", "#a3e635", "#fef9c3"],
  };
  const HEAT_LABELS = ["Border", "Hot", "Warm", "Mild", "Cool", "Cold", "Far"];

  function heatLevel(km) {
    if (!Number.isFinite(km) || km <= 0) return 0;
    if (km <= HEAT_THRESHOLDS[1]) return 1;
    if (km <= HEAT_THRESHOLDS[2]) return 2;
    if (km <= HEAT_THRESHOLDS[3]) return 3;
    if (km <= HEAT_THRESHOLDS[4]) return 4;
    if (km <= HEAT_THRESHOLDS[5]) return 5;
    return 6;
  }

  function palette(colorblind) {
    return colorblind ? PALETTES.colorblind : PALETTES.standard;
  }

  function hexToRgb(hex) {
    const value = hex.replace("#", "");
    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16),
    ];
  }

  function rgbToHex(rgb) {
    return `#${rgb
      .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0"))
      .join("")}`;
  }

  function mixColors(from, to, amount) {
    const a = hexToRgb(from);
    const b = hexToRgb(to);
    return rgbToHex([0, 1, 2].map((index) => a[index] + (b[index] - a[index]) * amount));
  }

  // Continuous heat colour. Each threshold is an anchor on the palette, and
  // distances between anchors blend smoothly, so a country gets warmer in
  // small, gradual steps instead of jumping between seven flat bands.
  function heatColor(km, colorblind) {
    const colors = palette(colorblind);
    const distance = Number.isFinite(km) && km > 0 ? km : 0;

    if (distance <= 0) return colors[0];
    const last = HEAT_THRESHOLDS.length - 1;
    if (distance >= HEAT_THRESHOLDS[last]) return colors[last];

    for (let index = 0; index < last; index += 1) {
      if (distance < HEAT_THRESHOLDS[index + 1]) {
        const start = HEAT_THRESHOLDS[index];
        const end = HEAT_THRESHOLDS[index + 1];
        const amount = (distance - start) / (end - start);
        return mixColors(colors[index], colors[index + 1], amount);
      }
    }
    return colors[last];
  }

  function heatLabel(km) {
    return HEAT_LABELS[heatLevel(km)];
  }

  /* ------------------------------------------------------------------------
     Formatting
     ------------------------------------------------------------------------ */

  const KM_TO_MI = 0.621371;

  function formatDistance(km, units = "km", options = {}) {
    const compactMode = Boolean(options.compact);
    if (!Number.isFinite(km)) return "—";
    if (km <= 0) return units === "mi" ? "0 mi" : "0 km";
    const value = units === "mi" ? km * KM_TO_MI : km;
    const suffix = units === "mi" ? "mi" : "km";
    if (value < 1) return `<1 ${suffix}`;
    if (value < 10) return `${value.toFixed(1)} ${suffix}`;
    return `${Math.round(value).toLocaleString("en-US")}${compactMode ? "" : " " + suffix}`;
  }

  function formatArea(km2) {
    if (!Number.isFinite(km2)) return "—";
    if (km2 >= 1000000) return `${(km2 / 1000000).toFixed(km2 >= 10000000 ? 0 : 1)}M km²`;
    if (km2 >= 1000) return `${Math.round(km2 / 1000).toLocaleString("en-US")}k km²`;
    return `${Math.round(km2).toLocaleString("en-US")} km²`;
  }

  function plural(count, singular, pluralForm) {
    return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm || singular + "s"}`;
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  /* ------------------------------------------------------------------------
     Sound
     ------------------------------------------------------------------------ */

  let audioContext = null;

  function ensureAudio() {
    if (!audioContext) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioContext = new Ctx();
    }
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
    return audioContext;
  }

  function playTone(frequency, start, duration, type, volume) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type || "sine";
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime + start);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    gain.gain.exponentialRampToValueAtTime(volume || 0.05, ctx.currentTime + start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(ctx.currentTime + start);
    oscillator.stop(ctx.currentTime + start + duration + 0.03);
  }

  function playSound(name, enabled) {
    if (!enabled) return;
    try {
      if (name === "guess") {
        playTone(520, 0, 0.12, "sine", 0.035);
      } else if (name === "win") {
        playTone(523.25, 0, 0.16, "sine", 0.05);
        playTone(659.25, 0.11, 0.18, "sine", 0.05);
        playTone(783.99, 0.23, 0.3, "sine", 0.05);
      } else if (name === "lose") {
        playTone(330, 0, 0.18, "triangle", 0.035);
        playTone(246.94, 0.16, 0.28, "triangle", 0.035);
      } else if (name === "error") {
        playTone(180, 0, 0.1, "square", 0.025);
      } else if (name === "hint") {
        playTone(880, 0, 0.08, "sine", 0.03);
        playTone(1174.66, 0.07, 0.12, "sine", 0.03);
      }
    } catch (error) {
      /* audio is optional */
    }
  }

  /* ------------------------------------------------------------------------
     Public API
     ------------------------------------------------------------------------ */

  GH.core = {
    DATA,
    COUNTRIES,
    CONTINENTS,
    BY_ID,
    EXTRA_ALIASES,
    DEFAULT_SETTINGS,
    readJSON,
    writeJSON,
    removeKey,
    STORAGE_PREFIX: PREFIX,
    loadSettings,
    saveSettings,
    defaultStats,
    loadStats,
    saveStats,
    recordDailyResult,
    recordPracticeResult,
    chooseRoundPayload,
    currentDailyStreak,
    localDateKey,
    shiftDateKey,
    dayNumber,
    prettyDate,
    shortDate,
    dailyCountry,
    msUntilTomorrow,
    formatCountdown,
    countryById,
    countryByAlias,
    territoryByName,
    suggestCountry,
    distanceKm,
    neighborsOf,
    filterPool,
    normalize,
    compact,
    heatLevel,
    heatColor,
    heatLabel,
    palette,
    HEAT_THRESHOLDS,
    formatDistance,
    formatArea,
    plural,
    escapeHTML,
    playSound,
  };
})();
