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
  const MAX_ZOOM = 4.6;
  const INITIAL_CENTER = [12, 18];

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
      this.zoom = 1;
      this.rotation = [-INITIAL_CENTER[0], -INITIAL_CENTER[1]];
      this.baseRadius = 200;

      this.projection = d3.geoOrthographic().clipAngle(90).precision(0.35);
      this.path = d3.geoPath(this.projection, this.ctx);

      this.pickCanvas = document.createElement("canvas");
      this.pickCtx = this.pickCanvas.getContext("2d", { willReadFrequently: true });
      this.pickPath = d3.geoPath(this.projection, this.pickCtx);
      this.pickDirty = true;

      this.features = new Map();
      for (const country of core.COUNTRIES) {
        const geometry = core.DATA.geometry[country.id];
        if (geometry) this.features.set(country.id, { type: "MultiPolygon", coordinates: geometry });
      }
      this.territories = (core.DATA.territories || []).map((territory) => ({
        type: "MultiPolygon",
        coordinates: territory.polygons,
      }));

      this.graticule = d3.geoGraticule10();
      this.sphere = { type: "Sphere" };

      this.pointers = new Map();
      this.drag = null;
      this.pinch = null;
      this.inertia = null;
      this.anim = null;
      this.hoveredId = null;
      this.lastInteraction = performance.now();
      this.lastFrame = performance.now();
      this.running = true;
      this.isVisible = true;
      this.motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
      this.reducedMotion = Boolean(this.motionQuery && this.motionQuery.matches);
      this.stage.classList.add("is-ready");

      this.bindEvents();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.stage);
      this.resize();
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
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
          oceanInner: "#eefaff",
          oceanMid: "#d2ebf9",
          oceanOuter: "#8ac7e3",
          atmosphere: "rgba(14, 165, 233, 0.18)",
          land: "#b2cad9",
          landStroke: "#6f90a7",
          territory: "#c6d5df",
          territoryStroke: "#9eb4c2",
          graticule: "rgba(2, 132, 199, 0.13)",
          hover: "#0891b2",
          answer: "#15803d",
          answerGlow: "rgba(21, 128, 61, 0.55)",
        };
      }
      return {
        oceanInner: "#123a5c",
        oceanMid: "#0a2540",
        oceanOuter: "#04101e",
        atmosphere: "rgba(34, 211, 238, 0.22)",
        land: "#1c3b56",
        landStroke: "#0b1d2e",
        territory: "#263b4d",
        territoryStroke: "#1a2c3b",
        graticule: "rgba(148, 197, 235, 0.1)",
        hover: "#67e8f9",
        answer: "#4ade80",
        answerGlow: "rgba(74, 222, 128, 0.65)",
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
      for (const target of [this.canvas, this.pickCanvas]) {
        target.width = Math.round(width * dpr);
        target.height = Math.round(height * dpr);
      }
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.baseRadius = Math.min(width, height) * 0.44;
      this.projection.translate([width / 2, height / 2]);
      this.pickDirty = true;
      this.render();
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

    render() {
      if (!this.width || !this.height) return;
      const ctx = this.ctx;
      const dpr = this.dpr;
      const width = this.width;
      const height = this.height;
      const colors = this.colors;
      const settings = this.settings;
      const cx = width / 2;
      const cy = height / 2;
      const radius = this.radius;

      this.updateProjection();

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // Atmosphere
      const atmosphere = ctx.createRadialGradient(cx, cy, radius * 0.94, cx, cy, radius * 1.11);
      atmosphere.addColorStop(0, colors.atmosphere);
      atmosphere.addColorStop(0.62, colors.atmosphere);
      atmosphere.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = atmosphere;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.12, 0, Math.PI * 2);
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
      ctx.fillStyle = colors.territory;
      ctx.strokeStyle = colors.territoryStroke;
      ctx.lineWidth = 0.55;
      for (const territory of this.territories) {
        ctx.beginPath();
        this.path(territory);
        ctx.fill();
        ctx.stroke();
      }

      // Playable countries
      const answerId = this.options.getAnswerId ? this.options.getAnswerId() : null;
      const guesses = this.options.getGuesses ? this.options.getGuesses() : null;
      const hoveredId = this.hoveredId;

      for (const country of core.COUNTRIES) {
        const feature = this.features.get(country.id);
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
        const feature = this.features.get(answerId);
        if (feature) {
          ctx.save();
          ctx.beginPath();
          this.path(feature);
          ctx.fillStyle = colors.answer;
          ctx.shadowColor = colors.answerGlow;
          ctx.shadowBlur = 16;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = this.theme === "light" ? "#166534" : "#bbf7d0";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Hover outline: a crisp border only, with no fill or glow.
      if (hoveredId && hoveredId !== answerId) {
        const feature = this.features.get(hoveredId);
        if (feature) {
          ctx.save();
          ctx.beginPath();
          this.path(feature);
          ctx.strokeStyle = colors.hover;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Solution arcs
      if (answerId && settings.arcs) {
        this.drawArcs(answerId, guesses);
      }

      this.updatePin(answerId);
      this.pickDirty = true;
    }

    drawArcs(answerId, guesses) {
      if (!guesses || guesses.size === 0) return;
      const answer = core.countryById(answerId);
      if (!answer) return;
      const ctx = this.ctx;
      const settings = this.settings;

      ctx.save();
      ctx.globalCompositeOperation = this.theme === "light" ? "source-over" : "lighter";
      for (const [id, guess] of guesses) {
        if (id === answerId) continue;
        const country = core.countryById(id);
        if (!country) continue;
        const interpolate = d3.geoInterpolate(country.label, answer.label);
        const coordinates = [];
        const steps = 44;
        for (let i = 0; i <= steps; i += 1) coordinates.push(interpolate(i / steps));
        const color = core.heatColor(guess.km, settings.colorblind);
        ctx.beginPath();
        this.path({ type: "LineString", coordinates });
        if (this.theme === "light") {
          // A soft casing keeps pale heat colours readable over the pale globe.
          ctx.globalAlpha = 0.8;
          ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
          ctx.lineWidth = 3.4;
          ctx.shadowBlur = 0;
          ctx.stroke();
        }
        ctx.globalAlpha = this.theme === "light" ? 0.85 : 0.7;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = this.theme === "light" ? 0 : 7;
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
      const dpr = this.dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);

      for (const country of core.COUNTRIES) {
        const feature = this.features.get(country.id);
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

      const dpr = this.dpr;
      const centerX = Math.round(x * dpr);
      const centerY = Math.round(y * dpr);
      // Read a small neighbourhood and rank the fully covered countries.
      // Antialiased coast/border pixels can decode as an unrelated index, so
      // each candidate is verified against the actual country geometry before
      // it is allowed to drive the hover highlight.
      const radius = Math.max(1, Math.round(dpr));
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

      this.canvas.addEventListener("pointerdown", this.onPointerDown);
      this.canvas.addEventListener("pointermove", this.onPointerMove);
      this.canvas.addEventListener("pointerup", this.onPointerUp);
      this.canvas.addEventListener("pointercancel", this.onPointerCancel);
      this.canvas.addEventListener("pointerleave", this.onPointerLeave);
      this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
      this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
      document.addEventListener("visibilitychange", () => {
        this.lastInteraction = performance.now();
      });
      if (this.motionQuery) {
        const onChange = (event) => {
          this.reducedMotion = event.matches;
        };
        if (this.motionQuery.addEventListener) this.motionQuery.addEventListener("change", onChange);
        else if (this.motionQuery.addListener) this.motionQuery.addListener(onChange);
      }
    }

    touchInteraction() {
      this.lastInteraction = performance.now();
      this.anim = null;
      this.inertia = null;
    }

    onPointerDown(event) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      this.touchInteraction();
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
          this.hoveredId = null;
          this.render();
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
          this.hoveredId = null;
          this.render();
          return;
        }
      }

      if (this.drag) return;
      this.hoverAt(event);
    }

    onPointerUp(event) {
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

      // The globe is explore-only: dragging spins it, but a click never picks
      // a country. Guesses are made exclusively by typing a country name.
      if (this.drag && this.pointers.size === 0) {
        const drag = this.drag;
        this.drag = null;
        this.stage.classList.remove("is-dragging");
        this.lastInteraction = performance.now();
        if (Math.abs(drag.vx) > 0.4 || Math.abs(drag.vy) > 0.4) {
          this.inertia = { vx: drag.vx, vy: drag.vy };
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
    }

    onPointerCancel(event) {
      this.pointers.delete(event.pointerId);
      this.drag = null;
      this.pinch = null;
      this.stage.classList.remove("is-dragging", "is-pinching");
    }

    onPointerLeave() {
      if (!this.drag) {
        this.hoveredId = null;
        this.render();
      }
    }

    onWheel(event) {
      event.preventDefault();
      this.touchInteraction();
      this.hoveredId = null;
      const factor = Math.exp(-event.deltaY * 0.00125);
      this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      this.render();
    }

    hoverAt(event) {
      // Do not chase a highlight while a fly-to animation is moving the map.
      if (this.anim) {
        if (this.hoveredId) {
          this.hoveredId = null;
          this.render();
        }
        return;
      }
      const country = this.pickAt(event.clientX, event.clientY);
      if (!country) {
        if (this.hoveredId) {
          this.hoveredId = null;
          this.render();
        }
        return;
      }
      if (country.id !== this.hoveredId) {
        this.hoveredId = country.id;
        this.render();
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

      if (prefersReducedMotion() || duration <= 0) {
        this.rotation = targetRotation;
        this.zoom = targetZoom;
        this.render();
        return;
      }

      this.anim = {
        fromRot: this.rotation.slice(),
        toRot: targetRotation,
        fromZoom: this.zoom,
        toZoom: targetZoom,
        startedAt: performance.now(),
        duration,
      };
      this.inertia = null;
      this.hoveredId = null;
    }

    focusCountry(id, options = {}) {
      const country = core.countryById(id);
      if (!country) return;
      const zoom = options.zoom || (country.tiny ? 2.8 : 1.7);
      this.flyTo(country.label, { zoom, duration: options.duration == null ? 900 : options.duration });
    }

    zoomBy(factor) {
      this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      this.lastInteraction = performance.now();
      this.render();
    }

    resetView(animate = true) {
      this.zoom = 1;
      if (!animate) {
        this.rotation = [-INITIAL_CENTER[0], -INITIAL_CENTER[1]];
        this.render();
        return;
      }
      this.flyTo(INITIAL_CENTER, { zoom: 1, duration: 700 });
    }

    step(now) {
      let changed = false;

      if (this.anim) {
        const t = clamp((now - this.anim.startedAt) / this.anim.duration, 0, 1);
        const eased = easeInOutCubic(t);
        this.rotation = [
          this.anim.fromRot[0] + (this.anim.toRot[0] - this.anim.fromRot[0]) * eased,
          this.anim.fromRot[1] + (this.anim.toRot[1] - this.anim.fromRot[1]) * eased,
        ];
        this.zoom = this.anim.fromZoom + (this.anim.toZoom - this.anim.fromZoom) * eased;
        if (t >= 1) this.anim = null;
        changed = true;
      } else if (this.inertia) {
        const speed = Math.hypot(this.inertia.vx, this.inertia.vy);
        if (speed < 0.05) {
          this.inertia = null;
        } else {
          this.rotation[0] += this.inertia.vx * 0.18;
          this.rotation[1] = clamp(this.rotation[1] - this.inertia.vy * 0.18, -85, 85);
          this.inertia.vx *= 0.93;
          this.inertia.vy *= 0.93;
          changed = true;
        }
      }

      const settings = this.settings;
      const idle = now - this.lastInteraction > 4200;
      const modalOpen = Boolean(document.querySelector("dialog[open]"));
      const hovering = Boolean(this.hoveredId);
      if (
        settings.spin &&
        !this.reducedMotion &&
        !this.anim &&
        !this.inertia &&
        !this.drag &&
        !this.pinch &&
        !hovering &&
        !modalOpen &&
        idle &&
        document.visibilityState === "visible"
      ) {
        this.rotation[0] += 0.035;
        changed = true;
      }

      if (changed) this.render();
    }

    loop(now) {
      if (!this.running) return;
      this.step(now);
      requestAnimationFrame(this.loop);
    }

    setHovered(id) {
      this.hoveredId = id;
      this.render();
    }

    refresh() {
      this.pickDirty = true;
      this.render();
    }

    destroy() {
      this.running = false;
      this.resizeObserver.disconnect();
      this.canvas.removeEventListener("pointerdown", this.onPointerDown);
      this.canvas.removeEventListener("pointermove", this.onPointerMove);
      this.canvas.removeEventListener("pointerup", this.onPointerUp);
      this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
      this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
      this.canvas.removeEventListener("wheel", this.onWheel);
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function tick(now) {
      if (!canvas) return;
      const delta = Math.min(34, now - last || 16);
      last = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = 0;
      for (const particle of particles) {
        particle.vy += 0.0009 * delta;
        particle.vx *= 0.999;
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        particle.rotation += particle.vr * delta;
        particle.life -= delta;
        if (particle.life <= 0 || particle.y > window.innerHeight + 40) continue;
        alive += 1;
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
      if (alive > 0) {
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
      const colors = ["#22d3ee", "#fbbf24", "#4ade80", "#fb7185", "#a78bfa", "#f97316", "#f8fafc"];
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

    return { burst };
  })();

  GH.Globe = Globe;
  GH.confetti = confetti;
})();
