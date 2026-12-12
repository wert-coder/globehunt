/* ==========================================================================
   GlobeHunt — canvas globe renderer and interactions
   ========================================================================== */
(function () {
  "use strict";

  const GH = window.GH;
  const core = GH.core;
  const d3 = window.d3;

  if (!d3) throw new Error("GlobeHunt requires the bundled D3 library");

  const DEG = Math.PI / 180;
  const MIN_ZOOM = 0.62;
  const MAX_ZOOM = 7.2;
  const INITIAL_CENTER = [12, 18];
  const IDLE_DELAY = 4200;
  const IDLE_FPS = 15;
  const IDLE_FRAME_MS = 1000 / IDLE_FPS;
  const IDLE_SPIN_DEG_PER_SEC = 2.1;
  const SETTLE_MS = 180;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function wrapLon(value) {
    return ((((value + 180) % 360) + 360) % 360) - 180;
  }

  function shortestLonDelta(from, to) {
    return wrapLon(to - from);
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  const HALF_PI = Math.PI / 2;

  /* Conservative bounding cap for a geometry, used to skip countries that are
     entirely on the far side of the globe before handing them to D3. */
  function capRadiusFor(geometry, center) {
    let radius = 0;
    for (const polygon of geometry) {
      for (const ring of polygon) {
        for (const point of ring) {
          const distance = d3.geoDistance(center, point);
          if (distance > radius) radius = distance;
        }
      }
    }
    return radius;
  }

  function capIsVisible(center, label, radius) {
    return d3.geoDistance(center, label) <= HALF_PI + radius + 0.01;
  }

  /* ==========================================================================
     Globe
     ========================================================================== */

  class Globe {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.stage = options.stage;
      this.pin = options.pin;
      this.pinFlag = options.pinFlag;
      this.pinName = options.pinName;
      this.options = options;

      this.width = 1;
      this.height = 1;
      this.dpr = 1;
      this.renderDpr = 1;
      this.zoom = 1;
      this.zoomTarget = 1;
      this.lastFrameAt = 0;
      this.rotation = [-INITIAL_CENTER[0], -INITIAL_CENTER[1]];
      this.baseRadius = 200;

      this.projection = d3.geoOrthographic().clipAngle(90).precision(0.35);
      this.path = d3.geoPath(this.projection, this.ctx);

      this.pickCanvas = document.createElement("canvas");
      this.pickCtx = this.pickCanvas.getContext("2d", { willReadFrequently: true });
      this.pickPath = d3.geoPath(this.projection, this.pickCtx);
      this.pickDirty = true;

      this.hoverCanvas = options.hoverCanvas || document.getElementById("globe-hover");
      if (!this.hoverCanvas) {
        this.hoverCanvas = document.createElement("canvas");
        this.hoverCanvas.className = "globe-hover";
        this.hoverCanvas.setAttribute("aria-hidden", "true");
        this.stage.appendChild(this.hoverCanvas);
      }
      this.hoverCtx = this.hoverCanvas.getContext("2d");
      this.hoverPath = d3.geoPath(this.projection, this.hoverCtx);

      this.features = new Map();
      this.fastFeatures = new Map();
      this.capRadii = new Map();
      for (const country of core.COUNTRIES) {
        const geometry = core.DATA.geometry[country.id];
        if (geometry) this.features.set(country.id, { type: "MultiPolygon", coordinates: geometry });
        const fastGeometry = core.DATA.geometryFast && core.DATA.geometryFast[country.id];
        if (fastGeometry) this.fastFeatures.set(country.id, { type: "MultiPolygon", coordinates: fastGeometry });
        if (geometry) this.capRadii.set(country.id, capRadiusFor(geometry, country.label));
      }
      if (this.fastFeatures.size !== this.features.size) this.fastFeatures = this.features;
      this.territories = (core.DATA.territories || []).map((territory) => {
        const feature = {
          type: "MultiPolygon",
          coordinates: territory.polygons,
          label: territory.label,
          capRadius: capRadiusFor(territory.polygons, territory.label),
        };
        return feature;
      });

      this.graticule = d3.geoGraticule10();
      this.sphere = { type: "Sphere" };

      this.pointers = new Map();
      this.drag = null;
      this.pinch = null;
      this.inertia = null;
      this.anim = null;
      this.hoveredId = null;
      this.selectedId = null;
      this.tap = null;
      this.suppressTap = false;
      this.hoverPainted = false;
      this.quality = "full";
      this.needsRender = false;
      this.lastViewKey = "";
      this.frameId = null;
      this.idleTimer = null;
      this.settleTimer = null;
      this.lastIdleRender = 0;
      this.lastIdleTime = 0;
      this.lastInteraction = performance.now();
      this.running = true;
      this.onScreen = true;
      this.motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
      this.reducedMotion = Boolean(this.motionQuery && this.motionQuery.matches);
      this.loop = this.loop.bind(this);
      this.stage.classList.add("is-ready");

      this.bindEvents();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.stage);
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          this.onScreen = entry ? entry.isIntersecting : true;
          if (this.onScreen) this.wake();
          else {
            this.cancelFrame();
            this.lastIdleRender = 0;
          }
        },
        { threshold: 0.01 }
      );
      this.intersectionObserver.observe(this.stage);
      this.resize();
      this.scheduleIdle();
    }

    get featuresForQuality() {
      if (!this.fastFeatures.size) return this.features;
      // At low zoom the simplified mesh is sub-pixel accurate, so use it even
      // at rest. This keeps the post-guess settle frame cheap; switch to the
      // full mesh only once a country border can actually show the difference.
      if (this.quality === "fast" || this.zoom < 2.4) return this.fastFeatures;
      return this.features;
    }

    get settings() {
      return this.options.getSettings();
    }

    get theme() {
      return document.documentElement.dataset.theme === "light" ? "light" : "dark";
    }

    get colors() {
      if (this.theme === "light") {
        return {
          oceanInner: "#f2fbf8",
          oceanMid: "#cfe8e3",
          oceanOuter: "#8cc3bd",
          atmosphere: "rgba(13, 107, 93, 0.16)",
          land: "#bfd1ca",
          landStroke: "#7d9a90",
          territory: "#d2ded9",
          territoryStroke: "#aebfb7",
          graticule: "rgba(13, 107, 93, 0.11)",
          hover: "#0d6b5d",
          answer: "#157347",
          answerGlow: "rgba(21, 115, 71, 0.5)",
        };
      }
      return {
        oceanInner: "#0f3538",
        oceanMid: "#082428",
        oceanOuter: "#030e10",
        atmosphere: "rgba(91, 214, 186, 0.18)",
        land: "#19413c",
        landStroke: "#0b2622",
        territory: "#224841",
        territoryStroke: "#173832",
        graticule: "rgba(145, 205, 190, 0.09)",
        hover: "#8bf0d8",
        answer: "#5ddb92",
        answerGlow: "rgba(93, 219, 146, 0.6)",
      };
    }

    /* --------------------------------------------------------------------
       Sizing
       -------------------------------------------------------------------- */

    resize() {
      const width = Math.max(1, Math.round(this.stage.clientWidth));
      const height = Math.max(1, Math.round(this.stage.clientHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (width === this.width && height === this.height && dpr === this.dpr) return;

      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.renderDpr = dpr;
      for (const target of [this.canvas, this.hoverCanvas]) {
        target.width = Math.round(width * dpr);
        target.height = Math.round(height * dpr);
      }
      // The pick buffer is never displayed, so a CSS-pixel buffer is enough.
      // Keeping it at 1x makes hover hit-testing ~4x cheaper than DPR 2.
      this.pickCanvas.width = width;
      this.pickCanvas.height = height;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.hoverCanvas.style.width = `${width}px`;
      this.hoverCanvas.style.height = `${height}px`;
      this.baseRadius = Math.min(width, height) * 0.47;
      this.projection.translate([width / 2, height / 2]);
      this.pickDirty = true;
      this.lastViewKey = "";
      this.render();
      this.scheduleSettle();
    }

    get radius() {
      return this.baseRadius * this.zoom;
    }

    updateProjection() {
      this.projection
        .translate([this.width / 2, this.height / 2])
        .scale(this.radius)
        .rotate(this.rotation);
    }

    /* --------------------------------------------------------------------
       Rendering
       -------------------------------------------------------------------- */

    /* While the globe is flying, dragging or pinching, render at a slightly
       lower device resolution. The canvas is CSS-scaled back up, so the drop
       is invisible in motion but cuts raster/compositing cost substantially
       on 2x and 3x screens. Resting and idle frames always use full DPR. */
    syncRenderDpr() {
      const moving = Boolean(this.anim || this.inertia || this.drag || this.pinch);
      const target = moving && this.quality === "fast" ? Math.min(this.dpr, 1.5) : this.dpr;
      if (target === this.renderDpr) return;
      this.renderDpr = target;
      for (const canvas of [this.canvas, this.hoverCanvas]) {
        canvas.width = Math.round(this.width * target);
        canvas.height = Math.round(this.height * target);
      }
      this.hoverPainted = false;
    }

    render() {
      if (!this.width || !this.height) return;
      const ctx = this.ctx;
      this.syncRenderDpr();
      const dpr = this.renderDpr;
      const width = this.width;
      const height = this.height;
      const colors = this.colors;
      const settings = this.settings;
      const cx = width / 2;
      const cy = height / 2;
      const radius = this.radius;

      this.updateProjection();
      const viewKey = `${this.rotation[0].toFixed(4)}|${this.rotation[1].toFixed(4)}|${this.zoom.toFixed(
        4
      )}|${width}|${height}`;
      if (viewKey !== this.lastViewKey) {
        this.lastViewKey = viewKey;
        this.pickDirty = true;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // Atmosphere
      const atmosphere = ctx.createRadialGradient(cx, cy, radius * 0.95, cx, cy, radius * 1.05);
      atmosphere.addColorStop(0, colors.atmosphere);
      atmosphere.addColorStop(0.62, colors.atmosphere);
      atmosphere.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = atmosphere;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.05, 0, Math.PI * 2);
      ctx.fill();

      // Ocean
      const ocean = ctx.createRadialGradient(
        cx - radius * 0.32,
        cy - radius * 0.38,
        radius * 0.08,
        cx,
        cy,
        radius
      );
      ocean.addColorStop(0, colors.oceanInner);
      ocean.addColorStop(0.56, colors.oceanMid);
      ocean.addColorStop(1, colors.oceanOuter);
      ctx.fillStyle = ocean;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Soft inner rim
      ctx.strokeStyle = this.theme === "light" ? "rgba(255,255,255,.55)" : "rgba(125,211,252,.15)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Graticule
      ctx.beginPath();
      this.path(this.graticule);
      ctx.strokeStyle = colors.graticule;
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Remote territories first
      const viewCenter = [-this.rotation[0], -this.rotation[1]];
      ctx.fillStyle = colors.territory;
      ctx.strokeStyle = colors.territoryStroke;
      ctx.lineWidth = 0.55;
      for (const territory of this.territories) {
        if (!capIsVisible(viewCenter, territory.label, territory.capRadius)) continue;
        ctx.beginPath();
        this.path(territory);
        ctx.fill();
        ctx.stroke();
      }

      // Playable countries
      const answerId = this.options.getAnswerId ? this.options.getAnswerId() : null;
      const guesses = this.options.getGuesses ? this.options.getGuesses() : null;
      const features = this.featuresForQuality;

      for (const country of core.COUNTRIES) {
        const radius = this.capRadii.get(country.id);
        if (radius != null && !capIsVisible(viewCenter, country.label, radius)) continue;
        const feature = features.get(country.id);
        if (!feature) continue;
        const guess = guesses ? guesses.get(country.id) : null;

        ctx.beginPath();
        this.path(feature);

        if (guess) {
          ctx.fillStyle = core.heatColor(guess.km, settings.colorblind);
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,0.24)";
          ctx.lineWidth = 0.7;
          ctx.stroke();
        } else {
          ctx.fillStyle = colors.land;
          ctx.fill();
          ctx.strokeStyle = colors.landStroke;
          ctx.lineWidth = 0.55;
          ctx.stroke();
        }
      }

      // Answer country
      if (answerId) {
        const answerRadius = this.capRadii.get(answerId);
        const answer = core.countryById(answerId);
        if (answerRadius == null || (answer && capIsVisible(viewCenter, answer.label, answerRadius))) {
          const feature = features.get(answerId);
          if (feature) {
            ctx.save();
            ctx.beginPath();
            this.path(feature);
            ctx.fillStyle = colors.answer;
            if (this.quality !== "fast") {
              ctx.shadowColor = colors.answerGlow;
              ctx.shadowBlur = 16;
            }
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = this.theme === "light" ? "#166534" : "#bbf7d0";
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Solution arcs
      if (answerId && settings.arcs) {
        this.drawArcs(answerId, guesses);
      }

      this.updatePin(answerId);
      this.updateHover(answerId);
    }

    /* A dedicated overlay keeps border highlights cheap: moving the pointer
       never redraws the map beneath it. A selected guess gets a heavier ring
       than the transient hover so the inspected country remains obvious. */
    updateHover(answerId = this.options.getAnswerId ? this.options.getAnswerId() : null) {
      if (!this.hoverCanvas) return;
      const ctx = this.hoverCtx;
      const viewCenter = [-this.rotation[0], -this.rotation[1]];
      const layers = [];

      if (this.selectedId) {
        layers.push({ id: this.selectedId, selected: true });
      }
      if (this.hoveredId && this.hoveredId !== this.selectedId && this.hoveredId !== answerId) {
        layers.push({ id: this.hoveredId, selected: false });
      }

      const visible = layers
        .map((layer) => {
          const country = core.countryById(layer.id);
          const feature = country ? this.featuresForQuality.get(layer.id) : null;
          const radius = country ? this.capRadii.get(layer.id) || 0 : 0;
          return country && feature && capIsVisible(viewCenter, country.label, radius)
            ? { ...layer, feature }
            : null;
        })
        .filter(Boolean);

      if (visible.length === 0) {
        // Clearing a full-DPR overlay every frame is surprisingly expensive,
        // so only do it when something was actually painted. This also clears
        // stale highlights when a hovered country rotates out of view.
        if (this.hoverPainted) {
          ctx.setTransform(this.renderDpr, 0, 0, this.renderDpr, 0, 0);
          ctx.clearRect(0, 0, this.width, this.height);
          this.hoverPainted = false;
        }
        return;
      }

      ctx.setTransform(this.renderDpr, 0, 0, this.renderDpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      this.updateProjection();
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      for (const layer of visible) {
        ctx.beginPath();
        this.hoverPath(layer.feature);
        if (layer.selected) {
          // A pale/dark casing separates the ring from whatever heat colour
          // the guessed country already has.
          ctx.strokeStyle =
            this.theme === "light" ? "rgba(255, 253, 247, 0.96)" : "rgba(3, 14, 12, 0.92)";
          ctx.lineWidth = 5.5;
          ctx.stroke();
          ctx.strokeStyle = this.colors.hover;
          ctx.lineWidth = 2.4;
        } else {
          ctx.strokeStyle = this.colors.hover;
          ctx.lineWidth = 2;
        }
        ctx.stroke();
      }
      ctx.restore();
      this.hoverPainted = true;
    }

    drawArcs(answerId, guesses) {
      if (!guesses || guesses.size === 0) return;
      const answer = core.countryById(answerId);
      if (!answer) return;
      const ctx = this.ctx;
      const settings = this.settings;

      // While the globe is flying, skip the soft casing and glow: they are the
      // most expensive part of the arc pass and the motion hides the detail.
      const moving = this.quality === "fast";
      ctx.save();
      ctx.globalCompositeOperation = this.theme === "light" ? "source-over" : "lighter";
      for (const [id, guess] of guesses) {
        if (id === answerId) continue;
        const country = core.countryById(id);
        if (!country) continue;
        const interpolate = d3.geoInterpolate(country.label, answer.label);
        const coordinates = [];
        const steps = moving ? 28 : 44;
        for (let i = 0; i <= steps; i += 1) coordinates.push(interpolate(i / steps));
        const color = core.heatColor(guess.km, settings.colorblind);
        ctx.beginPath();
        this.path({ type: "LineString", coordinates });
        if (this.theme === "light" && !moving) {
          // A soft casing keeps pale heat colours readable over the pale globe.
          ctx.globalAlpha = 0.8;
          ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
          ctx.lineWidth = 3.4;
          ctx.shadowBlur = 0;
          ctx.stroke();
        }
        ctx.globalAlpha = moving ? 0.8 : this.theme === "light" ? 0.85 : 0.7;
        ctx.strokeStyle = color;
        ctx.lineWidth = moving ? 2 : 1.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = moving || this.theme === "light" ? 0 : 7;
        ctx.stroke();
      }
      ctx.restore();
    }

    updatePin(answerId) {
      if (!this.pin) return;
      if (!answerId) {
        this.pin.hidden = true;
        return;
      }
      const answer = core.countryById(answerId);
      if (!answer) {
        this.pin.hidden = true;
        return;
      }
      const center = [-this.rotation[0], -this.rotation[1]];
      const distance = d3.geoDistance(answer.label, center);
      const visible = distance < Math.PI / 2 - 0.035;
      const point = this.projection(answer.label);

      if (!point || !visible) {
        this.pin.classList.add("is-behind");
        this.pin.hidden = true;
        return;
      }
      this.pin.hidden = false;
      this.pin.classList.remove("is-behind");
      this.pin.style.left = `${point[0]}px`;
      this.pin.style.top = `${point[1]}px`;
      if (this.pinFlag) this.pinFlag.textContent = answer.flag;
      if (this.pinName) this.pinName.textContent = answer.name;
    }

    /* --------------------------------------------------------------------
       Picking
       -------------------------------------------------------------------- */

    renderPick() {
      const ctx = this.pickCtx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      const viewCenter = [-this.rotation[0], -this.rotation[1]];
      // The buffer is invisible, so the lighter mesh is enough. Candidates are
      // still verified against the full geometry in pickAt(), which prevents a
      // simplified border from ever highlighting the wrong country.
      const features = this.fastFeatures.size ? this.fastFeatures : this.features;

      for (const country of core.COUNTRIES) {
        const radius = this.capRadii.get(country.id);
        if (radius != null && !capIsVisible(viewCenter, country.label, radius)) continue;
        const feature = features.get(country.id);
        if (!feature) continue;
        const value = country.index + 1;
        ctx.beginPath();
        this.pickPath(feature);
        ctx.fillStyle = `rgb(${value},0,0)`;
        ctx.fill();
      }
      this.pickDirty = false;
    }

    pickAt(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
      if (this.pickDirty) this.renderPick();

      const centerX = Math.round(x);
      const centerY = Math.round(y);
      // Read a small neighbourhood and rank the fully covered countries.
      // Antialiased coast/border pixels can decode as an unrelated index, so
      // each candidate is verified against the actual country geometry before
      // it is allowed to drive the hover highlight.
      const radius = 2;
      const size = radius * 2 + 1;
      const data = this.pickCtx.getImageData(
        Math.max(0, centerX - radius),
        Math.max(0, centerY - radius),
        size,
        size
      ).data;

      const counts = new Map();
      for (let py = 0; py < size; py += 1) {
        for (let px = 0; px < size; px += 1) {
          const offset = (py * size + px) * 4;
          const alpha = data[offset + 3];
          const index = data[offset];
          if (alpha < 250 || index < 1) continue;
          const distance = (px - radius) ** 2 + (py - radius) ** 2;
          const entry = counts.get(index);
          if (entry) {
            entry.count += 1;
            entry.distance = Math.min(entry.distance, distance);
          } else {
            counts.set(index, { count: 1, distance });
          }
        }
      }

      if (counts.size === 0) return null;
      const lonlat = this.projection.invert([x, y]);
      if (!lonlat || !Number.isFinite(lonlat[0]) || !Number.isFinite(lonlat[1])) return null;

      const candidates = Array.from(counts, ([index, entry]) => ({ index, ...entry })).sort(
        (a, b) => b.count - a.count || a.distance - b.distance
      );
      for (const candidate of candidates) {
        const country = core.COUNTRIES[candidate.index - 1];
        const feature = country ? this.features.get(country.id) : null;
        if (feature && d3.geoContains(feature, lonlat)) return country;
      }
      return null;
    }

    /* --------------------------------------------------------------------
       Interactions
       -------------------------------------------------------------------- */

    bindEvents() {
      this.onPointerDown = this.onPointerDown.bind(this);
      this.onPointerMove = this.onPointerMove.bind(this);
      this.onPointerUp = this.onPointerUp.bind(this);
      this.onPointerCancel = this.onPointerCancel.bind(this);
      this.onPointerLeave = this.onPointerLeave.bind(this);
      this.onWheel = this.onWheel.bind(this);
      this.onWindowResize = () => this.resize();

      this.canvas.addEventListener("pointerdown", this.onPointerDown);
      this.canvas.addEventListener("pointermove", this.onPointerMove);
      this.canvas.addEventListener("pointerup", this.onPointerUp);
      this.canvas.addEventListener("pointercancel", this.onPointerCancel);
      this.canvas.addEventListener("pointerleave", this.onPointerLeave);
      this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
      this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
      window.addEventListener("resize", this.onWindowResize);
      document.addEventListener("visibilitychange", () => {
        this.lastInteraction = performance.now();
        if (document.visibilityState === "visible") this.wake();
        else {
          this.cancelFrame();
          this.lastIdleRender = 0;
        }
      });
      // Native dialog close does not bubble, but capture catches it and lets
      // the idle spin resume without polling while a dialog is open.
      document.addEventListener("close", () => this.wake(), true);
      if (this.motionQuery) {
        const onChange = (event) => {
          this.reducedMotion = event.matches;
          this.scheduleIdle();
          this.scheduleSettle();
        };
        if (this.motionQuery.addEventListener) this.motionQuery.addEventListener("change", onChange);
        else if (this.motionQuery.addListener) this.motionQuery.addListener(onChange);
      }
    }

    touchInteraction(preserveZoomTarget = false) {
      this.lastInteraction = performance.now();
      this.anim = null;
      this.inertia = null;
      if (!preserveZoomTarget) this.zoomTarget = this.zoom;
      this.lastIdleRender = 0;
      window.clearTimeout(this.idleTimer);
      window.clearTimeout(this.settleTimer);
      this.idleTimer = null;
      this.settleTimer = null;
    }

    onPointerDown(event) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (this.pointers.size === 0) {
        this.tap = { x: event.clientX, y: event.clientY };
        this.suppressTap = false;
      } else {
        // A second finger means a pinch, never a tap.
        this.suppressTap = true;
        this.notifyViewChange();
      }
      this.touchInteraction();
      this.quality = "fast";
      this.setHovered(null);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch (error) {
        /* ignore */
      }

      if (this.pointers.size === 1) {
        this.drag = {
          vx: 0,
          vy: 0,
        };
        this.stage.classList.add("is-dragging");
      } else if (this.pointers.size === 2) {
        this.drag = null;
        const points = Array.from(this.pointers.values());
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        this.pinch = { distance: Math.max(1, distance), zoom: this.zoom };
        this.stage.classList.remove("is-dragging");
        this.stage.classList.add("is-pinching");
      }
    }

    onPointerMove(event) {
      const point = this.pointers.get(event.pointerId);
      if (point) {
        const previousX = point.x;
        const previousY = point.y;
        point.x = event.clientX;
        point.y = event.clientY;

        if (this.pointers.size >= 2 && this.pinch) {
          this.lastInteraction = performance.now();
          const points = Array.from(this.pointers.values());
          const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
          const factor = distance / this.pinch.distance;
          this.zoom = clamp(this.pinch.zoom * factor, MIN_ZOOM, MAX_ZOOM);
          this.zoomTarget = this.zoom;
          this.setHovered(null);
          this.quality = "fast";
          this.needsRender = true;
          this.requestFrame();
          return;
        }

        if (this.drag && this.pointers.size === 1) {
          const dx = event.clientX - previousX;
          const dy = event.clientY - previousY;
          const sensitivity = 0.24 / Math.sqrt(Math.max(0.7, this.zoom * 0.9));
          this.rotation[0] += dx * sensitivity;
          this.rotation[1] = clamp(this.rotation[1] - dy * sensitivity, -85, 85);
          this.drag.vx = dx;
          this.drag.vy = dy;
          this.lastInteraction = performance.now();
          if (
            this.tap &&
            !this.suppressTap &&
            Math.hypot(event.clientX - this.tap.x, event.clientY - this.tap.y) > 6
          ) {
            this.suppressTap = true;
            this.notifyViewChange();
          }
          this.setHovered(null);
          this.quality = "fast";
          this.needsRender = true;
          this.requestFrame();
          return;
        }
      }

      if (this.drag) return;
      this.hoverAt(event);
    }

    onPointerUp(event) {
      const wasSingle = this.pointers.size === 1;
      const wasPinching = Boolean(this.pinch);
      const tap = this.tap;
      const suppressed = this.suppressTap;
      this.pointers.delete(event.pointerId);
      try {
        this.canvas.releasePointerCapture(event.pointerId);
      } catch (error) {
        /* ignore */
      }

      if (this.pinch && this.pointers.size < 2) {
        this.pinch = null;
        this.stage.classList.remove("is-pinching");
      }

      // The globe is explore-only: a tap never submits a country. Guesses are
      // made exclusively by typing a name; a tap only inspects an existing
      // guess through the callback.
      if (this.drag && this.pointers.size === 0) {
        const drag = this.drag;
        this.drag = null;
        this.stage.classList.remove("is-dragging");
        this.lastInteraction = performance.now();
        if (Math.abs(drag.vx) > 0.4 || Math.abs(drag.vy) > 0.4) {
          this.inertia = { vx: drag.vx, vy: drag.vy };
        }
        this.scheduleSettle();

        if (wasSingle && !wasPinching && !suppressed && tap) {
          const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y);
          if (moved <= 6 && this.options.onCountryClick) {
            this.inertia = null;
            const country = this.pickAt(event.clientX, event.clientY);
            this.options.onCountryClick(country, { clientX: event.clientX, clientY: event.clientY });
          }
        }
      }

      if (this.pointers.size === 1) {
        const remaining = Array.from(this.pointers.values())[0];
        this.drag = {
          vx: 0,
          vy: 0,
        };
        this.stage.classList.add("is-dragging");
      }
      if (this.pointers.size === 0) {
        this.tap = null;
        this.suppressTap = false;
        this.scheduleIdle();
      }
    }

    onPointerCancel(event) {
      this.pointers.delete(event.pointerId);
      this.drag = null;
      this.pinch = null;
      this.stage.classList.remove("is-dragging", "is-pinching");
      if (this.pointers.size === 0) {
        this.tap = null;
        this.suppressTap = false;
      }
      this.scheduleSettle();
      this.scheduleIdle();
    }

    onPointerLeave() {
      if (!this.drag) {
        this.setHovered(null);
        this.scheduleIdle();
      }
    }

    onWheel(event) {
      // Normalise line- and page-based wheel events so a Firefox mouse notch
      // moves about as far as a Chrome one, then ease toward the new target.
      const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? this.height : 1;
      const delta = clamp(event.deltaY * unit, -480, 480);
      // A horizontal-only trackpad gesture must not stop the globe, dismiss
      // the inspector or block the page's own scroll.
      if (!delta) return;
      event.preventDefault();
      // Keep an in-flight smooth zoom going across trackpad events, but sync
      // the target to the current zoom when a fly-to animation is interrupted.
      this.touchInteraction(!this.anim);
      this.notifyViewChange();
      this.setHovered(null);
      const sensitivity = event.ctrlKey ? 0.0075 : 0.003;
      const factor = Math.exp(-delta * sensitivity);
      this.zoomTarget = clamp(this.zoomTarget * factor, MIN_ZOOM, MAX_ZOOM);
      if (prefersReducedMotion()) this.zoom = this.zoomTarget;
      this.quality = "fast";
      this.needsRender = true;
      this.requestFrame();
      this.scheduleSettle();
    }

    hoverAt(event) {
      // Any pointer activity over the globe pauses the idle spin briefly, so
      // exploring never fights a moving map.
      this.lastInteraction = performance.now();
      // Do not chase a highlight while a fly-to animation is moving the map.
      if (this.anim) {
        this.setHovered(null);
        return;
      }
      const country = this.pickAt(event.clientX, event.clientY);
      const nextId = country ? country.id : null;
      if (nextId !== this.hoveredId) {
        this.setHovered(nextId);
        if (nextId) {
          window.clearTimeout(this.idleTimer);
          this.idleTimer = null;
          this.scheduleSettle();
        } else {
          this.scheduleIdle();
        }
      }
      // Keep the globe still under a resting pointer so the highlighted
      // border cannot drift away from the cursor.
      this.inertia = null;
    }

    /* --------------------------------------------------------------------
       Motion
       -------------------------------------------------------------------- */

    flyTo(center, options = {}) {
      const duration = options.duration == null ? 900 : options.duration;
      const targetZoom = clamp(options.zoom == null ? this.zoom : options.zoom, MIN_ZOOM, MAX_ZOOM);
      const targetRotation = [-center[0], clamp(-center[1], -80, 80)];
      targetRotation[0] = this.rotation[0] + shortestLonDelta(this.rotation[0], targetRotation[0]);
      const onArrive = typeof options.onArrive === "function" ? options.onArrive : null;

      this.lastInteraction = performance.now();
      window.clearTimeout(this.idleTimer);
      window.clearTimeout(this.settleTimer);
      this.idleTimer = null;
      this.settleTimer = null;
      // A new flight always replaces older motion, even when reduced motion
      // makes the new one jump straight to its destination.
      this.anim = null;
      this.inertia = null;
      this.notifyViewChange();
      this.setHovered(null);

      if (prefersReducedMotion() || duration <= 0) {
        this.rotation = targetRotation;
        this.zoom = targetZoom;
        this.zoomTarget = targetZoom;
        this.quality = "full";
        this.needsRender = true;
        this.updateProjection();
        this.requestFrame();
        if (onArrive) onArrive();
        return;
      }

      this.anim = {
        fromRot: this.rotation.slice(),
        toRot: targetRotation,
        fromZoom: this.zoom,
        toZoom: targetZoom,
        startedAt: performance.now(),
        duration,
        onArrive,
      };
      this.zoomTarget = targetZoom;
      this.inertia = null;
      this.quality = "fast";
      this.needsRender = true;
      this.requestFrame();
    }

    focusCountry(id, options = {}) {
      const country = core.countryById(id);
      if (!country) return;
      const zoom = options.zoom || (country.tiny ? 2.8 : 1.7);
      this.flyTo(country.label, {
        zoom,
        duration: options.duration == null ? 900 : options.duration,
        onArrive: options.onArrive,
      });
    }

    countryClientPoint(id) {
      const country = core.countryById(id);
      if (!country) return null;
      this.updateProjection();
      const point = this.projection(country.label);
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return null;
      const rect = this.canvas.getBoundingClientRect();
      return { clientX: rect.left + point[0], clientY: rect.top + point[1] };
    }

    zoomBy(factor) {
      this.touchInteraction(!this.anim);
      this.notifyViewChange();
      this.zoomTarget = clamp(this.zoomTarget * factor, MIN_ZOOM, MAX_ZOOM);
      if (prefersReducedMotion()) this.zoom = this.zoomTarget;
      this.quality = "fast";
      this.needsRender = true;
      this.requestFrame();
      this.scheduleSettle();
    }

    resetView(animate = true) {
      this.notifyViewChange();
      // Starting a round or switching modes must also cancel a fly-to or a
      // flick that is still moving. Otherwise the old motion overwrites the
      // reset on the next animation frame.
      this.anim = null;
      this.inertia = null;
      this.zoom = 1;
      this.zoomTarget = 1;
      if (!animate) {
        window.clearTimeout(this.idleTimer);
        window.clearTimeout(this.settleTimer);
        this.idleTimer = null;
        this.settleTimer = null;
        this.rotation = [-INITIAL_CENTER[0], -INITIAL_CENTER[1]];
        this.quality = "full";
        this.needsRender = true;
        this.requestFrame();
        this.scheduleIdle();
        return;
      }
      this.flyTo(INITIAL_CENTER, { zoom: 1, duration: 700 });
    }

    modalOpen() {
      return Boolean(document.querySelector("dialog[open]"));
    }

    isMoving() {
      return Boolean(this.anim || this.inertia || this.drag || this.pinch || this.zoomSettling());
    }

    zoomSettling() {
      return !this.anim && Math.abs(this.zoomTarget - this.zoom) > 0.0008;
    }

    shouldIdleSpin(now) {
      return Boolean(
        this.settings.spin &&
          !this.reducedMotion &&
          !this.isMoving() &&
          !this.hoveredId &&
          !this.selectedId &&
          !this.modalOpen() &&
          this.onScreen &&
          document.visibilityState === "visible" &&
          now - this.lastInteraction >= IDLE_DELAY
      );
    }

    requestFrame() {
      if (!this.running || this.frameId != null) return;
      this.frameId = requestAnimationFrame(this.loop);
    }

    cancelFrame() {
      if (this.frameId != null) cancelAnimationFrame(this.frameId);
      this.frameId = null;
    }

    wake() {
      if (!this.running || document.visibilityState === "hidden") return;
      if (this.anim || this.inertia || this.zoomSettling() || this.needsRender) this.requestFrame();
      this.scheduleIdle();
    }

    scheduleIdle() {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
      if (
        !this.running ||
        !this.settings.spin ||
        this.reducedMotion ||
        !this.onScreen ||
        document.visibilityState === "hidden" ||
        this.modalOpen() ||
        this.hoveredId ||
        this.isMoving()
      ) {
        return;
      }
      const remaining = IDLE_DELAY - (performance.now() - this.lastInteraction);
      this.idleTimer = window.setTimeout(
        () => {
          this.idleTimer = null;
          this.requestFrame();
        },
        Math.max(0, remaining) + 30
      );
    }

    scheduleSettle() {
      window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => {
        this.settleTimer = null;
        if (!this.running || this.isMoving() || this.shouldIdleSpin(performance.now())) return;
        if (this.quality !== "full") {
          this.quality = "full";
          this.needsRender = true;
          this.requestFrame();
        }
      }, SETTLE_MS);
    }

    loop(now) {
      this.frameId = null;
      if (!this.running) return;
      let active = false;
      const frameDelta = this.lastFrameAt ? Math.min(24, now - this.lastFrameAt) : 16.7;
      this.lastFrameAt = now;
      let zooming = false;

      // Wheel and button zooms ease toward a target instead of jumping a fixed
      // step per event. The exponential easing is frame-rate independent and
      // keeps rapid trackpad events smooth.
      if (!this.anim && this.zoomSettling()) {
        const alpha = 1 - Math.exp(-frameDelta / 70);
        this.zoom += (this.zoomTarget - this.zoom) * alpha;
        if (Math.abs(this.zoomTarget - this.zoom) <= 0.0008) this.zoom = this.zoomTarget;
        this.quality = "fast";
        this.render();
        this.needsRender = false;
        active = true;
        zooming = true;
        if (!this.zoomSettling()) this.scheduleSettle();
      }

      if (this.anim) {
        const t = clamp((now - this.anim.startedAt) / this.anim.duration, 0, 1);
        const eased = easeInOutCubic(t);
        this.rotation = [
          this.anim.fromRot[0] + (this.anim.toRot[0] - this.anim.fromRot[0]) * eased,
          this.anim.fromRot[1] + (this.anim.toRot[1] - this.anim.fromRot[1]) * eased,
        ];
        this.zoom = this.anim.fromZoom + (this.anim.toZoom - this.anim.fromZoom) * eased;
        this.quality = "fast";
        this.render();
        this.needsRender = false;
        active = true;
        if (t >= 1) {
          const onArrive = this.anim.onArrive;
          this.zoomTarget = this.anim.toZoom;
          this.anim = null;
          this.scheduleSettle();
          if (onArrive) onArrive();
        }
      } else if (this.inertia) {
        const speed = Math.hypot(this.inertia.vx, this.inertia.vy);
        if (speed < 0.05) {
          this.inertia = null;
          this.scheduleSettle();
        } else {
          this.rotation[0] += this.inertia.vx * 0.18;
          this.rotation[1] = clamp(this.rotation[1] - this.inertia.vy * 0.18, -85, 85);
          this.inertia.vx *= 0.93;
          this.inertia.vy *= 0.93;
          this.quality = "fast";
          this.render();
          this.needsRender = false;
          active = true;
        }
      }

      if (!this.anim && !this.inertia && !zooming && this.shouldIdleSpin(now)) {
        if (!this.lastIdleRender) {
          this.lastIdleRender = now;
          this.lastIdleTime = now;
        }
        if (now - this.lastIdleRender >= IDLE_FRAME_MS - 1) {
          const delta = Math.min(0.2, (now - this.lastIdleTime) / 1000);
          this.lastIdleTime = now;
          this.rotation[0] += IDLE_SPIN_DEG_PER_SEC * delta;
          this.quality = "fast";
          this.render();
          this.needsRender = false;
          this.lastIdleRender = now;
        }
        active = true;
      } else if (!this.anim && !this.inertia && !zooming && this.needsRender) {
        this.render();
        this.needsRender = false;
      }

      if (active) this.requestFrame();
      else {
        this.scheduleIdle();
        this.scheduleSettle();
      }
    }

    setHovered(id) {
      const nextId = id && core.countryById(id) ? id : null;
      if (nextId === this.hoveredId) return;
      this.hoveredId = nextId;
      this.stage.classList.toggle(
        "is-inspectable",
        Boolean(nextId && this.options.isSelectable && this.options.isSelectable(nextId))
      );
      this.updateHover();
    }

    setSelected(id) {
      const nextId = id && core.countryById(id) ? id : null;
      if (nextId === this.selectedId) return;
      this.selectedId = nextId;
      this.updateHover();
      this.scheduleIdle();
    }

    notifyViewChange() {
      if (this.selectedId && this.options.onViewChange) this.options.onViewChange();
    }

    refresh() {
      if (this.hoveredId) {
        this.stage.classList.toggle(
          "is-inspectable",
          Boolean(this.options.isSelectable && this.options.isSelectable(this.hoveredId))
        );
      }
      this.needsRender = true;
      this.requestFrame();
      this.scheduleIdle();
      this.scheduleSettle();
    }

    destroy() {
      this.running = false;
      this.cancelFrame();
      window.clearTimeout(this.idleTimer);
      window.clearTimeout(this.settleTimer);
      this.resizeObserver.disconnect();
      this.intersectionObserver.disconnect();
      this.canvas.removeEventListener("pointerdown", this.onPointerDown);
      this.canvas.removeEventListener("pointermove", this.onPointerMove);
      this.canvas.removeEventListener("pointerup", this.onPointerUp);
      this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
      this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
      this.canvas.removeEventListener("wheel", this.onWheel);
      window.removeEventListener("resize", this.onWindowResize);
    }
  }

  /* ==========================================================================
     Confetti
     ========================================================================== */

  const confetti = (function () {
    let canvas = null;
    let ctx = null;
    let particles = [];
    let frame = null;
    let last = 0;

    function resize() {
      if (!canvas) return;
      // Confetti is soft-edged and brief; 1.5x keeps it crisp enough while
      // avoiding a second full-resolution canvas during the win transition.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function tick(now) {
      if (!canvas) return;
      const delta = Math.min(34, now - last || 16);
      last = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const alive = [];
      for (const particle of particles) {
        particle.vy += 0.0009 * delta;
        particle.vx *= 0.999;
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        particle.rotation += particle.vr * delta;
        particle.life -= delta;
        if (particle.life <= 0 || particle.y > window.innerHeight + 40) continue;
        alive.push(particle);
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation);
        ctx.globalAlpha = Math.min(1, particle.life / 700);
        ctx.fillStyle = particle.color;
        if (particle.round) {
          ctx.beginPath();
          ctx.arc(0, 0, particle.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.66);
        }
        ctx.restore();
      }
      particles = alive;
      if (alive.length > 0) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = null;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    }

    function burst() {
      if (prefersReducedMotion()) return;
      canvas = document.getElementById("confetti-canvas");
      if (!canvas) return;
      ctx = canvas.getContext("2d");
      resize();
      if (!canvas.dataset.bound) {
        canvas.dataset.bound = "1";
        window.addEventListener("resize", resize);
      }
      const colors = ["#0d6b5d", "#c2571c", "#e0b25c", "#5ddb92", "#8bf0d8", "#b42318", "#fffcf7"];
      const count = window.innerWidth < 640 ? 90 : 160;
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const speed = 0.22 + Math.random() * 0.62;
        particles.push({
          x: window.innerWidth * (0.25 + Math.random() * 0.5),
          y: window.innerHeight * (0.28 + Math.random() * 0.18),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 8,
          color: colors[Math.floor(Math.random() * colors.length)],
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.02,
          life: 1900 + Math.random() * 1400,
          round: Math.random() > 0.7,
        });
      }
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    return {
      burst,
      get particleCount() {
        return particles.length;
      },
    };
  })();

  GH.Globe = Globe;
  GH.confetti = confetti;
})();
