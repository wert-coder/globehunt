/* ==========================================================================
   GlobeHunt — interface helpers, dialogs and presentation
   ========================================================================== */
(function () {
  "use strict";

  const GH = window.GH;
  const core = GH.core;

  const HINTS = [
    { key: "continent", label: "Continent", icon: "globe", at: 3 },
    { key: "region", label: "Region", icon: "pin", at: 6 },
    { key: "borders", label: "Borders", icon: "flag", at: 8 },
    { key: "initial", label: "Initial", icon: "bulb", at: 10 },
  ];

  const els = {};
  const ids = [
    "globe-stage",
    "globe-canvas",
    "stage-badge-text",
    "stage-dot",
    "daily-timer",
    "daily-timer-text",
    "globe-hint",
    "answer-pin",
    "answer-pin-flag",
    "answer-pin-name",
    "offline-dot",
    "offline-label",
    "about-link",
    "game-eyebrow",
    "game-title",
    "round-status",
    "round-result",
    "round-result-icon",
    "round-result-title",
    "round-result-sub",
    "view-result-btn",
    "guess-form",
    "search-wrap",
    "country-input",
    "guess-btn",
    "spelling-card",
    "spelling-flag",
    "spelling-name",
    "spelling-help",
    "form-error",
    "last-guess",
    "last-guess-flag",
    "last-guess-name",
    "last-guess-distance",
    "last-guess-heat",
    "last-guess-stage",
    "last-guess-stage-flag",
    "last-guess-stage-name",
    "last-guess-stage-distance",
    "last-guess-stage-heat",
    "globe-inspect",
    "globe-inspect-close",
    "globe-inspect-flag",
    "globe-inspect-kicker",
    "globe-inspect-name",
    "globe-inspect-meta",
    "globe-inspect-heat",
    "globe-inspect-heat-label",
    "globe-inspect-distance",
    "globe-inspect-area",
    "practice-filters",
    "filters-all",
    "continent-chips",
    "hints",
    "hints-note",
    "hint-chips",
    "hint-reveal",
    "new-round-btn",
    "give-up-btn",
    "guess-count",
    "guess-scroll",
    "guess-list",
    "empty-state",
    "empty-help",
    "legend-bar",
    "legend-note",
    "data-source",
    "footer-help",
    "footer-about",
    "toast",
    "guess-announcer",
    "confetti-canvas",
    "result-dialog",
    "result-flag",
    "result-kicker",
    "result-title",
    "result-sub",
    "result-facts",
    "result-neighbors",
    "result-primary",
    "result-share",
    "result-close",
    "result-countdown",
    "stats-dialog",
    "stats-daily-date",
    "daily-stat-grid",
    "distribution",
    "practice-stat-grid",
    "reset-stats-btn",
    "help-dialog",
    "settings-dialog",
    "theme-segmented",
    "units-segmented",
    "setting-colorblind",
    "setting-autofocus",
    "setting-arcs",
    "setting-spin",
    "setting-sound",
    "install-btn",
    "install-note",
    "about-dialog",
    "about-version",
    "confirm-dialog",
    "confirm-title",
    "confirm-message",
    "confirm-cancel",
    "confirm-ok",
    "tab-practice",
    "tab-daily",
    "daily-dot",
    "stats-btn",
    "help-btn",
    "theme-btn",
    "theme-icon",
    "settings-btn",
    "menu-btn",
    "menu-dialog",
    "menu-theme-value",
    "menu-theme-icon",
    "zoom-in",
    "zoom-out",
    "reset-view",
    "help-open-about",
  ];

  for (const id of ids) els[id] = document.getElementById(id);

  let toastTimer = null;
  let toastHideTimer = null;
  let toastPopoverOpen = false;
  let confirmResolver = null;
  let installPrompt = null;
  let lastAnnouncedGuess = "";

  function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
  }

  function hexToRgba(hex, alpha) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function toast(message, type = "", duration = 2300) {
    if (!els.toast) return;
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastHideTimer);
    els.toast.className = `toast${type ? " is-" + type : ""}${
      document.querySelector("dialog[open]") ? " is-dialog-toast" : ""
    }`;
    // A manual popover is promoted to the browser's top layer, so feedback is
    // still visible above an open modal dialog. Re-show it to sit above a
    // dialog that was opened after the previous toast.
    if (typeof els.toast.showPopover === "function") {
      try {
        if (toastPopoverOpen) els.toast.hidePopover();
        els.toast.showPopover();
        toastPopoverOpen = true;
      } catch (error) {
        toastPopoverOpen = false;
      }
    }
    // Set the message after the popover is shown: a live region that is
    // display:none is not announced until it enters the accessibility tree.
    els.toast.textContent = message;
    // Force a reflow so repeated messages re-animate.
    void els.toast.offsetWidth;
    els.toast.classList.add("is-visible");
    toastTimer = window.setTimeout(() => {
      els.toast.classList.remove("is-visible");
      toastHideTimer = window.setTimeout(() => {
        if (!els.toast.classList.contains("is-visible") && toastPopoverOpen) {
          try {
            els.toast.hidePopover();
          } catch (error) {
            /* ignore */
          }
          toastPopoverOpen = false;
        }
      }, 240);
    }, duration);
  }

  // A dialog opened while a toast is still visible would otherwise sit above
  // it in the top layer (and the mobile bottom sheet would cover it). Re-show
  // the popover after the dialog so existing feedback stays readable.
  function raiseToast() {
    if (!els.toast || !els.toast.classList.contains("is-visible")) return;
    els.toast.classList.add("is-dialog-toast");
    if (typeof els.toast.showPopover !== "function") return;
    try {
      if (toastPopoverOpen) els.toast.hidePopover();
      els.toast.showPopover();
      toastPopoverOpen = true;
    } catch (error) {
      toastPopoverOpen = false;
    }
  }

  /* ------------------------------------------------------------------------
     Dialogs
     ------------------------------------------------------------------------ */

  function closeOtherDialogs(except) {
    for (const dialog of document.querySelectorAll("dialog[open]")) {
      if (dialog !== except) dialog.close();
    }
  }

  function openDialog(id) {
    const dialog = typeof id === "string" ? document.getElementById(id) : id;
    if (!dialog) return;
    // Confirmation dialogs stack above whatever is already open (for example
    // the statistics dialog) so the underlying dialog stays put afterwards.
    if (dialog.id !== "confirm-dialog") closeOtherDialogs(dialog);
    if (!dialog.open) {
      dialog.scrollTop = 0;
      dialog.showModal();
      // Focus the sheet itself, not the close button: opening a dialog with a
      // pointer should not paint a focus ring on the X before the user tabs.
      dialog.setAttribute("tabindex", "-1");
      dialog.focus({ preventScroll: true });
      raiseToast();
    }
  }

  function closeDialog(id) {
    const dialog = typeof id === "string" ? document.getElementById(id) : id;
    if (dialog && dialog.open) dialog.close();
  }

  function confirm(options) {
    return new Promise((resolve) => {
      if (!els["confirm-dialog"]) {
        resolve(window.confirm(options.message || "Are you sure?"));
        return;
      }
      confirmResolver = resolve;
      els["confirm-title"].textContent = options.title || "Are you sure?";
      els["confirm-message"].textContent = options.message || "";
      els["confirm-ok"].textContent = options.okLabel || "Confirm";
      els["confirm-cancel"].textContent = options.cancelLabel || "Cancel";
      openDialog("confirm-dialog");
    });
  }

  function settleConfirm(result) {
    if (!confirmResolver) return;
    const resolve = confirmResolver;
    confirmResolver = null;
    closeDialog("confirm-dialog");
    resolve(result);
  }

  /* ------------------------------------------------------------------------
     Theme, settings and legend
     ------------------------------------------------------------------------ */

  function systemTheme() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }

  function effectiveTheme(choice) {
    return choice === "auto" ? systemTheme() : choice;
  }

  function applyTheme(settings) {
    const theme = effectiveTheme(settings.theme);
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f3eee5" : "#07120f");
    if (els["theme-icon"]) {
      els["theme-icon"].innerHTML = `<use href="#icon-${theme === "light" ? "moon" : "sun"}"></use>`;
    }
    if (els["menu-theme-value"]) {
      els["menu-theme-value"].textContent = theme === "light" ? "Light" : "Dark";
    }
    if (els["menu-theme-icon"]) {
      els["menu-theme-icon"].innerHTML = `<use href="#icon-${theme === "light" ? "moon" : "sun"}"></use>`;
    }
    if (els["theme-btn"]) {
      els["theme-btn"].setAttribute("aria-label", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
      els["theme-btn"].setAttribute("title", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
    }
  }

  function updateHeatPalette(settings) {
    if (els["legend-bar"]) {
      const maxDistance = core.HEAT_THRESHOLDS[core.HEAT_THRESHOLDS.length - 1];
      const stops = [];
      for (let step = 0; step <= 60; step += 1) {
        stops.push(core.heatColor(maxDistance * (1 - step / 60), settings.colorblind));
      }
      els["legend-bar"].style.background = `linear-gradient(90deg, ${stops.join(", ")})`;
    }
    const examples = document.querySelectorAll(".heat-example");
    const distanceFor = { border: 0, hot: 300, warm: 1200, cool: 3500, far: 9000, found: -1 };
    for (const example of examples) {
      const distance = distanceFor[example.dataset.level];
      const color =
        distance === -1
          ? document.documentElement.dataset.theme === "light"
            ? "#15803d"
            : "#4ade80"
          : core.heatColor(distance, settings.colorblind);
      example.style.setProperty("--heat-example", color);
    }
  }

  function syncSettings(settings) {
    applyTheme(settings);
    updateHeatPalette(settings);

    for (const button of els["theme-segmented"] ? els["theme-segmented"].querySelectorAll("button") : []) {
      button.classList.toggle("is-active", button.dataset.themeChoice === settings.theme);
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === settings.theme));
    }
    for (const button of els["units-segmented"] ? els["units-segmented"].querySelectorAll("button") : []) {
      button.classList.toggle("is-active", button.dataset.unitsChoice === settings.units);
      button.setAttribute("aria-pressed", String(button.dataset.unitsChoice === settings.units));
    }
    const toggles = {
      "setting-colorblind": settings.colorblind,
      "setting-autofocus": settings.autofocus,
      "setting-arcs": settings.arcs,
      "setting-spin": settings.spin,
      "setting-sound": settings.sound,
    };
    for (const [id, value] of Object.entries(toggles)) {
      if (els[id]) els[id].checked = value;
    }
  }

  /* ------------------------------------------------------------------------
     Mode chrome
     ------------------------------------------------------------------------ */

  function setMode(mode, daily) {
    for (const tab of [els["tab-practice"], els["tab-daily"]]) {
      if (!tab) continue;
      const selected = tab.dataset.mode === mode;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    if (els["practice-filters"]) els["practice-filters"].hidden = mode !== "practice";
    if (els["daily-timer"]) els["daily-timer"].hidden = mode !== "daily";
    if (els["daily-dot"]) {
      if (daily && daily.finished) {
        els["daily-dot"].hidden = false;
        els["daily-dot"].classList.toggle("is-lost", !daily.solved);
      } else {
        els["daily-dot"].hidden = true;
        els["daily-dot"].classList.remove("is-lost");
      }
    }
    if (els["stage-badge-text"] && daily && mode === "daily") {
      els["stage-badge-text"].textContent = `Daily · ${core.shortDate(daily.date || core.localDateKey())}`;
    }
    if (els["guess-btn"]) els["guess-btn"].textContent = "Guess";
  }

  function setStageState(state) {
    if (!els["stage-dot"]) return;
    els["stage-dot"].classList.toggle("is-won", state === "won");
    els["stage-dot"].classList.toggle("is-lost", state === "lost");
  }

  function setDailyTimer(text, visible) {
    if (!els["daily-timer"]) return;
    els["daily-timer"].hidden = !visible;
    if (els["daily-timer-text"]) els["daily-timer-text"].textContent = text;
  }

  function setResultCountdown(text) {
    if (!els["result-countdown"]) return;
    els["result-countdown"].hidden = !text;
    els["result-countdown"].textContent = text || "";
  }

  function setOfflineStatus(status, offline) {
    const dot = els["offline-dot"];
    if (dot) {
      dot.classList.toggle("is-offline", Boolean(offline) && status !== "local");
      dot.classList.toggle("is-pending", status === "preparing");
      dot.classList.toggle("is-unavailable", status === "unavailable");
    }
    if (!els["offline-label"]) return;
    if (status === "local") {
      els["offline-label"].textContent = "Local file";
      return;
    }
    if (offline) {
      els["offline-label"].textContent =
        status === "ready" ? "Offline · fully playable" : "Offline · cache unavailable";
      return;
    }
    if (status === "ready") els["offline-label"].textContent = "Offline ready";
    else if (status === "preparing") els["offline-label"].textContent = "Preparing offline…";
    else els["offline-label"].textContent = "Offline unavailable";
  }

  function setInstallAvailable(available, note) {
    if (els["install-btn"]) {
      els["install-btn"].disabled = false;
      const span = els["install-btn"].querySelector("span");
      if (span) span.textContent = available ? "Install" : "How to";
    }
    if (els["install-note"] && note) els["install-note"].textContent = note;
  }

  function setInstalled(note) {
    if (els["install-btn"]) {
      els["install-btn"].disabled = true;
      const span = els["install-btn"].querySelector("span");
      if (span) span.textContent = "Installed";
    }
    if (els["install-note"] && note) els["install-note"].textContent = note;
  }

  /* ------------------------------------------------------------------------
     Spelling confirmation
     ------------------------------------------------------------------------ */

  // Shown only after Enter, and only for a near-exact misspelling. It is not
  // clickable: Enter accepts it and Escape returns to editing.
  function setSpellingSuggestion(country) {
    const card = els["spelling-card"];
    if (!card) return;
    if (!country) {
      card.hidden = true;
      if (els["spelling-flag"]) els["spelling-flag"].textContent = "";
      if (els["spelling-name"]) els["spelling-name"].textContent = "";
      return;
    }
    if (els["spelling-flag"]) els["spelling-flag"].textContent = country.flag;
    if (els["spelling-name"]) els["spelling-name"].textContent = country.name;
    if (els["spelling-help"]) {
      els["spelling-help"].innerHTML =
        window.matchMedia && window.matchMedia("(pointer: coarse)").matches
          ? "Tap <strong>Guess</strong> again to accept, or edit the name."
          : "Press <kbd>Enter</kbd> again to guess it, or <kbd>Esc</kbd> to edit.";
    }
    card.hidden = false;
  }

  function showFormError(message) {
    if (!els["form-error"]) return;
    els["form-error"].textContent = message;
    els["form-error"].hidden = !message;
    if (els["country-input"]) {
      if (message) els["country-input"].setAttribute("aria-invalid", "true");
      else els["country-input"].removeAttribute("aria-invalid");
    }
    if (message) {
      els["search-wrap"].classList.remove("is-error");
      void els["search-wrap"].offsetWidth;
      els["search-wrap"].classList.add("is-error");
    } else {
      els["search-wrap"].classList.remove("is-error");
    }
  }

  /* ------------------------------------------------------------------------
     Filters
     ------------------------------------------------------------------------ */

  function renderFilters(selected) {
    if (!els["continent-chips"]) return;
    const counts = {};
    for (const country of core.COUNTRIES) counts[country.continent] = (counts[country.continent] || 0) + 1;
    const shortNames = { "North America": "N. Am.", "South America": "S. Am." };
    els["continent-chips"].innerHTML = core.CONTINENTS.map((continent) => {
      const active = selected.includes(continent);
      const label = shortNames[continent] || continent;
      return `<button class="filter-chip${active ? " is-active" : ""}" type="button" data-continent="${continent}" aria-pressed="${active}" aria-label="${continent}, ${counts[continent] || 0} countries" title="${continent} · ${counts[continent] || 0} countries">${label}</button>`;
    }).join("");
    if (els["filters-all"]) {
      els["filters-all"].disabled = selected.length === core.CONTINENTS.length;
    }
  }

  /* ------------------------------------------------------------------------
     Guesses
     ------------------------------------------------------------------------ */

  /* ------------------------------------------------------------------------
     Guessed-country inspector
     ------------------------------------------------------------------------ */

  function hideGlobeInspect() {
    if (els["globe-inspect"]) els["globe-inspect"].hidden = true;
  }

  function placeGlobeInspect(point) {
    const card = els["globe-inspect"];
    const stage = els["globe-stage"];
    if (!card || !stage) return;

    const pad = 10;
    const gap = 16;
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    const cardWidth = card.offsetWidth;
    const cardHeight = card.offsetHeight;
    let left = null;
    let top = null;

    if (point && Number.isFinite(point.clientX) && Number.isFinite(point.clientY)) {
      const stageRect = stage.getBoundingClientRect();
      left = point.clientX - stageRect.left + gap;
      top = point.clientY - stageRect.top + gap;
      // Prefer below-right of the cursor, but flip before the card runs off
      // the stage. Clamping below then keeps it inside on tiny viewports.
      if (left + cardWidth > stageWidth - pad) {
        left = point.clientX - stageRect.left - cardWidth - gap;
      }
      if (top + cardHeight > stageHeight - pad) {
        top = point.clientY - stageRect.top - cardHeight - gap;
      }
    } else {
      left = Number.parseFloat(card.style.left);
      top = Number.parseFloat(card.style.top);
      if (!Number.isFinite(left)) left = stageWidth - cardWidth - pad;
      if (!Number.isFinite(top)) top = stageHeight - cardHeight - pad;
    }

    if (left != null) {
      card.style.left = `${Math.max(pad, Math.min(stageWidth - cardWidth - pad, left))}px`;
    }
    if (top != null) {
      card.style.top = `${Math.max(pad, Math.min(stageHeight - cardHeight - pad, top))}px`;
    }
  }

  function repositionGlobeInspect() {
    const card = els["globe-inspect"];
    if (!card || card.hidden) return;
    placeGlobeInspect();
  }

  function renderGlobeInspect(countryId, round, settings, point) {
    const card = els["globe-inspect"];
    if (!card || !round) return;
    const country = core.countryById(countryId);
    const index = country ? round.guesses.findIndex((guess) => guess.id === country.id) : -1;
    if (!country || index < 0) {
      hideGlobeInspect();
      return;
    }

    const guess = round.guesses[index];
    const isAnswer = round.finished && round.solved && country.id === round.answer.id;
    if (isAnswer) {
      card.classList.add("is-answer");
      card.style.removeProperty("--heat");
      card.style.removeProperty("--heat-soft");
      card.style.removeProperty("--heat-border");
    } else {
      card.classList.remove("is-answer");
      const color = core.heatColor(guess.km, settings.colorblind);
      card.style.setProperty("--heat", color);
      card.style.setProperty("--heat-soft", hexToRgba(color, 0.14));
      card.style.setProperty("--heat-border", hexToRgba(color, 0.32));
    }

    const heat = isAnswer ? "Found" : core.heatLabel(guess.km);
    const distance = core.formatDistance(guess.km, settings.units);
    if (els["globe-inspect-flag"]) els["globe-inspect-flag"].textContent = guess.flag || country.flag;
    if (els["globe-inspect-kicker"]) {
      els["globe-inspect-kicker"].textContent = isAnswer
        ? `Found on guess ${index + 1}`
        : `Guess ${index + 1} of ${round.guesses.length}`;
    }
    if (els["globe-inspect-name"]) els["globe-inspect-name"].textContent = country.name;
    if (els["globe-inspect-meta"]) {
      els["globe-inspect-meta"].textContent = `${country.subregion} · ${country.continent}`;
    }
    if (els["globe-inspect-heat-label"]) els["globe-inspect-heat-label"].textContent = heat;
    if (els["globe-inspect-distance"]) {
      els["globe-inspect-distance"].textContent = isAnswer ? "The answer" : `${distance} away`;
    }
    if (els["globe-inspect-area"]) {
      els["globe-inspect-area"].textContent = core.formatArea(country.areaKm2);
    }
    if (els["guess-announcer"]) {
      els["guess-announcer"].textContent = isAnswer
        ? `${country.name}. The answer. ${country.subregion}, ${country.continent}.`
        : `${country.name}. Guess ${index + 1} of ${round.guesses.length}. ${heat}, ${distance} away. ${country.subregion}, ${country.continent}.`;
    }

    card.dataset.id = country.id;
    card.hidden = false;
    placeGlobeInspect(point);
  }

  function renderGuesses(round, settings) {
    if (!els["guess-list"]) return;
    const answerId = round.answer.id;
    const guesses = round.guesses.slice().sort((a, b) => a.km - b.km || a.name.localeCompare(b.name));

    els["guess-list"].innerHTML = guesses
      .map((guess) => {
        const isAnswer = guess.id === answerId;
        const color = isAnswer
          ? document.documentElement.dataset.theme === "light"
            ? "#15803d"
            : "#4ade80"
          : core.heatColor(guess.km, settings.colorblind);
        const heat = isAnswer ? "Found" : core.heatLabel(guess.km);
        const region = isAnswer ? "The answer" : core.countryById(guess.id).subregion;
        return `<li class="guess-item"><button class="guess-row${isAnswer ? " is-answer" : ""}" type="button" data-id="${guess.id}" aria-label="${core.escapeHTML(
          guess.name
        )}, ${heat}, ${core.formatDistance(guess.km, settings.units)} away" style="--heat:${color};--heat-soft:${hexToRgba(
          color,
          0.14
        )};--heat-border:${hexToRgba(color, 0.3)}">
          <span class="guess-flag" aria-hidden="true">${guess.flag}</span>
          <span class="guess-main"><strong>${core.escapeHTML(guess.name)}</strong><small><span class="guess-heat-dot" aria-hidden="true"></span><span class="guess-heat-label">${core.escapeHTML(
          heat
        )}</span><span class="guess-region">· ${core.escapeHTML(region)}</span></small></span>
          <span class="guess-distance">${isAnswer ? "found" : core.formatDistance(guess.km, settings.units)}</span>
        </button></li>`;
      })
      .join("");

    if (els["empty-state"]) els["empty-state"].hidden = guesses.length > 0;
    if (els["guess-count"]) {
      els["guess-count"].textContent =
        guesses.length === 0 ? "No guesses yet" : `${guesses.length} ${guesses.length === 1 ? "guess" : "guesses"}`;
    }
    if (els["round-status"]) {
      els["round-status"].textContent = `${guesses.length} ${guesses.length === 1 ? "guess" : "guesses"}`;
    }

    const latest = round.guesses[round.guesses.length - 1];
    if (latest) {
      const isAnswer = latest.id === answerId;
      const color = isAnswer
        ? document.documentElement.dataset.theme === "light"
          ? "#15803d"
          : "#4ade80"
        : core.heatColor(latest.km, settings.colorblind);
      const distance = isAnswer ? "Found" : core.formatDistance(latest.km, settings.units);
      const chips = [
        {
          root: els["last-guess"],
          flag: els["last-guess-flag"],
          name: els["last-guess-name"],
          distance: els["last-guess-distance"],
          heat: els["last-guess-heat"],
        },
        {
          root: els["last-guess-stage"],
          flag: els["last-guess-stage-flag"],
          name: els["last-guess-stage-name"],
          distance: els["last-guess-stage-distance"],
          heat: els["last-guess-stage-heat"],
        },
      ];
      for (const chip of chips) {
        if (!chip.root) continue;
        chip.root.hidden = false;
        if (chip.flag) chip.flag.textContent = latest.flag;
        if (chip.name) chip.name.textContent = latest.name;
        if (chip.distance) chip.distance.textContent = distance;
        for (const part of [chip.root, chip.heat]) {
          if (!part) continue;
          part.style.setProperty("--heat", color);
          part.style.setProperty("--heat-soft", hexToRgba(color, 0.12));
          part.style.setProperty("--heat-border", hexToRgba(color, 0.28));
        }
      }
      const announcement = isAnswer
        ? `Found ${latest.name}.`
        : `${latest.name}, ${distance} from the answer.`;
      const key = `${round.mode}:${round.date}:${round.number}:${latest.id}:${guesses.length}`;
      if (key !== lastAnnouncedGuess && els["guess-announcer"]) {
        els["guess-announcer"].textContent = announcement;
        lastAnnouncedGuess = key;
      }
    } else {
      if (els["last-guess"]) els["last-guess"].hidden = true;
      if (els["last-guess-stage"]) els["last-guess-stage"].hidden = true;
    }
    if (guesses.length === 0) lastAnnouncedGuess = "";
  }

  function scrollGuessesTop() {
    if (els["guess-scroll"]) els["guess-scroll"].scrollTop = 0;
  }

  /* ------------------------------------------------------------------------
     Hints
     ------------------------------------------------------------------------ */

  function hintValue(key, answer) {
    if (key === "continent") return answer.continent;
    if (key === "region") return answer.subregion;
    if (key === "borders") {
      return answer.neighbors === 0 ? "No land borders" : `${answer.neighbors} land ${answer.neighbors === 1 ? "border" : "borders"}`;
    }
    if (key === "initial") return `Name starts with “${answer.name.charAt(0)}”`;
    return "";
  }

  function renderHints(round) {
    if (!els["hint-chips"]) return;
    const count = round.guesses.length;
    const used = new Set(round.hintsUsed || []);
    els["hint-chips"].innerHTML = HINTS.map((hint) => {
      const unlocked = count >= hint.at;
      const isUsed = used.has(hint.key);
      const classes = ["hint-chip"];
      if (isUsed) classes.push("is-used");
      else if (unlocked) classes.push("is-ready");
      const status = isUsed ? "revealed" : unlocked ? "Reveal" : `${hint.at} guesses`;
      return `<button class="${classes.join(" ")}" type="button" data-hint="${hint.key}" ${
        !unlocked || isUsed || round.finished ? "disabled" : ""
      } title="${isUsed ? "Already revealed" : unlocked ? "Reveal hint" : `Unlocks after ${hint.at} guesses`}">
        ${icon(hint.icon)}<span>${hint.label}</span><small>${status}</small>
      </button>`;
    }).join("");

    const usedList = HINTS.filter((hint) => used.has(hint.key));
    if (els["hint-reveal"]) {
      if (usedList.length === 0) {
        els["hint-reveal"].hidden = true;
        els["hint-reveal"].innerHTML = "";
      } else {
        els["hint-reveal"].hidden = false;
        els["hint-reveal"].innerHTML = usedList
          .map(
            (hint) =>
              `<div class="hint-line">${icon("check")}<span>${core.escapeHTML(
                hint.label
              )}: <strong>${core.escapeHTML(hintValue(hint.key, round.answer))}</strong></span></div>`
          )
          .join("");
      }
    }
    if (els["hints-note"]) {
      if (round.finished) els["hints-note"].textContent = usedList.length ? `${usedList.length} revealed` : "round finished";
      else if (usedList.length) els["hints-note"].textContent = `${usedList.length} of ${HINTS.length} revealed`;
      else {
        const next = HINTS.find((hint) => count < hint.at);
        els["hints-note"].textContent = next ? `next at ${next.at} guesses` : "all available";
      }
    }
  }

  function getHint(key, answer) {
    return hintValue(key, answer);
  }

  /* ------------------------------------------------------------------------
     Round chrome
     ------------------------------------------------------------------------ */

  function renderRound(round, settings, options = {}) {
    const modeLabel = round.mode === "daily" ? "Daily" : "Practice";
    if (els["game-eyebrow"]) {
      els["game-eyebrow"].textContent =
        round.mode === "daily"
          ? `Daily · ${core.prettyDate(round.date || core.localDateKey())}`
          : `Round ${round.number || 1}`;
    }
    if (els["stage-badge-text"]) {
      els["stage-badge-text"].textContent =
        round.mode === "daily"
          ? `Daily · ${core.shortDate(round.date || core.localDateKey())}`
          : `Practice · Round ${round.number || 1}`;
    }
    if (els["game-title"]) {
      els["game-title"].textContent = round.finished
        ? round.solved
          ? "You found it!"
          : "The answer is revealed"
        : "Find the mystery country";
    }

    const input = els["country-input"];
    const button = els["guess-btn"];
    const locked = round.finished;
    if (input) {
      input.disabled = locked;
      input.placeholder =
        round.mode === "daily" && locked
          ? "Daily complete — back tomorrow"
          : locked
          ? "Round complete"
          : "Type a country…";
    }
    if (button) button.disabled = locked;
    if (els["give-up-btn"]) els["give-up-btn"].disabled = locked;
    if (els["new-round-btn"]) {
      const span = els["new-round-btn"].querySelector("span");
      if (span) span.textContent = round.mode === "daily" ? "Play practice" : "New country";
    }

    setStageState(round.finished ? (round.solved ? "won" : "lost") : "neutral");
    renderGuesses(round, settings);
    renderHints(round);
    renderRoundResult(round);
    updateModeChrome(round, options);
  }

  function renderRoundResult(round) {
    if (!els["round-result"]) return;
    if (!round.finished) {
      els["round-result"].hidden = true;
      return;
    }
    els["round-result"].hidden = false;
    els["round-result"].classList.toggle("is-lost", !round.solved);
    if (els["round-result-icon"]) els["round-result-icon"].textContent = round.solved ? "🎉" : "🏳️";
    if (els["round-result-title"]) {
      els["round-result-title"].textContent = round.solved ? "Solved!" : `The answer was ${round.answer.name}`;
    }
    if (els["round-result-sub"]) {
      els["round-result-sub"].textContent = round.solved
        ? `in ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}${
            round.hintsUsed.length ? ` · ${round.hintsUsed.length} hint${round.hintsUsed.length === 1 ? "" : "s"}` : ""
          }`
        : `You gave up after ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}`;
    }
    if (els["view-result-btn"]) {
      els["view-result-btn"].textContent = round.solved ? "Details" : "Reveal";
    }
  }

  function updateModeChrome(round, options) {
    if (els["legend-note"]) {
      const border = options.units === "mi" ? "border = 0 mi" : "border = 0 km";
      els["legend-note"].textContent = `${border} · green = found`;
    }
  }

  /* ------------------------------------------------------------------------
     Result dialog
     ------------------------------------------------------------------------ */

  function renderResult(round, settings) {
    const answer = round.answer;
    if (els["result-flag"]) els["result-flag"].textContent = answer.flag;
    if (els["result-kicker"]) {
      els["result-kicker"].textContent = round.solved ? "You found it!" : "The answer was";
      els["result-kicker"].style.color = round.solved ? "" : "var(--danger)";
    }
    if (els["result-title"]) els["result-title"].textContent = answer.name;
    if (els["result-sub"]) {
      els["result-sub"].textContent = round.solved
        ? `Solved in ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}${
            round.hintsUsed.length
              ? ` · ${round.hintsUsed.length} hint${round.hintsUsed.length === 1 ? "" : "s"} used`
              : ""
          }`
        : `You gave up after ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}`;
    }

    if (els["result-facts"]) {
      const closest = round.guesses
        .filter((guess) => guess.id !== answer.id)
        .reduce((best, guess) => (!best || guess.km < best.km ? guess : best), null);
      const facts = [
        ["Continent", answer.continent],
        ["Region", answer.subregion],
        ["Land borders", answer.neighbors === 0 ? "None" : String(answer.neighbors)],
        ["Area", core.formatArea(answer.areaKm2)],
        [
          "Closest guess",
          closest ? `${closest.name} · ${core.formatDistance(closest.km, settings.units)}` : "—",
        ],
        ["Hints used", String(round.hintsUsed.length)],
      ];
      els["result-facts"].innerHTML = facts
        .map(
          ([label, value]) =>
            `<div class="fact"><span>${label}</span><strong title="${core.escapeHTML(value)}">${core.escapeHTML(
              value
            )}</strong></div>`
        )
        .join("");
    }

    if (els["result-neighbors"]) {
      const neighbors = core.neighborsOf(answer.id);
      if (neighbors.length === 0) {
        els["result-neighbors"].innerHTML = "";
      } else {
        els["result-neighbors"].innerHTML = `<span>Land neighbours</span><div class="neighbor-chips">${neighbors
          .map((id) => core.countryById(id))
          .filter(Boolean)
          .map((country) => `<span class="neighbor-chip"><span class="neighbor-flag" aria-hidden="true">${country.flag}</span>${core.escapeHTML(country.name)}</span>`)
          .join("")}</div>`;
      }
    }

    if (els["result-primary"]) {
      els["result-primary"].textContent = round.mode === "daily" ? "Play practice" : "Play again";
    }
    if (els["result-share"]) {
      els["result-share"].disabled = false;
      const span = els["result-share"].querySelector("span");
      if (span) span.textContent = "Share result";
    }
    if (els["result-countdown"]) {
      if (round.mode === "daily") {
        els["result-countdown"].hidden = false;
        els["result-countdown"].textContent = `Next daily in ${core.formatCountdown(core.msUntilTomorrow())}`;
      } else {
        els["result-countdown"].hidden = true;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Statistics
     ------------------------------------------------------------------------ */

  function statCard(value, label) {
    return `<div class="stat-card"><strong>${value}</strong><span>${label}</span></div>`;
  }

  function renderStats(stats, todayKey, currentDailyGuesses) {
    const daily = stats.daily;
    if (els["stats-daily-date"]) els["stats-daily-date"].textContent = core.prettyDate(todayKey);
    if (els["daily-stat-grid"]) {
      const winRate = daily.played ? Math.round((daily.wins / daily.played) * 100) : 0;
      els["daily-stat-grid"].innerHTML = [
        statCard(daily.played, "Played"),
        statCard(`${winRate}%`, "Win rate"),
        statCard(core.currentDailyStreak(stats, todayKey), "Streak"),
        statCard(daily.maxStreak, "Max streak"),
      ].join("");
    }

    if (els["distribution"]) {
      const distribution = daily.distribution;
      const max = Math.max(1, ...distribution);
      const current = daily.lastDate === todayKey && currentDailyGuesses ? Math.min(10, currentDailyGuesses) : 0;
      els["distribution"].innerHTML = distribution
        .map((count, index) => {
          const width = count === 0 ? 0 : Math.max(4, Math.round((count / max) * 100));
          const label = index === 9 ? "10+" : String(index + 1);
          return `<div class="distribution-row${current === index + 1 ? " is-current" : ""}">
            <span>${label}</span>
            <div class="distribution-bar-wrap"><div class="distribution-bar" style="--bar-width:${width}%"></div></div>
            <span class="distribution-count">${count}</span>
          </div>`;
        })
        .join("");
    }

    if (els["practice-stat-grid"]) {
      const practice = stats.practice;
      const avg = practice.played ? (practice.totalGuesses / practice.played).toFixed(1) : "—";
      els["practice-stat-grid"].innerHTML = [
        statCard(practice.played, "Rounds"),
        statCard(practice.wins, "Solved"),
        statCard(practice.best == null ? "—" : practice.best, "Best"),
        statCard(avg, "Avg guesses"),
      ].join("");
    }
  }

  /* ------------------------------------------------------------------------
     Share
     ------------------------------------------------------------------------ */

  function heatEmoji(km) {
    const level = core.heatLevel(km);
    return ["🟥", "🟥", "🟧", "🟨", "🟡", "⬜", "⬜"][level];
  }

  function shareText(round) {
    const title =
      round.mode === "daily"
        ? `GlobeHunt Daily ${core.prettyDate(round.date || core.localDateKey())}`
        : "GlobeHunt Practice";
    const squares = round.guesses
      .map((guess) => (guess.id === round.answer.id ? "🟩" : heatEmoji(guess.km)))
      .join("");
    const result = round.solved
      ? `Solved in ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}`
      : `Gave up after ${round.guesses.length} ${round.guesses.length === 1 ? "guess" : "guesses"}`;
    const hints = round.hintsUsed.length
      ? ` · ${round.hintsUsed.length} hint${round.hintsUsed.length === 1 ? "" : "s"}`
      : "";
    return `${title}\n${squares || "⬜"}\n${result}${hints}`;
  }

  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      /* fall through */
    }
    return fallbackCopy(text);
  }

  async function shareRound(round) {
    const text = shareText(round);
    const copied = await copyText(text);
    if (copied) {
      toast("Result copied to clipboard", "success");
    } else {
      window.prompt("Copy your result:", text);
    }
    return copied;
  }

  /* ------------------------------------------------------------------------
     Wiring shared dialogs
     ------------------------------------------------------------------------ */

  function init() {
    for (const button of document.querySelectorAll("[data-close]")) {
      button.addEventListener("click", () => {
        const dialog = button.closest("dialog");
        if (dialog) dialog.close();
      });
    }
    for (const dialog of document.querySelectorAll("dialog")) {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
      dialog.addEventListener("cancel", (event) => {
        if (dialog.id === "confirm-dialog") {
          event.preventDefault();
          settleConfirm(false);
        }
      });
      dialog.addEventListener("close", () => {
        if (dialog.id === "confirm-dialog" && confirmResolver) {
          const resolve = confirmResolver;
          confirmResolver = null;
          resolve(false);
        }
      });
    }
    if (els["confirm-ok"]) els["confirm-ok"].addEventListener("click", () => settleConfirm(true));
    if (els["confirm-cancel"]) els["confirm-cancel"].addEventListener("click", () => settleConfirm(false));

    if (els["about-version"]) {
      const generated = core.DATA.generatedAt ? new Date(core.DATA.generatedAt) : null;
      els["about-version"].textContent = `Data build ${core.DATA.version || "dev"}${
        generated ? ` · ${generated.toLocaleDateString()}` : ""
      }`;
    }
    if (els["data-source"]) {
      els["data-source"].textContent = "Natural Earth 1:50m · 197 countries";
    }
  }

  GH.ui = {
    els,
    HINTS,
    init,
    icon,
    hexToRgba,
    toast,
    openDialog,
    closeDialog,
    confirm,
    effectiveTheme,
    applyTheme,
    updateHeatPalette,
    syncSettings,
    setMode,
    setStageState,
    setDailyTimer,
    setResultCountdown,
    setOfflineStatus,
    setInstallAvailable,
    setInstalled,
    setSpellingSuggestion,
    showFormError,
    renderFilters,
    renderGlobeInspect,
    repositionGlobeInspect,
    hideGlobeInspect,
    renderGuesses,
    renderHints,
    getHint,
    renderRound,
    renderRoundResult,
    renderResult,
    renderStats,
    shareText,
    shareRound,
    copyText,
    scrollGuessesTop,
    heatEmoji,
  };
})();
