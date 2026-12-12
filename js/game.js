/* ==========================================================================
   GlobeHunt — game orchestration and event wiring
   ========================================================================== */
(function () {
  "use strict";

  const GH = window.GH;
  const core = GH.core;
  const UI = GH.ui;
  const els = UI.els;

  let settings = core.loadSettings();
  let stats = core.loadStats();
  let mode = "practice";
  let filters = core.CONTINENTS.slice();
  let practiceRound = null;
  let dailyRound = null;
  let globe = null;
  let pendingSuggestion = null;
  let resultTimer = null;
  let deferredPrompt = null;
  let lastDate = null;
  let inspectTipShown = false;
  let offlineStatus = "preparing";

  /* ------------------------------------------------------------------------
     Round construction and persistence
     ------------------------------------------------------------------------ */

  function currentRound() {
    return mode === "daily" ? dailyRound : practiceRound;
  }

  function compactTouch() {
    return Boolean(
      window.matchMedia &&
        window.matchMedia("(pointer: coarse)").matches &&
        window.innerWidth <= 900
    );
  }

  function scrollToGlobe() {
    if (!compactTouch() || window.scrollY <= 0) return;
    const reduce =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, left: 0, behavior: reduce ? "auto" : "smooth" });
  }

  // On phones the keyboard covers the confirmation chip and most of the globe.
  // Dismiss it after a submitted guess, then return to the globe view once the
  // visual viewport has settled back to its full height.
  function releaseMobileInput() {
    if (!compactTouch()) return;
    if (els["country-input"]) els["country-input"].blur();
    window.setTimeout(scrollToGlobe, 140);
  }

  function hydrateRound(saved, roundMode) {
    if (!saved || typeof saved !== "object") return null;
    const answer = core.countryById(saved.countryId);
    if (!answer) return null;

    const seen = new Set();
    const guesses = [];
    for (const rawId of Array.isArray(saved.guesses) ? saved.guesses : []) {
      const id = typeof rawId === "string" ? rawId : rawId && rawId.id;
      if (!id || seen.has(id)) continue;
      const country = core.countryById(id);
      if (!country) continue;
      seen.add(id);
      guesses.push({
        id: country.id,
        name: country.name,
        flag: country.flag,
        km: core.distanceKm(answer.id, country.id),
      });
    }

    const solved = guesses.some((guess) => guess.id === answer.id);
    const finished = Boolean(saved.finished || solved);
    const hintsUsed = Array.from(
      new Set(
        (Array.isArray(saved.hintsUsed) ? saved.hintsUsed : []).filter((key) =>
          UI.HINTS.some((hint) => hint.key === key)
        )
      )
    );

    return {
      mode: roundMode,
      date: saved.date || core.localDateKey(),
      number: Number.isFinite(saved.number) ? saved.number : 1,
      answer,
      guesses,
      hintsUsed,
      finished,
      solved,
      gaveUp: finished && !solved,
      updatedAt: Number.isFinite(saved.updatedAt) ? saved.updatedAt : 0,
    };
  }

  function recentPracticeIds() {
    const recent = core.readJSON("recent", []);
    return Array.isArray(recent) ? recent.filter((id) => core.countryById(id)) : [];
  }

  function rememberPractice(id) {
    const recent = [id, ...recentPracticeIds().filter((other) => other !== id)].slice(0, 10);
    core.writeJSON("recent", recent);
  }

  function createPracticeRound(previous) {
    let pool = core.filterPool(filters);
    if (pool.length === 0) pool = core.COUNTRIES.slice();
    const currentId = previous ? previous.answer.id : null;

    let candidates = pool.filter((country) => country.id !== currentId);
    if (candidates.length === 0) candidates = pool.slice();
    const recent = new Set(recentPracticeIds());
    const fresh = candidates.filter((country) => !recent.has(country.id));
    if (fresh.length > 0) candidates = fresh;

    const answer = candidates[Math.floor(Math.random() * candidates.length)] || core.COUNTRIES[0];
    rememberPractice(answer.id);

    return {
      mode: "practice",
      date: core.localDateKey(),
      number: (previous && previous.number ? previous.number : 0) + 1,
      answer,
      guesses: [],
      hintsUsed: [],
      finished: false,
      solved: false,
      gaveUp: false,
    };
  }

  function createDailyRound() {
    const date = core.localDateKey();
    return {
      mode: "daily",
      date,
      number: 0,
      answer: core.dailyCountry(date),
      guesses: [],
      hintsUsed: [],
      finished: false,
      solved: false,
      gaveUp: false,
    };
  }

  function saveRound(round, options = {}) {
    if (!round) return false;
    const payload = {
      countryId: round.answer.id,
      date: round.date,
      number: round.number,
      guesses: round.guesses.map((guess) => guess.id),
      hintsUsed: round.hintsUsed.slice(),
      finished: round.finished,
      solved: round.solved,
      gaveUp: round.gaveUp,
      dataVersion: core.DATA.version,
      updatedAt: Math.max(Date.now(), (round.updatedAt || 0) + 1),
    };

    // A tab opened before another tab finished the same daily can still flush
    // its older in-memory round on close or rollover. Keep the more advanced
    // payload unless the caller is intentionally starting a new round.
    if (!options.replace) {
      const stored = core.readJSON(round.mode === "daily" ? "daily" : "practice", null);
      if (core.chooseRoundPayload(payload, stored) === stored) return false;
    }

    round.updatedAt = payload.updatedAt;
    core.writeJSON(round.mode === "daily" ? "daily" : "practice", payload);
    return true;
  }

  function savePractice(options) {
    saveRound(practiceRound, options);
  }

  function saveDaily(options) {
    saveRound(dailyRound, options);
  }

  function loadPracticeRound() {
    const saved = core.readJSON("practice", null);
    return hydrateRound(saved, "practice") || createPracticeRound(null);
  }

  function readStoredDaily(today = core.localDateKey()) {
    const saved = core.readJSON("daily", null);
    if (!saved || saved.date !== today) return null;
    // Preserve a saved round even if a data rebuild changed today's expected
    // country. Discarding it would erase a win or an in-progress attempt.
    const round = hydrateRound(saved, "daily");
    // submitGuess() persists the winning guess before finishRound() records
    // the result. If the tab closes in that gap, hydration marks the round
    // solved but the result was never counted. recordDailyResult() rejects a
    // date that is already in the stats, so a normal reload stays a no-op.
    if (round && round.solved && !saved.finished) {
      stats = core.loadStats();
      core.recordDailyResult(stats, true, round.guesses.length, round.date);
    }
    return round;
  }

  function loadDailyRound() {
    return readStoredDaily() || createDailyRound();
  }

  /* ------------------------------------------------------------------------
     Globe callbacks
     ------------------------------------------------------------------------ */

  function guessMapFor(round) {
    return new Map(round.guesses.map((guess) => [guess.id, guess]));
  }

  function answerIdForGlobe() {
    const round = currentRound();
    return round && round.finished ? round.answer.id : null;
  }

  function isGlobeGuess(id) {
    const round = currentRound();
    return Boolean(round && round.guesses.some((guess) => guess.id === id));
  }

  function dismissGlobeInspect() {
    UI.hideGlobeInspect();
    if (globe) globe.setSelected(null);
  }

  function inspectGlobeCountry(country, point) {
    const round = currentRound();
    if (!round || !country || !round.guesses.some((guess) => guess.id === country.id)) {
      dismissGlobeInspect();
      return;
    }
    globe.setSelected(country.id);
    UI.renderGlobeInspect(country.id, round, settings, point);
  }

  function createGlobe() {
    globe = new GH.Globe(els["globe-canvas"], {
      stage: els["globe-stage"],
      pin: els["answer-pin"],
      pinFlag: els["answer-pin-flag"],
      pinName: els["answer-pin-name"],
      getSettings: () => settings,
      getGuesses: () => guessMapFor(currentRound()),
      getAnswerId: answerIdForGlobe,
      isSelectable: isGlobeGuess,
      onCountryClick: inspectGlobeCountry,
      onViewChange: dismissGlobeInspect,
    });
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */

  function refreshAll() {
    const round = currentRound();
    dismissGlobeInspect();
    UI.setMode(mode, dailyRound);
    UI.renderRound(round, settings, { units: settings.units });
    updateTimer();
    if (globe) globe.refresh();
  }

  function updateStageBadge() {
    const round = currentRound();
    if (!round) return;
    if (els["stage-badge-text"]) {
      els["stage-badge-text"].textContent =
        mode === "daily"
          ? `Daily · ${core.shortDate(round.date)}`
          : `Practice · Round ${round.number || 1}`;
    }
  }

  /* ------------------------------------------------------------------------
     Guessing
     ------------------------------------------------------------------------ */

  function submitGuess(id) {
    const round = currentRound();
    if (!round || round.finished) {
      UI.toast(round && round.mode === "daily" ? "Today's daily is complete." : "This round is complete.", "", 1900);
      return;
    }
    const country = core.countryById(id);
    if (!country) return;

    if (round.guesses.some((guess) => guess.id === id)) {
      UI.toast(`You already guessed ${country.name}.`, "error", 1800);
      UI.showFormError(`${country.name} is already in your list.`);
      if (globe) globe.focusCountry(country.id, { duration: 600 });
      return;
    }

    UI.showFormError("");
    const km = core.distanceKm(round.answer.id, country.id);
    round.guesses.push({ id: country.id, name: country.name, flag: country.flag, km });
    saveRound(round);
    clearSearch();
    UI.renderRound(round, settings, { units: settings.units });
    if (globe && globe.selectedId) {
      if (round.guesses.some((guess) => guess.id === globe.selectedId)) {
        UI.renderGlobeInspect(globe.selectedId, round, settings);
      } else {
        dismissGlobeInspect();
      }
    }
    UI.scrollGuessesTop();
    hideGlobeHint();
    core.playSound("guess", settings.sound);
    releaseMobileInput();

    if (id === round.answer.id) {
      finishRound(true);
      return;
    }

    if (settings.autofocus && globe) {
      globe.focusCountry(id, { zoom: country.tiny ? 2.6 : 1.55, duration: 800 });
    } else if (globe) {
      globe.refresh();
    }

    const unlocked = UI.HINTS.find(
      (hint) => hint.at === round.guesses.length && !round.hintsUsed.includes(hint.key)
    );
    if (!inspectTipShown && round.guesses.length === 1) {
      inspectTipShown = true;
      UI.toast("Tip: click a guess on the globe or in the list for details", "", 2500);
    } else if (unlocked) {
      UI.toast(`Hint unlocked: ${unlocked.label}`, "", 1700);
    }
  }

  function finishRound(won) {
    const round = currentRound();
    if (!round || round.finished) return;
    round.finished = true;
    round.solved = won;
    round.gaveUp = !won;

    // Reload before recording so a result finished in another tab is not lost
    // when this tab writes its older in-memory statistics back to storage.
    stats = core.loadStats();
    if (round.mode === "daily") {
      core.recordDailyResult(stats, won, round.guesses.length, round.date);
      saveDaily();
    } else {
      core.recordPracticeResult(stats, won, round.guesses.length);
      savePractice();
    }

    clearSearch();
    dismissGlobeInspect();
    UI.renderRound(round, settings, { units: settings.units });
    UI.setMode(mode, dailyRound);
    UI.setStageState(won ? "won" : "lost");
    releaseMobileInput();
    updateTimer();
    if (globe) {
      globe.setHovered(null);
      globe.refresh();
    }

    core.playSound(won ? "win" : "lose", settings.sound);
    if (won) GH.confetti.burst();
    UI.toast(
      won ? `You found ${round.answer.name}!` : `The answer was ${round.answer.name}.`,
      won ? "success" : "",
      2400
    );

    // Bring the revealed country into view behind the result dialog.
    window.setTimeout(() => {
      if (currentRound() === round && globe) {
        globe.focusCountry(round.answer.id, {
          zoom: round.answer.tiny ? 2.7 : 1.7,
          duration: 1100,
        });
      }
    }, 220);

    window.clearTimeout(resultTimer);
    resultTimer = window.setTimeout(() => {
      resultTimer = null;
      // Do not replace a dialog the player opened while waiting for the
      // summary. Details remains available from the round card.
      if (document.querySelector("dialog[open]")) return;
      if (currentRound() === round && round.finished) showResultDialog();
    }, won ? 900 : 550);
  }

  async function giveUp() {
    const round = currentRound();
    if (!round || round.finished) return;
    const isDaily = round.mode === "daily";
    const ok = await UI.confirm({
      title: isDaily ? "Give up today's daily?" : "Give up this round?",
      message: isDaily
        ? "This ends today's daily challenge and reveals the answer. It will count as a loss in your streak."
        : "This reveals the answer and ends the round.",
      okLabel: "Reveal answer",
      cancelLabel: "Keep guessing",
    });
    if (!ok || currentRound() !== round || round.finished) return;
    finishRound(false);
  }

  function showResultDialog() {
    window.clearTimeout(resultTimer);
    resultTimer = null;
    const round = currentRound();
    if (!round || !round.finished) return;
    UI.renderResult(round, settings);
    UI.openDialog("result-dialog");
  }

  function startPracticeRound() {
    window.clearTimeout(resultTimer);
    UI.closeDialog("result-dialog");
    clearSearch();
    practiceRound = createPracticeRound(practiceRound);
    savePractice({ replace: true });
    mode = "practice";
    core.writeJSON("mode", mode);
    if (globe) globe.resetView(false);
    refreshAll();
    UI.toast(`Practice round ${practiceRound.number}`, "", 1500);
    if (globe) globe.refresh();
    releaseMobileInput();
  }

  function switchMode(next) {
    if (next !== "daily" && next !== "practice") return;
    if (next === mode) return;
    window.clearTimeout(resultTimer);
    UI.closeDialog("result-dialog");
    clearSearch();
    mode = next;
    core.writeJSON("mode", mode);
    if (globe) globe.resetView(false);
    refreshAll();
    releaseMobileInput();
    if (mode === "daily" && dailyRound.finished) {
      UI.toast(dailyRound.solved ? "Today's daily is solved." : "Today's daily is complete.", "", 1900);
    }
  }

  /* ------------------------------------------------------------------------
     Search
     ------------------------------------------------------------------------ */

  function dismissSpellingSuggestion() {
    pendingSuggestion = null;
    UI.setSpellingSuggestion(null);
  }

  function clearSearch() {
    if (els["country-input"]) els["country-input"].value = "";
    dismissSpellingSuggestion();
    UI.showFormError("");
  }

  function submitFromInput() {
    const value = els["country-input"] ? els["country-input"].value.trim() : "";
    if (!value) {
      dismissSpellingSuggestion();
      UI.showFormError("Type a country name first.");
      return;
    }

    // A suggestion is only ever accepted by a second Enter (or the Guess
    // button), never by clicking the suggestion itself.
    if (pendingSuggestion) {
      const suggestion = pendingSuggestion;
      clearSearch();
      submitGuess(suggestion.id);
      return;
    }

    const country = core.countryByAlias(value);
    if (country) {
      clearSearch();
      submitGuess(country.id);
      return;
    }

    const territory = core.territoryByName(value);
    if (territory) {
      if (globe) globe.flyTo(territory.label, { zoom: 2.4, duration: 900 });
      UI.toast(`${territory.name} is a territory, not a playable country.`, "", 2600);
      clearSearch();
      return;
    }

    // Only a near-exact misspelling gets a confirmation card, and only after
    // the player submits. It never guesses on the first Enter.
    const suggestion = core.suggestCountry(value);
    if (suggestion) {
      pendingSuggestion = suggestion;
      UI.setSpellingSuggestion(suggestion);
      UI.showFormError("");
      return;
    }

    dismissSpellingSuggestion();
    UI.showFormError("Unknown country. Check the spelling and try again.");
    UI.toast("Country not found", "error", 1700);
    core.playSound("error", settings.sound);
  }

  /* ------------------------------------------------------------------------
     Hints
     ------------------------------------------------------------------------ */

  function revealHint(key) {
    const round = currentRound();
    if (!round || round.finished) return;
    const hint = UI.HINTS.find((item) => item.key === key);
    if (!hint) return;
    if (round.guesses.length < hint.at) {
      UI.toast(`This hint unlocks after ${hint.at} guesses.`, "", 1900);
      return;
    }
    if (round.hintsUsed.includes(key)) return;
    round.hintsUsed.push(key);
    saveRound(round);
    UI.renderRound(round, settings, { units: settings.units });
    // The activated chip is now disabled and has been replaced, so move
    // keyboard focus to the revealed hint instead of dropping it on <body>.
    if (els["hint-reveal"] && !els["hint-reveal"].hidden) {
      els["hint-reveal"].focus({ preventScroll: true });
    }
    core.playSound("hint", settings.sound);
    UI.toast(`Hint: ${UI.getHint(key, round.answer)}`, "success", 3000);
  }

  /* ------------------------------------------------------------------------
     Filters
     ------------------------------------------------------------------------ */

  function setFilters(next) {
    filters = next;
    core.writeJSON("filters", filters);
    UI.renderFilters(filters);
    if (mode === "practice" && practiceRound && !practiceRound.finished) {
      if (!filters.includes(practiceRound.answer.continent)) {
        UI.toast("This round continues. New rounds will use these continents.", "", 2500);
      }
    }
  }

  function toggleContinent(continent) {
    if (!core.CONTINENTS.includes(continent)) return;
    if (filters.includes(continent)) {
      if (filters.length === 1) {
        UI.toast("Keep at least one continent selected.", "error", 1900);
        return;
      }
      setFilters(filters.filter((item) => item !== continent));
    } else {
      setFilters(core.CONTINENTS.filter((item) => item === continent || filters.includes(item)));
    }
  }

  /* ------------------------------------------------------------------------
     Statistics
     ------------------------------------------------------------------------ */

  function openStats() {
    const today = core.localDateKey();
    const currentGuesses =
      dailyRound && dailyRound.finished && dailyRound.solved && dailyRound.date === today
        ? dailyRound.guesses.length
        : 0;
    UI.renderStats(stats, today, currentGuesses);
    UI.openDialog("stats-dialog");
  }

  async function resetStats() {
    const ok = await UI.confirm({
      title: "Reset statistics?",
      message: "Your daily streak, guess distribution and practice records will be permanently cleared. Rounds and settings stay.",
      okLabel: "Reset stats",
      cancelLabel: "Keep stats",
    });
    if (!ok) return;
    stats = core.defaultStats();
    core.saveStats(stats);
    UI.renderStats(stats, core.localDateKey(), 0);
    UI.toast("Statistics reset", "", 1900);
  }

  /* ------------------------------------------------------------------------
     Settings and theme
     ------------------------------------------------------------------------ */

  function updateSetting(key, value) {
    settings[key] = value;
    core.saveSettings(settings);
    UI.syncSettings(settings);

    if (key === "units" || key === "colorblind" || key === "theme") {
      const round = currentRound();
      if (round) UI.renderRound(round, settings, { units: settings.units });
      if (els["result-dialog"] && els["result-dialog"].open) UI.renderResult(currentRound(), settings);
      if ((key === "units" || key === "colorblind") && globe && globe.selectedId && round) {
        UI.renderGlobeInspect(globe.selectedId, round, settings);
      }
    }
    if (key === "theme" || key === "colorblind" || key === "arcs" || key === "units") {
      if (globe) globe.refresh();
    }
    if (key === "sound" && value) {
      core.playSound("hint", true);
    }
  }

  function cycleTheme() {
    const current = UI.effectiveTheme(settings.theme);
    updateSetting("theme", current === "dark" ? "light" : "dark");
  }

  function applySystemTheme() {
    if (settings.theme !== "auto") return;
    UI.syncSettings(settings);
    const round = currentRound();
    if (round) UI.renderRound(round, settings, { units: settings.units });
    if (round && els["result-dialog"] && els["result-dialog"].open) {
      UI.renderResult(round, settings);
    }
    if (globe) globe.refresh();
  }

  /* ------------------------------------------------------------------------
     Daily timer
     ------------------------------------------------------------------------ */

  function updateTimer() {
    const today = core.localDateKey();
    if (today !== lastDate) {
      lastDate = today;
      // Adopt another tab's saved round for the new day before creating one;
      // otherwise this tab would erase progress made elsewhere at midnight.
      const restored = readStoredDaily(today);
      dailyRound = restored || createDailyRound();
      if (!restored) saveDaily({ replace: true });
      if (
        els["result-dialog"] &&
        els["result-dialog"].open &&
        currentRound() &&
        currentRound().mode === "daily"
      ) {
        UI.closeDialog("result-dialog");
      }
      UI.setMode(mode, dailyRound);
      if (mode === "daily") {
        // Anything half-typed, suggested or flagged with an error belongs to
        // the round that just ended. Practice rounds keep their input.
        clearSearch();
        refreshAll();
        UI.toast(
          restored && restored.finished ? "Today's daily is already complete" : "A new daily challenge is ready",
          restored && restored.finished ? "" : "success",
          2600
        );
      } else if (mode === "practice" && practiceRound) {
        UI.renderRound(practiceRound, settings, { units: settings.units });
      }
      if (els["stats-dialog"] && els["stats-dialog"].open) openStats();
    }

    const countdown = core.formatCountdown(core.msUntilTomorrow());
    if (mode === "daily") {
      UI.setDailyTimer(`Next daily · ${countdown}`, true);
    } else {
      UI.setDailyTimer("", false);
    }

    if (els["result-dialog"] && els["result-dialog"].open && currentRound() && currentRound().mode === "daily") {
      UI.setResultCountdown(`Next daily in ${countdown}`);
    }
  }

  /* ------------------------------------------------------------------------
     Offline and install
     ------------------------------------------------------------------------ */

  function updateOffline() {
    UI.setOfflineStatus(offlineStatus, !navigator.onLine);
  }

  function setOfflineStatus(status) {
    offlineStatus = status;
    updateOffline();
  }

  function setupInstall() {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (standalone) {
      UI.setInstalled("Running as an installed app.");
    } else {
      UI.setInstallAvailable(false, "Use your browser menu to install or add to Home Screen.");
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredPrompt = event;
      UI.setInstallAvailable(true, "Play full-screen and offline.");
    });
    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      UI.setInstalled("Installed. Open GlobeHunt from your home screen.");
      UI.toast("GlobeHunt installed", "success", 2400);
    });
  }

  async function installApp() {
    if (!deferredPrompt) {
      UI.toast("Use your browser menu to install or add to Home Screen.", "", 3400);
      return;
    }
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch (error) {
      /* ignore */
    }
    deferredPrompt = null;
    UI.setInstallAvailable(false, "Use your browser menu to install or add to Home Screen.");
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      setOfflineStatus("unavailable");
      return;
    }
    if (!/^https?:$/.test(window.location.protocol)) {
      setOfflineStatus("local");
      return;
    }

    // Do not advertise offline play until a worker actually controls the
    // page. Blocked or unsupported service workers still get the full game,
    // but the footer should say so honestly.
    setOfflineStatus(navigator.serviceWorker.controller ? "ready" : "preparing");

    // If this tab was controlled by an older cache, reload once when the new
    // worker takes over so the current build is shown without a hard refresh.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      setOfflineStatus("ready");
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    });

    navigator.serviceWorker.ready
      .then(() => {
        if (navigator.serviceWorker.controller) setOfflineStatus("ready");
      })
      .catch(() => {
        setOfflineStatus("unavailable");
      });

    navigator.serviceWorker.register("sw.js").catch(() => {
      setOfflineStatus("unavailable");
    });
  }

  /* ------------------------------------------------------------------------
     Globe hint
     ------------------------------------------------------------------------ */

  let hintTimer = null;

  function hideGlobeHint() {
    if (els["globe-hint"]) els["globe-hint"].classList.add("is-hidden");
    window.clearTimeout(hintTimer);
  }

  function scheduleHintHide() {
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(hideGlobeHint, 12000);
  }

  /* ------------------------------------------------------------------------
     Event wiring
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Mode tabs
    for (const tab of [els["tab-practice"], els["tab-daily"]]) {
      if (!tab) continue;
      tab.addEventListener("click", () => switchMode(tab.dataset.mode));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = mode === "practice" ? "daily" : "practice";
        switchMode(next);
        const target = next === "practice" ? els["tab-practice"] : els["tab-daily"];
        if (target) target.focus();
      });
    }

    // Top actions
    if (els["stats-btn"]) els["stats-btn"].addEventListener("click", openStats);
    if (els["help-btn"]) els["help-btn"].addEventListener("click", () => UI.openDialog("help-dialog"));
    if (els["theme-btn"]) els["theme-btn"].addEventListener("click", cycleTheme);
    if (els["settings-btn"]) els["settings-btn"].addEventListener("click", () => {
      UI.syncSettings(settings);
      UI.openDialog("settings-dialog");
    });

    // Compact menu: the sheet reuses the same actions as the desktop buttons.
    if (els["menu-btn"]) els["menu-btn"].addEventListener("click", () => UI.openDialog("menu-dialog"));
    if (els["menu-dialog"]) {
      els["menu-dialog"].addEventListener("click", (event) => {
        const item = event.target.closest("[data-menu-action]");
        if (!item) return;
        UI.closeDialog("menu-dialog");
        const action = item.dataset.menuAction;
        if (action === "stats") openStats();
        else if (action === "help") UI.openDialog("help-dialog");
        else if (action === "theme") cycleTheme();
        else if (action === "settings") {
          UI.syncSettings(settings);
          UI.openDialog("settings-dialog");
        } else if (action === "about") UI.openDialog("about-dialog");
      });
    }

    // Globe controls
    if (els["zoom-in"]) els["zoom-in"].addEventListener("click", () => globe.zoomBy(1.35));
    if (els["zoom-out"]) els["zoom-out"].addEventListener("click", () => globe.zoomBy(1 / 1.35));
    if (els["reset-view"]) els["reset-view"].addEventListener("click", () => globe.resetView(true));
    if (els["globe-canvas"]) {
      els["globe-canvas"].addEventListener("pointerdown", hideGlobeHint, { passive: true });
    }

    // Guess form
    if (els["guess-form"]) {
      els["guess-form"].addEventListener("submit", (event) => {
        event.preventDefault();
        if (currentRound() && currentRound().finished) return;
        submitFromInput();
      });
    }
    if (els["country-input"]) {
      els["country-input"].addEventListener("input", () => {
        UI.showFormError("");
        if (pendingSuggestion) dismissSpellingSuggestion();
      });
      els["country-input"].addEventListener("keydown", (event) => {
        // Enter belongs to the IME while a composition is active; accepting
        // the composed text must not submit a partial country name.
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          if (!els["country-input"].disabled) submitFromInput();
        } else if (event.key === "Escape") {
          if (pendingSuggestion) {
            dismissSpellingSuggestion();
            els["country-input"].focus();
            els["country-input"].select();
          } else {
            clearSearch();
            els["country-input"].blur();
          }
        }
      });
    }
    document.addEventListener("pointerdown", (event) => {
      if (!pendingSuggestion) return;
      if (els["guess-form"] && els["guess-form"].contains(event.target)) return;
      dismissSpellingSuggestion();
    });

    // Clicking anywhere outside the inspector or the globe itself dismisses
    // it. Canvas taps are handled by the globe so they can select a new guess.
    document.addEventListener("pointerdown", (event) => {
      const card = els["globe-inspect"];
      if (!card || card.hidden) return;
      if (card.contains(event.target)) return;
      if (event.target === els["globe-canvas"] || event.target === els["globe-hover"]) return;
      dismissGlobeInspect();
    });
    if (els["globe-inspect-close"]) {
      els["globe-inspect-close"].addEventListener("click", dismissGlobeInspect);
    }
    // The card is positioned in stage pixels, so viewport changes must
    // re-clamp it before the stage can clip the close button.
    let inspectResizeFrame = null;
    window.addEventListener("resize", () => {
      if (!globe || !globe.selectedId) return;
      if (inspectResizeFrame != null) return;
      inspectResizeFrame = window.requestAnimationFrame(() => {
        inspectResizeFrame = null;
        const card = els["globe-inspect"];
        if (!card || card.hidden) return;
        UI.repositionGlobeInspect();
      });
    });

    // Guesses
    if (els["guess-list"]) {
      els["guess-list"].addEventListener("click", (event) => {
        const row = event.target.closest(".guess-row");
        if (!row || !row.dataset.id) return;
        const round = currentRound();
        const country = core.countryById(row.dataset.id);
        if (!country) return;
        globe.focusCountry(country.id, {
          duration: 700,
          // Once the fly-to settles, reuse the same inspector as a globe click.
          // Replacing the flight or touching the globe drops this callback.
          onArrive: () => {
            if (currentRound() !== round) return;
            if (!round.guesses.some((guess) => guess.id === country.id)) return;
            inspectGlobeCountry(country, globe.countryClientPoint(country.id));
          },
        });
        releaseMobileInput();
      });
    }

    // Hints
    if (els["hint-chips"]) {
      els["hint-chips"].addEventListener("click", (event) => {
        const chip = event.target.closest("[data-hint]");
        if (chip) revealHint(chip.dataset.hint);
      });
    }

    // Filters
    if (els["continent-chips"]) {
      els["continent-chips"].addEventListener("click", (event) => {
        const chip = event.target.closest("[data-continent]");
        if (!chip) return;
        const continent = chip.dataset.continent;
        toggleContinent(continent);
        // Re-rendering replaces the chip; keep keyboard focus on the same
        // continent rather than dropping it back to the document body.
        const next = els["continent-chips"].querySelector(`[data-continent="${continent}"]`);
        if (next) next.focus({ preventScroll: true });
      });
    }
    if (els["filters-all"]) {
      els["filters-all"].addEventListener("click", () => {
        setFilters(core.CONTINENTS.slice());
        const first = els["continent-chips"] ? els["continent-chips"].querySelector(".filter-chip") : null;
        if (first) first.focus({ preventScroll: true });
        UI.toast("All continents selected", "", 1500);
      });
    }

    // Round actions
    if (els["new-round-btn"]) els["new-round-btn"].addEventListener("click", startPracticeRound);
    if (els["give-up-btn"]) els["give-up-btn"].addEventListener("click", giveUp);
    if (els["view-result-btn"]) els["view-result-btn"].addEventListener("click", showResultDialog);

    // Result dialog
    if (els["result-primary"]) {
      els["result-primary"].addEventListener("click", () => {
        UI.closeDialog("result-dialog");
        startPracticeRound();
      });
    }
    if (els["result-close"]) els["result-close"].addEventListener("click", () => UI.closeDialog("result-dialog"));
    if (els["result-share"]) {
      els["result-share"].addEventListener("click", async () => {
        const round = currentRound();
        if (!round || !round.finished) return;
        await UI.shareRound(round);
      });
    }

    // Help / about
    for (const id of ["about-link", "footer-about"]) {
      if (els[id]) els[id].addEventListener("click", () => UI.openDialog("about-dialog"));
    }
    for (const id of ["footer-help", "empty-help"]) {
      if (els[id]) els[id].addEventListener("click", () => UI.openDialog("help-dialog"));
    }
    if (els["help-open-about"]) {
      els["help-open-about"].addEventListener("click", () => UI.openDialog("about-dialog"));
    }

    // Stats
    if (els["reset-stats-btn"]) els["reset-stats-btn"].addEventListener("click", resetStats);

    // Settings
    if (els["theme-segmented"]) {
      els["theme-segmented"].addEventListener("click", (event) => {
        const button = event.target.closest("[data-theme-choice]");
        if (button) updateSetting("theme", button.dataset.themeChoice);
      });
    }
    if (els["units-segmented"]) {
      els["units-segmented"].addEventListener("click", (event) => {
        const button = event.target.closest("[data-units-choice]");
        if (button) updateSetting("units", button.dataset.unitsChoice);
      });
    }
    const toggleSettings = {
      "setting-colorblind": "colorblind",
      "setting-autofocus": "autofocus",
      "setting-arcs": "arcs",
      "setting-spin": "spin",
      "setting-sound": "sound",
    };
    for (const [id, key] of Object.entries(toggleSettings)) {
      if (els[id]) {
        els[id].addEventListener("change", () => updateSetting(key, els[id].checked));
      }
    }
    if (els["install-btn"]) els["install-btn"].addEventListener("click", installApp);

    // Keyboard shortcuts
    document.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const dialogOpen = Boolean(document.querySelector("dialog[open]"));

      if (event.key === "?" && !typing && !dialogOpen) {
        event.preventDefault();
        UI.openDialog("help-dialog");
      } else if (event.key === "/" && !typing && !dialogOpen) {
        event.preventDefault();
        if (currentRound() && !currentRound().finished && els["country-input"]) {
          els["country-input"].focus();
          els["country-input"].select();
        }
      } else if (event.key === "Escape" && !typing && !dialogOpen) {
        const card = els["globe-inspect"];
        if (card && !card.hidden) dismissGlobeInspect();
      }
    });

    // System and lifecycle
    window.addEventListener("online", updateOffline);
    window.addEventListener("offline", updateOffline);
    window.addEventListener("storage", (event) => {
      if (event.key === core.STORAGE_PREFIX + "stats") {
        stats = core.loadStats();
        if (els["stats-dialog"] && els["stats-dialog"].open) openStats();
      }
      // If another tab finishes today's daily, adopt it so this tab cannot
      // keep accepting guesses for a round that is already complete.
      if (event.key === core.STORAGE_PREFIX + "daily" && dailyRound) {
        const next = readStoredDaily(dailyRound.date);
        if (next && next.finished && !dailyRound.finished) {
          dailyRound = next;
          if (mode === "daily") {
            UI.renderRound(dailyRound, settings, { units: settings.units });
            UI.setMode(mode, dailyRound);
            dismissGlobeInspect();
            if (globe) globe.refresh();
          }
        }
      }
    });
    window.addEventListener("beforeunload", () => {
      savePractice();
      saveDaily();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") updateTimer();
    });

    const media = window.matchMedia("(prefers-color-scheme: light)");
    if (media.addEventListener) media.addEventListener("change", applySystemTheme);
    else if (media.addListener) media.addListener(applySystemTheme);
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  function boot() {
    UI.init();

    const savedMode = core.readJSON("mode", "practice");
    mode = savedMode === "daily" ? "daily" : "practice";

    const savedFilters = core.readJSON("filters", core.CONTINENTS.slice());
    if (Array.isArray(savedFilters)) {
      filters = savedFilters.filter((continent) => core.CONTINENTS.includes(continent));
    }
    if (filters.length === 0) filters = core.CONTINENTS.slice();

    practiceRound = loadPracticeRound();
    dailyRound = loadDailyRound();
    // Use the date the loaded round was built for, not the moment this script
    // evaluated. A page load that spans midnight then rolls over exactly once.
    lastDate = dailyRound.date;
    savePractice();
    saveDaily();

    UI.syncSettings(settings);
    UI.renderFilters(filters);
    updateOffline();
    UI.setMode(mode, dailyRound);
    updateStageBadge();

    if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) {
      const hintLabel = els["globe-hint"] ? els["globe-hint"].querySelector("span") : null;
      if (hintLabel) hintLabel.textContent = "Drag to spin · pinch to zoom";
    }

    createGlobe();
    bindEvents();
    refreshAll();
    updateTimer();
    window.setInterval(updateTimer, 1000);

    updateOffline();
    setupInstall();
    registerServiceWorker();
    scheduleHintHide();

    if (mode === "daily" && dailyRound.finished) {
      UI.setMode(mode, dailyRound);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
