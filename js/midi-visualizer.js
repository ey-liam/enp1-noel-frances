import { isAndroidDevice, isIOSDevice } from "./engine.js?v=40";
import { formatLatinNote } from "./midi-guide.js?v=40";

export const LEAD_WHITE_THEME = {
  isLead: true,
  fill: "#e8f4ff",
  fillBright: "#ffffff",
  glow: "#ffffff",
  soft: "rgba(232, 244, 255, 0.30)",
  upcomingFill: "rgba(242, 249, 255, 0.84)",
  stroke: "rgba(255, 255, 255, 0.98)",
  text: "#071933",
  dotBg: "#ffffff",
  dotGlow: "#dbeafe",
  rgb: "236, 246, 255",
};

export const VOICE_PALETTE = [
  {
    fill: "#38bdf8",
    fillBright: "#bae6fd",
    glow: "#7dd3fc",
    soft: "rgba(56, 189, 248, 0.30)",
    upcomingFill: "rgba(56, 189, 248, 0.56)",
    stroke: "rgba(186, 230, 253, 0.96)",
    text: "#f4fbff",
    dotBg: "#38bdf8",
    dotGlow: "#7dd3fc",
    rgb: "56, 189, 248",
  },
  {
    fill: "#2563eb",
    fillBright: "#60a5fa",
    glow: "#93c5fd",
    soft: "rgba(37, 99, 235, 0.30)",
    upcomingFill: "rgba(37, 99, 235, 0.60)",
    stroke: "rgba(147, 197, 253, 0.95)",
    text: "#f4fbff",
    dotBg: "#2563eb",
    dotGlow: "#93c5fd",
    rgb: "37, 99, 235",
  },
  {
    fill: "#0284c7",
    fillBright: "#38bdf8",
    glow: "#bae6fd",
    soft: "rgba(2, 132, 199, 0.30)",
    upcomingFill: "rgba(2, 132, 199, 0.58)",
    stroke: "rgba(186, 230, 253, 0.92)",
    text: "#f4fbff",
    dotBg: "#0284c7",
    dotGlow: "#7dd3fc",
    rgb: "2, 132, 199",
  },
  {
    fill: "#60a5fa",
    fillBright: "#dbeafe",
    glow: "#eff6ff",
    soft: "rgba(96, 165, 250, 0.30)",
    upcomingFill: "rgba(96, 165, 250, 0.56)",
    stroke: "rgba(219, 234, 254, 0.94)",
    text: "#071933",
    dotBg: "#60a5fa",
    dotGlow: "#bae6fd",
    rgb: "96, 165, 250",
  },
];

export function isLeadVoice(voice, idx = 0) {
  return voice?.role === "lead" || voice?.key === "lead" || (idx === 0 && voice?.role !== "harmony");
}

function rgbDist(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function resolveVoiceTheme(voice, idx, usedRgbs = []) {
  if (isLeadVoice(voice, idx) && !usedRgbs._leadTaken) {
    usedRgbs._leadTaken = true;
    usedRgbs.push([236, 246, 255]);
    return LEAD_WHITE_THEME;
  }

  const harmBase = Math.max(0, idx - (usedRgbs._leadTaken ? 1 : 0));
  for (let offset = 0; offset < VOICE_PALETTE.length; offset += 1) {
    const cand = VOICE_PALETTE[(harmBase + offset) % VOICE_PALETTE.length];
    const candRgb = cand.rgb.split(",").map((s) => parseInt(s.trim(), 10));
    if (usedRgbs.every((prev) => rgbDist(candRgb, prev) >= 48)) {
      usedRgbs.push(candRgb);
      return cand;
    }
  }
  const fallback = VOICE_PALETTE[harmBase % VOICE_PALETTE.length];
  usedRgbs.push(fallback.rgb.split(",").map((s) => parseInt(s.trim(), 10)));
  return fallback;
}

export function getVoiceDotColor(voice, idx = 0) {
  if (isLeadVoice(voice, idx)) return LEAD_WHITE_THEME.dotBg;
  return VOICE_PALETTE[Math.max(0, idx - 1) % VOICE_PALETTE.length].dotBg;
}

function escapeText(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtShortClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, rr);
  } else {
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
  }
  ctx.closePath();
}

export class MidiRollVisualizer {
  constructor({
    canvas,
    legendEl = null,
    cueEl = null,
    compact = false,
    getVoiceGain = null,
    onToggleVoice = null,
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.legendEl = legendEl;
    this.cueEl = cueEl;
    this.compact = compact;
    this.getVoiceGain = getVoiceGain;
    this.onToggleVoice = onToggleVoice;

    this.data = null;
    this.voices = [];
    this.songMinPitch = 57;
    this.songMaxPitch = 80;
    this.camMin = 54;
    this.camMax = 83;
    this.camReady = false;

    this.cssWidth = 0;
    this.cssHeight = 0;
    this.dpr = 1;

    this.particles = [];
    this.ripples = [];
    this.activeNoteKeys = new Set();
    this.prevPos = null;
    this.lastRenderMs = 0;
    this.lastSustainEmitMs = 0;
    this.lastDrawSig = "";
    this.lastCueSig = "";
    this.lastPillSig = "";
    this.ambientStars = this.buildAmbientStars(18);

    this.reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    this.resizeObs = null;
    this.onWinResize = () => {
      this.ensureSize();
      this.forceRedraw();
    };
    if (typeof ResizeObserver === "function" && this.canvas) {
      this.resizeObs = new ResizeObserver(() => {
        if (this.ensureSize()) this.forceRedraw();
      });
      this.resizeObs.observe(this.canvas.parentElement || this.canvas);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", this.onWinResize, { passive: true });
    }
  }

  buildAmbientStars(count) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        nx: ((i * 73 + 19) % 100) / 100,
        ny: ((i * 41 + 11) % 100) / 100,
        r: 0.7 + ((i * 17) % 10) * 0.08,
        phase: i * 0.9,
      });
    }
    return out;
  }

  forceRedraw() {
    this.lastDrawSig = "";
  }

  hasActiveParticles() {
    return this.particles.length > 0 || this.ripples.length > 0;
  }

  clear() {
    this.particles = [];
    this.ripples = [];
    this.activeNoteKeys.clear();
    this.prevPos = null;
    this.lastDrawSig = "";
  }

  destroy() {
    this.clear();
    if (this.resizeObs) {
      this.resizeObs.disconnect();
      this.resizeObs = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.onWinResize);
    }
  }

  ensureSize() {
    if (!this.canvas) return false;
    const host = this.canvas.parentElement || this.canvas;
    const rect = host.getBoundingClientRect();
    const w = Math.max(0, Math.round(rect.width));
    const h = Math.max(0, Math.round(rect.height));
    const maxDpr = isAndroidDevice
      ? 1
      : isIOSDevice
        ? 1.5
        : (this.compact || w <= 460 ? 1.5 : 2);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    if (w < 80 || h < 24) return false;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (
      w === this.cssWidth &&
      h === this.cssHeight &&
      dpr === this.dpr &&
      this.canvas.width === targetW &&
      this.canvas.height === targetH
    ) {
      return false;
    }
    this.cssWidth = w;
    this.cssHeight = h;
    this.dpr = dpr;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    return true;
  }

  setData(midiData) {
    const nextSig = midiData
      ? `${midiData.id || ""}|${(midiData.voices || []).map((v) => `${v.key}:${v.notes?.length || 0}`).join(",")}`
      : "";
    if (nextSig === this._dataSig) return;
    this._dataSig = nextSig;
    this.data = midiData || null;
    this.clear();
    this.camReady = false;
    this.lastCueSig = "";
    this.lastPillSig = "";

    const usedRgbs = [];
    let minP = 127;
    let maxP = 0;
    const voices = (midiData?.voices || []).map((v, idx) => {
      const notes = Array.isArray(v.notes) ? v.notes : [];
      for (let i = 0; i < notes.length; i += 1) {
        const p = notes[i][2];
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
      return {
        key: v.key,
        label: v.label || v.short || `Voz ${idx + 1}`,
        short: v.short || v.label || `Voz ${idx + 1}`,
        role: v.role || "lead",
        theme: resolveVoiceTheme(v, idx, usedRgbs),
        notes,
      };
    });

    this.voices = voices;
    if (minP <= maxP) {
      this.songMinPitch = minP;
      this.songMaxPitch = maxP;
    } else {
      this.songMinPitch = 58;
      this.songMaxPitch = 78;
    }

    this.renderLegend();
  }

  renderLegend() {
    if (!this.legendEl) return;
    this.legendEl.innerHTML = "";
    for (const v of this.voices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "midi-vis-pill";
      btn.dataset.vkey = v.key;
      btn.style.setProperty("--v-color", v.theme.fill);
      btn.style.setProperty("--v-glow", v.theme.glow);
      btn.style.setProperty("--v-rgb", v.theme.rgb);
      btn.title = `Activar o silenciar ${v.label}`;
      btn.innerHTML = `
        <span class="midi-vis-dot${v.theme.isLead ? " is-lead-white" : ""}" style="background:${v.theme.dotBg || v.theme.fill};color:${v.theme.dotGlow || v.theme.glow}"></span>
        <span class="midi-vis-lbl">${escapeText(v.label)}</span>
      `;
      if (typeof this.onToggleVoice === "function") {
        btn.addEventListener("click", () => {
          this.onToggleVoice(v.key);
          this.forceRedraw();
        });
      }
      this.legendEl.appendChild(btn);
    }
  }

  findVisibleStart(notes, minTime) {
    let lo = 0;
    let hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const n = notes[mid];
      if (n[0] + n[1] < minTime) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  voiceGainFor(voiceKey) {
    if (typeof this.getVoiceGain !== "function") return 1.0;
    const g = this.getVoiceGain(voiceKey);
    return Number.isFinite(g) ? Math.max(0, g) : 1.0;
  }

  spawnOnsetEffects(x, y, theme) {
    this.ripples.push({
      x,
      y,
      r: 4,
      maxR: this.compact ? 22 : 28,
      life: 0,
      maxLife: 0.42,
      rgb: theme.rgb,
      glow: theme.glow,
    });
    if (this.reducedMotion) return;
    const maxPts = isAndroidDevice ? 10 : (this.compact || this.cssWidth <= 460 ? 24 : 44);
    const count = isAndroidDevice ? (this.compact ? 2 : 3) : (this.compact ? 4 : 6);
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= maxPts) this.particles.shift();
      const ang = -Math.PI * 0.42 + (i / Math.max(1, count - 1)) * Math.PI * 0.84;
      const side = i % 2 === 0 ? -1 : 1;
      const spd = 22 + (i % 3) * 16;
      this.particles.push({
        x: x + side * 1.5,
        y: y + (Math.random() - 0.5) * 4,
        vx: -14 - Math.random() * 24 + Math.cos(ang) * spd * 0.35,
        vy: Math.sin(ang) * spd - 6,
        r: 1.5 + Math.random() * 1.6,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.24,
        glow: theme.glow,
        rgb: theme.rgb,
      });
    }
  }

  spawnSustainEmber(x, y, theme) {
    const maxPts = isAndroidDevice ? 10 : (this.compact || this.cssWidth <= 460 ? 24 : 44);
    if (this.reducedMotion || this.particles.length >= maxPts) return;
    this.particles.push({
      x: x - 1,
      y: y + (Math.random() - 0.5) * 6,
      vx: -34 - Math.random() * 26,
      vy: (Math.random() - 0.5) * 18 - 4,
      r: 1.2 + Math.random() * 1.4,
      life: 0,
      maxLife: 0.42 + Math.random() * 0.22,
      glow: theme.glow,
      rgb: theme.rgb,
    });
  }

  stepEffects(dtSec) {
    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const rp = this.ripples[i];
      rp.life += dtSec;
      if (rp.life >= rp.maxLife) {
        this.ripples.splice(i, 1);
      } else {
        const t = rp.life / rp.maxLife;
        rp.r = 4 + (rp.maxR - 4) * (1 - Math.pow(1 - t, 2));
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.life += dtSec;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
      } else {
        pt.x += pt.vx * dtSec;
        pt.y += pt.vy * dtSec;
        pt.vy -= 10 * dtSec;
      }
    }
  }

  updateCamera(posSec, lookAhead, dtSec, instant = false) {
    const winStart = posSec - 0.6;
    const winEnd = posSec + lookAhead + 0.9;
    let minP = 127;
    let maxP = 0;
    let found = false;

    for (const v of this.voices) {
      const notes = v.notes;
      let idx = this.findVisibleStart(notes, winStart);
      while (idx < notes.length) {
        const n = notes[idx];
        if (n[0] > winEnd) break;
        const p = n[2];
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
        found = true;
        idx += 1;
      }
    }

    if (!found) {
      minP = this.songMinPitch;
      maxP = this.songMaxPitch;
    }
    let tMin = minP - 3.0;
    let tMax = maxP + 3.0;
    const minSpan = this.compact ? 12 : 14;
    if (tMax - tMin < minSpan) {
      const mid = (tMin + tMax) * 0.5;
      tMin = mid - minSpan * 0.5;
      tMax = mid + minSpan * 0.5;
    }
    tMin = Math.max(this.songMinPitch - 4, tMin);
    tMax = Math.min(this.songMaxPitch + 4, tMax);
    if (tMax - tMin < minSpan) {
      const mid = (tMin + tMax) * 0.5;
      tMin = mid - minSpan * 0.5;
      tMax = mid + minSpan * 0.5;
    }

    if (!this.camReady || instant) {
      this.camMin = tMin;
      this.camMax = tMax;
      this.camReady = true;
      return;
    }
    const alpha = 1 - Math.exp(-Math.max(0.016, dtSec) * 6.0);
    this.camMin += (tMin - this.camMin) * alpha;
    this.camMax += (tMax - this.camMax) * alpha;
  }

  syncCueAndLegend(posSec) {
    const singing = [];
    let nextVoice = null;
    let nextStart = Infinity;
    const pillStates = [];

    for (const v of this.voices) {
      const gain = this.voiceGainFor(v.key);
      if (gain <= 0) {
        pillStates.push("muted");
        continue;
      }
      const notes = v.notes;
      let idx = this.findVisibleStart(notes, posSec);
      let activeNote = null;
      let voiceNextStart = Infinity;

      for (let k = idx; k < notes.length; k += 1) {
        const n = notes[k];
        if (n[0] > posSec) {
          voiceNextStart = n[0];
          break;
        }
        if (n[0] + n[1] >= posSec) {
          activeNote = n;
          break;
        }
      }

      if (activeNote) {
        singing.push({ voice: v, noteName: formatLatinNote(activeNote[2]) });
        pillStates.push("singing");
      } else {
        if (voiceNextStart < nextStart) {
          nextStart = voiceNextStart;
          nextVoice = v;
        }
        if (voiceNextStart - posSec <= 1.5) {
          pillStates.push("upcoming");
        } else {
          pillStates.push("idle");
        }
      }
    }

    const pillSig = `${this._dataSig}|${pillStates.join(",")}`;
    if (this.legendEl && pillSig !== this.lastPillSig) {
      this.lastPillSig = pillSig;
      const btns = this.legendEl.querySelectorAll(".midi-vis-pill");
      btns.forEach((btn, i) => {
        const st = pillStates[i] || "idle";
        btn.classList.toggle("is-singing", st === "singing");
        btn.classList.toggle("is-upcoming", st === "upcoming");
        btn.classList.toggle("is-muted", st === "muted");
        btn.setAttribute("aria-pressed", st === "muted" ? "false" : "true");
      });
    }

    if (!this.cueEl) return;
    let cueMode = "idle";
    let cueHtml = "";
    let cueKey = "";

    if (singing.length === 1) {
      const s = singing[0];
      cueMode = "singing";
      cueKey = `s1|${s.voice.key}|${s.noteName}`;
      cueHtml = `<span class="midi-cue-dot${s.voice.theme.isLead ? " is-lead-white" : ""}" style="background:${s.voice.theme.dotBg || s.voice.theme.fill};color:${s.voice.theme.dotGlow || s.voice.theme.glow}"></span><span>Canta: <strong>${escapeText(s.voice.label)}</strong> · ${escapeText(s.noteName)}</span>`;
    } else if (singing.length > 1) {
      cueMode = "singing";
      const dots = singing
        .map((s) => `<span class="midi-cue-dot${s.voice.theme.isLead ? " is-lead-white" : ""}" style="background:${s.voice.theme.dotBg || s.voice.theme.fill};color:${s.voice.theme.dotGlow || s.voice.theme.glow}"></span>`)
        .join("");
      const names = singing.map((s) => `<strong>${escapeText(s.voice.short)}</strong>`).join(" + ");
      const notesTxt = singing.slice(0, 2).map((s) => escapeText(s.noteName)).join(" / ");
      cueKey = `sN|${singing.map((s) => `${s.voice.key}:${s.noteName}`).join(",")}`;
      cueHtml = `${dots}<span>Cantan: ${names} · ${notesTxt}</span>`;
    } else if (nextVoice) {
      const delta = Math.max(0, nextStart - posSec);
      if (delta <= 3.5) {
        cueMode = "soon";
        const tenth = delta.toFixed(1);
        cueKey = `soon|${nextVoice.key}|${tenth}`;
        cueHtml = `<span class="midi-cue-dot${nextVoice.theme.isLead ? " is-lead-white" : ""}" style="background:${nextVoice.theme.dotBg || nextVoice.theme.fill};color:${nextVoice.theme.dotGlow || nextVoice.theme.glow}"></span><span>Entra <strong>${escapeText(nextVoice.label)}</strong> en ${tenth}s</span>`;
      } else {
        cueMode = "idle";
        const clock = fmtShortClock(nextStart);
        cueKey = `wait|${nextVoice.key}|${clock}`;
        cueHtml = `<span class="midi-cue-dot is-idle${nextVoice.theme.isLead ? " is-lead-white" : ""}" style="background:${nextVoice.theme.dotBg || nextVoice.theme.fill}"></span><span>Sigue <strong>${escapeText(nextVoice.label)}</strong> en ${clock}</span>`;
      }
    } else if (this.voices.every((v) => this.voiceGainFor(v.key) <= 0)) {
      cueKey = "allmuted";
      cueHtml = `<span>Voces MIDI silenciadas</span>`;
    } else {
      cueKey = "done";
      cueHtml = `<span>Final de guía vocal</span>`;
    }

    if (cueKey !== this.lastCueSig) {
      this.lastCueSig = cueKey;
      this.cueEl.classList.toggle("is-singing", cueMode === "singing");
      this.cueEl.classList.toggle("is-soon", cueMode === "soon");
      this.cueEl.innerHTML = cueHtml;
    }

    return singing;
  }

  render(posSec, nowMs = performance.now(), isPlaying = false, syncViewport = null) {
    if (!this.canvas || !this.ctx || !this.data) return;
    const resized = this.ensureSize();
    const w = this.cssWidth;
    const h = this.cssHeight;
    if (w <= 0 || h <= 0) return;
    if (isAndroidDevice && !resized && isPlaying && this.lastRenderMs > 0 && nowMs - this.lastRenderMs < 36) {
      return;
    }

    const dtSec = this.lastRenderMs > 0 ? Math.min(0.08, Math.max(0.001, (nowMs - this.lastRenderMs) / 1000)) : 0.016;
    this.lastRenderMs = nowMs;

    const synced =
      syncViewport &&
      Number.isFinite(syncViewport.pxPerSec) &&
      syncViewport.pxPerSec > 0 &&
      Number.isFinite(syncViewport.playheadX) &&
      syncViewport.playheadX >= 36 &&
      syncViewport.playheadX <= w - 36;

    const defaultLookBehind = this.compact ? 0.72 : 0.85;
    const defaultLookAhead = w < 460 || this.compact ? 2.75 : 3.6;
    const defaultSpan = defaultLookBehind + defaultLookAhead;
    const playheadX = synced
      ? syncViewport.playheadX
      : Math.max(44, Math.round(w * (defaultLookBehind / defaultSpan)));
    const pxPerSec = synced
      ? syncViewport.pxPerSec
      : (w - 8 - playheadX) / defaultLookAhead;
    const lookBehind = synced ? playheadX / pxPerSec : defaultLookBehind;
    const lookAhead = synced ? Math.max(0.6, (w - playheadX) / pxPerSec) : defaultLookAhead;

    const voiceGainSig = this.voices.map((v) => `${v.key}:${this.voiceGainFor(v.key) > 0 ? 1 : 0}`).join(",");
    const drawSig = `${this._dataSig}|${w}x${h}|${Math.round(playheadX)}|${pxPerSec.toFixed(2)}|${posSec.toFixed(3)}|${isPlaying ? 1 : 0}|${voiceGainSig}`;

    const singing = this.syncCueAndLegend(posSec) || [];

    if (!resized && drawSig === this.lastDrawSig && !this.hasActiveParticles()) {
      return;
    }
    this.lastDrawSig = drawSig;

    const wasJump = this.prevPos === null || Math.abs(posSec - this.prevPos) > 0.25;
    this.updateCamera(posSec, lookAhead, dtSec, wasJump);
    this.prevPos = posSec;

    const spanPitch = Math.max(6, this.camMax - this.camMin);
    const padY = this.compact ? 11 : 14;
    const usableH = Math.max(24, h - padY * 2);
    const pitchToY = (pitch) => padY + ((this.camMax - pitch) / spanPitch) * usableH;
    const rowH = usableH / spanPitch;
    const capH = Math.max(this.compact ? 9 : 11, Math.min(this.compact ? 14 : 18, rowH * 0.86));

    // Step particles & ripples before drawing
    this.stepEffects(dtSec);

    const auroraRgb = singing.length ? singing[0].voice.theme.rgb : "86, 178, 232";
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    try {
      if (!this.compact) {
        // Full player keeps its winter backdrop; fullscreen draws notes directly on the page.
        const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
        bgGrad.addColorStop(0, "#0a172b");
        bgGrad.addColorStop(0.55, "#112846");
        bgGrad.addColorStop(1, "#091527");
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Subtle winter stars
        for (let i = 0; i < this.ambientStars.length; i += 1) {
          const st = this.ambientStars[i];
          const twinkle = 0.22 + 0.18 * Math.sin(nowMs * 0.0022 + st.phase);
          ctx.fillStyle = `rgba(216, 236, 255, ${twinkle.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(st.nx * w, st.ny * h, st.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Playhead aurora wash tinted by singing voice(s)
        const auroraGrad = ctx.createRadialGradient(playheadX, h * 0.5, 4, playheadX, h * 0.5, w * 0.44);
        auroraGrad.addColorStop(0, `rgba(${auroraRgb}, ${singing.length ? 0.24 : 0.11})`);
        auroraGrad.addColorStop(1, "rgba(10, 23, 43, 0)");
        ctx.fillStyle = auroraGrad;
        ctx.fillRect(0, 0, w, h);
      }

    // 2. Horizontal pitch guide lines & left margin labels
    const minIntP = Math.ceil(this.camMin);
    const maxIntP = Math.floor(this.camMax);
    ctx.font = `${this.compact ? 9 : 10}px "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = "middle";
    for (let p = minIntP; p <= maxIntP; p += 1) {
      const y = pitchToY(p);
      const pc = ((p % 12) + 12) % 12;
      const isOctave = pc === 0;
      const isRef = isOctave || pc === 5 || pc === 7;
      if (!isRef && p % 2 !== 0) continue;
      ctx.strokeStyle = isOctave
        ? "rgba(162, 208, 250, 0.24)"
        : isRef
          ? "rgba(140, 186, 230, 0.13)"
          : "rgba(130, 174, 218, 0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(w - 6, y);
      ctx.stroke();

      if (isOctave || pc === 5) {
        ctx.fillStyle = isOctave ? "rgba(218, 238, 255, 0.68)" : "rgba(176, 210, 244, 0.45)";
        ctx.textAlign = "right";
        ctx.fillText(formatLatinNote(p), 36, y);
      }
    }

    // 3. Scrolling beat/second vertical ticks
    const minSec = Math.ceil(posSec - lookBehind);
    const maxSec = Math.floor(posSec + lookAhead);
    for (let s = minSec; s <= maxSec; s += 1) {
      if (s < 0) continue;
      const gx = playheadX + (s - posSec) * pxPerSec;
      if (gx < 40 || gx > w - 4) continue;
      const major = s % 4 === 0;
      ctx.strokeStyle = major ? "rgba(186, 224, 255, 0.14)" : "rgba(160, 205, 245, 0.065)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, 6);
      ctx.lineTo(gx, h - 6);
      ctx.stroke();
    }

    // 4. Playhead aurora beam ("Canta aquí")
    const beamGrad = ctx.createLinearGradient(playheadX - 10, 0, playheadX + 10, 0);
    beamGrad.addColorStop(0, "rgba(255,255,255,0)");
    beamGrad.addColorStop(0.5, `rgba(${auroraRgb}, ${singing.length ? 0.38 : 0.18})`);
    beamGrad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = beamGrad;
    ctx.fillRect(playheadX - 10, 0, 20, h);

    // 5. Render each voice's note capsules
    const nextActiveKeys = new Set();
    const floatingBadges = [];
    const allowSustainEmit = isPlaying && nowMs - this.lastSustainEmitMs >= 55;
    let emittedThisFrame = false;

    const visStart = posSec - lookBehind;
    const visEnd = posSec + lookAhead;

    for (let vi = 0; vi < this.voices.length; vi += 1) {
      const voice = this.voices[vi];
      const gain = this.voiceGainFor(voice.key);
      const isMuted = gain <= 0;
      const notes = voice.notes;
      const theme = voice.theme;
      let idx = this.findVisibleStart(notes, visStart);

      while (idx < notes.length) {
        const n = notes[idx];
        const st = n[0];
        const dur = n[1];
        const en = st + dur;
        const pitch = n[2];
        if (st > visEnd) break;

        const x0 = playheadX + (st - posSec) * pxPerSec;
        const x1 = playheadX + (en - posSec) * pxPerSec;
        const drawW = Math.max(7, x1 - x0);
        const cy = pitchToY(pitch);
        const y0 = cy - capH * 0.5;
        const radius = Math.min(7, capH * 0.45);

        const isActive = st <= posSec + 0.01 && en >= posSec - 0.01;
        const isPast = en < posSec - 0.01;
        const nKey = `${voice.key}:${idx}`;

        if (isActive && !isMuted) {
          nextActiveKeys.add(nKey);
          if (isPlaying && !wasJump && !this.activeNoteKeys.has(nKey)) {
            this.spawnOnsetEffects(playheadX, cy, theme);
          } else if (allowSustainEmit) {
            this.spawnSustainEmber(playheadX, cy, theme);
            emittedThisFrame = true;
          }
        }

        ctx.save();
        if (isMuted) {
          ctx.globalAlpha = 0.22;
          ctx.setLineDash([4, 3]);
          drawRoundedRect(ctx, x0, y0, drawW, capH, radius);
          ctx.fillStyle = theme.soft;
          ctx.fill();
          ctx.strokeStyle = theme.stroke;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isActive) {
          // Outer soft neon halo (fast zero-blur radial expand)
          drawRoundedRect(ctx, x0 - 3, y0 - 3, drawW + 6, capH + 6, radius + 2);
          ctx.fillStyle = `rgba(${theme.rgb}, 0.24)`;
          ctx.fill();

          // Bright gradient fill + extra highlight for elapsed progress up to playheadX
          drawRoundedRect(ctx, x0, y0, drawW, capH, radius);
          const nGrad = ctx.createLinearGradient(x0, y0, x0 + drawW, y0);
          nGrad.addColorStop(0, theme.fillBright);
          nGrad.addColorStop(1, theme.fill);
          ctx.fillStyle = nGrad;
          ctx.fill();

          const sungW = Math.max(0, Math.min(drawW, playheadX - x0));
          if (sungW > 2) {
            ctx.save();
            drawRoundedRect(ctx, x0, y0, drawW, capH, radius);
            ctx.clip();
            ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
            ctx.fillRect(x0, y0, sungW, capH);
            ctx.restore();
          }

          drawRoundedRect(ctx, x0, y0, drawW, capH, radius);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Glowing playhead contact orb (layered halo without costly shadowBlur)
          const orbR = this.compact ? 3.5 : 4.2;
          ctx.fillStyle = `rgba(${theme.rgb}, 0.36)`;
          ctx.beginPath();
          ctx.arc(playheadX, cy, orbR + 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(playheadX, cy, orbR, 0, Math.PI * 2);
          ctx.fill();

          floatingBadges.push({
            x: playheadX + 8,
            y: cy,
            label: formatLatinNote(pitch),
            theme,
          });
        } else {
          ctx.globalAlpha = isPast ? 0.34 : 0.96;
          drawRoundedRect(ctx, x0, y0, drawW, capH, radius);
          ctx.fillStyle = isPast ? theme.soft : (theme.upcomingFill || `rgba(${theme.rgb}, 0.56)`);
          ctx.fill();

          if (!isPast) {
            // Subtle top glass edge + bright attack dot on upcoming notes
            ctx.strokeStyle = theme.stroke;
            ctx.lineWidth = 1.35;
            ctx.stroke();

            ctx.fillStyle = theme.glow;
            ctx.beginPath();
            ctx.arc(x0 + 3, cy, 2.0, 0, Math.PI * 2);
            ctx.fill();

            if (drawW >= 34 && x0 + drawW > playheadX + 18) {
              const clipLeft = Math.max(x0 + 6, 42);
              if (x0 + drawW - clipLeft >= 24) {
                ctx.fillStyle = theme.text;
                ctx.font = `700 ${this.compact ? 9 : 10}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
                ctx.textAlign = "left";
                ctx.textBaseline = "middle";
                ctx.fillText(formatLatinNote(pitch), Math.max(x0 + 7, clipLeft), cy + 0.5);
              }
            }
          }
        }
        ctx.restore();
        idx += 1;
      }
    }

    if (emittedThisFrame) {
      this.lastSustainEmitMs = nowMs;
    }
    this.activeNoteKeys = nextActiveKeys;

    // 6. Crisp playhead line + top/bottom diamond markers
    ctx.strokeStyle = singing.length ? "rgba(255, 255, 255, 0.94)" : "rgba(218, 238, 255, 0.72)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(playheadX, 4);
    ctx.lineTo(playheadX, h - 4);
    ctx.stroke();

    ctx.fillStyle = singing.length ? "#ffffff" : "#9bd4ff";
    for (const dy of [5, h - 5]) {
      ctx.beginPath();
      ctx.moveTo(playheadX, dy - 3.5);
      ctx.lineTo(playheadX + 3.5, dy);
      ctx.lineTo(playheadX, dy + 3.5);
      ctx.lineTo(playheadX - 3.5, dy);
      ctx.closePath();
      ctx.fill();
    }

    // 7. Additive sparkles & attack ripples
    if (this.ripples.length || this.particles.length) {
      ctx.save();
      if (!isAndroidDevice) {
        ctx.globalCompositeOperation = "lighter";
      }
      for (const rp of this.ripples) {
        const alpha = Math.max(0, 1 - rp.life / rp.maxLife) * 0.78;
        ctx.strokeStyle = `rgba(${rp.rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 2.0 * (1 - rp.life / rp.maxLife) + 0.5;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const pt of this.particles) {
        const t = pt.life / pt.maxLife;
        const alpha = Math.max(0, (1 - t) * 0.95);
        ctx.fillStyle = `rgba(${pt.rgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r * (1 - t * 0.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(0.6, pt.r * 0.42), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Active pitch pill next to playhead orb (clamped safely)
    ctx.font = `800 ${this.compact ? 10 : 11}px "Segoe UI", system-ui, sans-serif`;
    for (let bi = 0; bi < Math.min(2, floatingBadges.length); bi += 1) {
      const fb = floatingBadges[bi];
      const textW = ctx.measureText(fb.label).width;
      const bw = textW + 12;
      const bh = this.compact ? 16 : 18;
      const bx = Math.min(w - bw - 6, fb.x);
      const rawY = bi === 0 ? fb.y - bh * 0.5 : fb.y + bh * 0.65;
      const by = Math.max(6, Math.min(h - bh - 6, rawY));
      ctx.fillStyle = "rgba(8, 19, 34, 0.88)";
      drawRoundedRect(ctx, bx, by, bw, bh, 999);
      ctx.fill();
      ctx.strokeStyle = fb.theme.glow;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fb.label, bx + 6, by + bh * 0.5 + 0.5);
    }
    } finally {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
}
