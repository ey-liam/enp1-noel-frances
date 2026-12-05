import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js?v=28";
import { MidiRollVisualizer } from "./midi-visualizer.js?v=28";
import { FX_LONG_LABELS, FX_MODE_ORDER, FX_SHORT_LABELS } from "./ui-live.js?v=28";
import { applyCoverAura, escapeHtml, fmtTime } from "./ui-practice.js?v=28";

const STEM_LABELS = {
  inst: "Instrumental",
  back: "Fondo",
  lead: "Voz",
  mix: "Volumen",
};

export class FullscreenUI {
  constructor(app) {
    this.app = app;
    this.isOpen = false;
    this.drawerOpen = false;
    this.trackId = null;
    this.customSong = null;
    this.lyrics = [];
    this.activeIdx = -1;
    this.manualScrollUntil = 0;
    this.idleTimer = null;
    this.wakeLock = null;
    this.isScrubbing = false;
    this.scrubOffset = 0;
    this.midiVisVisible = true;
    this.spectrumVisible = false;
    this.spectrumKeys = [];
    this.spectrumDeck = null;
    this.spectrumTaps = null;
    this._lastSpectrumDraw = 0;
    this._spectrumLegendSig = "";
    this._lastFsMidiSig = "";
    this._tlCache = {};
    this._zoneCache = {};

    this.el = {
      modal: document.getElementById("fullscreen-modal"),
      bgCover: document.getElementById("fs-bg-cover"),
      coverWrap: document.getElementById("fs-cover-wrap"),
      cover: document.getElementById("fs-cover"),
      title: document.getElementById("fs-title"),
      sub: document.getElementById("fs-sub"),
      btnMidiVis: document.getElementById("fs-btn-midi-vis"),
      btnSpectrum: document.getElementById("fs-btn-spectrum"),
      spectrumWrap: document.getElementById("fs-spectrum-wrap"),
      spectrumCanvas: document.getElementById("fs-spectrum-canvas"),
      spectrumLegend: document.getElementById("fs-spectrum-legend"),
      spectrumStatus: document.getElementById("fs-spectrum-status"),
      btnPhonetics: document.getElementById("fs-btn-phonetics"),
      btnInterlude: document.getElementById("fs-btn-interlude"),
      btnClose: document.getElementById("fs-close"),
      mixHud: document.getElementById("fs-mix-hud"),
      mixIdle: document.getElementById("fs-mix-idle"),
      nextTitle: document.getElementById("fs-next-title"),
      mixCountdown: document.getElementById("fs-mix-countdown"),
      fxTag: document.getElementById("fs-fx-tag"),
      mixActive: document.getElementById("fs-mix-active"),
      mixOutCover: document.getElementById("fs-mix-out-cover"),
      mixInCover: document.getElementById("fs-mix-in-cover"),
      mixPair: document.getElementById("fs-mix-pair"),
      mixFx: document.getElementById("fs-mix-fx"),
      mixBeatLed: document.getElementById("fs-mix-beat-led"),
      mixPct: document.getElementById("fs-mix-pct"),
      mixFill: document.getElementById("fs-mix-fill"),
      lyricsScroll: document.getElementById("fs-lyrics-scroll"),
      syncFollow: document.getElementById("fs-sync-follow"),
      midiRollWrap: document.getElementById("fs-midi-roll-wrap"),
      midiRollLegend: document.getElementById("fs-midi-roll-legend"),
      midiRollCue: document.getElementById("fs-midi-roll-cue"),
      midiRollCanvas: document.getElementById("fs-midi-roll-canvas"),
      controls: document.getElementById("fs-controls"),
      mixerDrawer: document.getElementById("fs-mixer-drawer"),
      sliders: document.getElementById("fs-sliders"),
      midiBar: document.getElementById("fs-midi-bar"),
      btnLrcMinus: document.getElementById("fs-lrc-minus"),
      lrcOffsetVal: document.getElementById("fs-lrc-val"),
      btnLrcPlus: document.getElementById("fs-lrc-plus"),
      seekTrack: document.getElementById("fs-seek-track"),
      mixZone: document.getElementById("fs-mix-zone"),
      seekFill: document.getElementById("fs-seek-fill"),
      seekThumb: document.getElementById("fs-seek-thumb"),
      timeCur: document.getElementById("fs-time-cur"),
      timeRem: document.getElementById("fs-time-rem"),
      btnPrev: document.getElementById("fs-prev"),
      btnPlay: document.getElementById("fs-play"),
      iconPlay: document.getElementById("fs-icon-play"),
      iconPause: document.getElementById("fs-icon-pause"),
      btnMixNow: document.getElementById("fs-mix-now"),
      btnNext: document.getElementById("fs-next"),
      btnMixes: document.getElementById("fs-btn-mixes"),
      btnFx: document.getElementById("fs-btn-fx"),
      btnMixer: document.getElementById("fs-btn-mixer"),
    };

    this.midiRoll = new MidiRollVisualizer({
      canvas: this.el.midiRollCanvas,
      legendEl: this.el.midiRollLegend,
      cueEl: this.el.midiRollCue,
      compact: true,
      getVoiceGain: (vKey) => {
        const song = this.displayedSong();
        return song ? this.app.midiGuide.effectiveVoiceGain(song.id, vKey) : 1;
      },
      onToggleVoice: (vKey) => {
        const song = this.displayedSong();
        if (!song) return;
        this.bumpIdle();
        this.app.engine.ensureContext(true);
        this.app.midiGuide.toggleVoiceEnabled(song, vKey);
        this.renderMidiBar(song);
        this.app.practiceUI.renderMidiGuide(song);
      },
    });

    this.wire();
  }

  wire() {
    this.el.btnClose.addEventListener("click", () => this.close());
    this.el.btnMidiVis?.addEventListener("click", () => {
      this.bumpIdle();
      this.midiVisVisible = !this.midiVisVisible;
      this.syncMidiVisualizer(this.displayedSong());
    });
    this.el.btnSpectrum?.addEventListener("click", () => {
      if (this.spectrumKeys.length < 2) return;
      this.bumpIdle();
      this.spectrumVisible = !this.spectrumVisible;
      this.el.btnSpectrum.setAttribute("aria-pressed", this.spectrumVisible ? "true" : "false");
      this.el.spectrumWrap?.classList.toggle("hidden", !this.spectrumVisible);
      if (this.spectrumVisible) {
        this.syncSpectrumDeck();
        this.drawSpectrum(performance.now(), true);
      } else {
        this.releaseSpectrumDeck();
      }
    });
    this.el.btnPhonetics.addEventListener("click", () => {
      this.bumpIdle();
      this.app.togglePhonetics();
      this.renderLyrics(true);
    });
    this.el.btnInterlude.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.playInterludeNow();
    });
    this.el.btnPlay.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.btnPrev.addEventListener("click", () => {
      this.bumpIdle();
      this.app.skipPrev();
    });
    this.el.btnNext.addEventListener("click", () => {
      this.bumpIdle();
      this.app.skipNext();
    });
    this.el.btnMixNow.addEventListener("click", () => {
      this.bumpIdle();
      this.customSong = null;
      this.app.engine.ensureContext(true);
      this.app.dj.mixNow();
    });

    this.el.btnMixes.addEventListener("click", () => {
      this.bumpIdle();
      this.app.dj.setMixes(!this.app.dj.mixes);
      this.syncMixControls();
    });
    this.el.btnFx.addEventListener("click", () => {
      this.bumpIdle();
      const idx = FX_MODE_ORDER.indexOf(this.app.dj.fxMode);
      const next = FX_MODE_ORDER[(idx + 1) % FX_MODE_ORDER.length];
      this.app.dj.setFxMode(next);
      this.syncMixControls();
      this.app.showToast(FX_LONG_LABELS[next]);
    });
    this.el.btnMixer.addEventListener("click", () => {
      this.drawerOpen = !this.drawerOpen;
      this.el.mixerDrawer.classList.toggle("hidden", !this.drawerOpen);
      this.el.btnMixer.setAttribute("aria-pressed", this.drawerOpen ? "true" : "false");
      this.bumpIdle();
    });
    this.el.btnLrcMinus?.addEventListener("click", () => {
      this.bumpIdle();
      this.app.changeLrcOffset(-0.5);
    });
    this.el.btnLrcPlus?.addEventListener("click", () => {
      this.bumpIdle();
      this.app.changeLrcOffset(0.5);
    });
    this.el.syncFollow?.addEventListener("click", () => {
      this.manualScrollUntil = 0;
      this.el.syncFollow.classList.add("hidden");
      this.bumpIdle();
      this.tick(this.app.currentPosition(), true);
    });

    // Tap empty background to toggle controls
    this.el.modal.addEventListener("click", (e) => {
      if (e.target.closest(".fs-line, .fs-top, #fs-mix-hud, #fs-midi-roll-wrap, #fs-controls, button, input")) return;
      if (this.el.modal.classList.contains("is-idle")) {
        this.bumpIdle();
      } else if (!this.drawerOpen) {
        if (this.idleTimer) {
          clearTimeout(this.idleTimer);
          this.idleTimer = null;
        }
        this.el.modal.classList.add("is-idle");
      }
    });

    const markTouch = () => this.bumpIdle();
    this.el.modal.addEventListener("pointerdown", markTouch, { passive: true });
    this.el.modal.addEventListener("pointermove", markTouch, { passive: true });
    this.el.lyricsScroll.addEventListener(
      "wheel",
      () => {
        this.manualScrollUntil = Date.now() + 4000;
        if (this.lyrics.length) this.el.syncFollow?.classList.remove("hidden");
        this.bumpIdle();
      },
      { passive: true }
    );
    this.el.lyricsScroll.addEventListener(
      "touchmove",
      () => {
        this.manualScrollUntil = Date.now() + 4000;
        if (this.lyrics.length) this.el.syncFollow?.classList.remove("hidden");
        this.bumpIdle();
      },
      { passive: true }
    );

    this.setupScrubber();
  }

  setupScrubber() {
    const calcFromEvent = (e) => {
      const song = this.displayedSong();
      if (!song) return 0;
      const rect = this.el.seekTrack.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const ratio = rect.width > 0 ? x / rect.width : 0;
      const start = this.segmentStart(song);
      const end = this.segmentEnd(song);
      return start + ratio * Math.max(1, end - start);
    };

    this.el.seekTrack.addEventListener("pointerdown", (e) => {
      const song = this.displayedSong();
      if (!song) return;
      this.app.engine.ensureContext(true);
      this.el.seekTrack.setPointerCapture(e.pointerId);
      this.isScrubbing = true;
      this.scrubOffset = calcFromEvent(e);
      this.renderTimeline(this.scrubOffset);
      this.bumpIdle();
      this.app.wakeTickLoop?.();
    });

    this.el.seekTrack.addEventListener("pointermove", (e) => {
      if (!this.isScrubbing) return;
      this.scrubOffset = calcFromEvent(e);
      this.renderTimeline(this.scrubOffset);
    });

    const finish = (e) => {
      if (!this.isScrubbing) return;
      this.isScrubbing = false;
      try {
        this.el.seekTrack.releasePointerCapture(e.pointerId);
      } catch {}
      const song = this.displayedSong();
      if (song && this.app.dj.currentTrack?.id === song.id) {
        this.app.dj.seekActive(this.scrubOffset);
      }
      this.bumpIdle();
    };
    this.el.seekTrack.addEventListener("pointerup", finish);
    this.el.seekTrack.addEventListener("pointercancel", finish);
  }

  segmentStart(track) {
    const dj = this.app.dj;
    if (dj.mode === "live" && track && dj.currentTrack?.id === track.id) {
      return this.app.liveUI.segmentStart(track);
    }
    return 0;
  }

  segmentEnd(track) {
    const dj = this.app.dj;
    if (dj.mode === "live" && track && dj.currentTrack?.id === track.id) {
      return this.app.liveUI.segmentEnd(track);
    }
    return track?.duration || this.app.currentDuration() || 0;
  }

  bumpIdle() {
    this.el.modal.classList.remove("is-idle");
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const activeMix = Boolean(this.app.dj?.isMixingNow || this.app.engine?.transition);
    if (
      this.app.engine.activeDeck?.isPlaying &&
      this.isOpen &&
      !this.drawerOpen &&
      !this.isScrubbing &&
      !activeMix
    ) {
      this.idleTimer = setTimeout(() => {
        const stillMixing = Boolean(this.app.dj?.isMixingNow || this.app.engine?.transition);
        if (this.isOpen && this.app.engine.activeDeck?.isPlaying && !this.drawerOpen && !stillMixing) {
          this.el.modal.classList.add("is-idle");
        }
      }, 4200);
    }
  }

  async open(optionalSong = null, preloadedLyrics = null) {
    this.isOpen = true;
    this.drawerOpen = false;
    this.el.mixerDrawer.classList.add("hidden");
    this.el.btnMixer.setAttribute("aria-pressed", "false");
    this.customSong = optionalSong;
    this.trackId = null;
    this.el.modal.classList.remove("hidden", "is-idle");
    document.body.classList.add("has-fullscreen");

    await this.syncWithTrack(preloadedLyrics);
    this.app.refreshVolumeUI?.();
    this.bumpIdle();
    this.app.wakeTickLoop?.();

    if (typeof document.documentElement.requestFullscreen === "function" && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    if ("wakeLock" in navigator && navigator.wakeLock?.request) {
      navigator.wakeLock
        .request("screen")
        .then((wl) => {
          if (this.isOpen) this.wakeLock = wl;
          else wl.release().catch(() => {});
        })
        .catch(() => {});
    }
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.customSong = null;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.el.modal.classList.add("hidden");
    this.el.modal.classList.remove("is-idle");
    document.body.classList.remove("has-fullscreen");
    this.midiRoll?.clear();

    if (document.fullscreenElement) {
      try {
        document.exitFullscreen().catch(() => {});
      } catch {}
    }
    if (this.wakeLock) {
      try {
        this.wakeLock.release().catch(() => {});
      } catch {}
      this.wakeLock = null;
    }
    this.releaseSpectrumDeck();
    this.el.spectrumWrap?.classList.add("hidden");
  }

  displayedSong() {
    return this.customSong || this.app.dj.currentTrack;
  }

  spectrumStemKeys(song) {
    const available = new Set((song?.stems || []).map((stem) => stem.key));
    return ["lead", "back", "inst"].filter((key) => available.has(key));
  }

  syncSpectrumUI(song) {
    const keys = this.spectrumStemKeys(song);
    const canShow = keys.length >= 2;
    const legendSig = keys.join("|");
    this.spectrumKeys = keys;
    this.el.btnSpectrum?.classList.toggle("hidden", !canShow);

    if (!canShow) {
      this.spectrumVisible = false;
      this.releaseSpectrumDeck();
    }
    this.el.btnSpectrum?.setAttribute("aria-pressed", this.spectrumVisible ? "true" : "false");
    this.el.spectrumWrap?.classList.toggle("hidden", !canShow || !this.spectrumVisible);

    if (this.el.spectrumLegend && this._spectrumLegendSig !== legendSig) {
      const labels = { lead: "Voz principal", back: "Voces de fondo", inst: "Música" };
      this.el.spectrumLegend.innerHTML = keys
        .map((key) => `<span class="fs-spectrum-key" data-stem="${key}">${labels[key]}</span>`)
        .join("");
      this._spectrumLegendSig = legendSig;
    }
    if (this.spectrumVisible) this.syncSpectrumDeck();
  }

  syncSpectrumDeck() {
    const song = this.displayedSong();
    const active = this.app.engine.activeDeck;
    const matches = active && !active.disposed && active.track?.id === song?.id;
    const nextDeck = matches && active.isPlaying ? active : null;
    if (nextDeck !== this.spectrumDeck) {
      this.releaseSpectrumDeck();
      this.spectrumDeck = nextDeck;
      this.spectrumTaps = nextDeck?.ensureSpectrumTaps?.() || null;
    }
    return this.spectrumDeck;
  }

  releaseSpectrumDeck() {
    this.spectrumDeck?.releaseSpectrumTaps?.();
    this.spectrumDeck = null;
    this.spectrumTaps = null;
  }

  drawSpectrum(nowMs = performance.now(), force = false) {
    if (!this.spectrumVisible || !this.el.spectrumCanvas || this.el.spectrumWrap?.classList.contains("hidden")) return;
    const deck = this.syncSpectrumDeck();
    const active = this.app.engine.activeDeck;
    const sameTrack = active && !active.disposed && active.track?.id === this.displayedSong()?.id;
    const hasTaps = this.spectrumKeys.some((key) => this.spectrumTaps?.[key]?.analyser);
    const playing = Boolean(deck?.isPlaying && hasTaps);
    const status = !sameTrack
      ? "Reproduce esta canción para ver sus capas."
      : !active.isPlaying
        ? "Pulsa reproducir para ver el espectro en vivo."
        : !playing
          ? "Este dispositivo no pudo iniciar el espectro de audio."
          : "";
    if (this.el.spectrumStatus) {
      this.el.spectrumStatus.textContent = status;
      this.el.spectrumStatus.classList.toggle("hidden", !status);
    }

    const canvas = this.el.spectrumCanvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      force = true;
    }
    if (!force && nowMs - this._lastSpectrumDraw < 55) return;
    this._lastSpectrumDraw = nowMs;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (!playing) return;

    const colors = {
      lead: "rgba(236, 246, 255, 0.94)",
      back: "rgba(126, 196, 255, 0.56)",
      inst: "rgba(74, 134, 206, 0.30)",
    };
    const lanes = this.spectrumKeys
      .map((key) => [key, this.spectrumTaps?.[key]])
      .filter((entry) => entry[1]?.analyser && entry[1]?.data);
    if (!lanes.length) return;

    const laneHeight = rect.height / lanes.length;
    const barCount = Math.max(24, Math.min(72, Math.floor(rect.width / 5)));
    const cellWidth = rect.width / barCount;
    for (let lane = 0; lane < lanes.length; lane++) {
      const [key, tap] = lanes[lane];
      tap.analyser.getByteFrequencyData(tap.data);
      const centerY = lane * laneHeight + laneHeight / 2;
      ctx.fillStyle = colors[key] || colors.inst;
      for (let i = 0; i < barCount; i++) {
        const bin = Math.min(tap.data.length - 1, Math.floor((i / barCount) ** 1.7 * tap.data.length));
        const level = Math.max(0, (tap.data[bin] - 18) / 237);
        const barHeight = Math.max(1, level * laneHeight * 0.82);
        const x = i * cellWidth + cellWidth * 0.24;
        ctx.fillRect(x, centerY - barHeight / 2, Math.max(1, cellWidth * 0.52), barHeight);
      }
      if (lane < lanes.length - 1) {
        ctx.fillStyle = "rgba(210, 234, 255, 0.14)";
        ctx.fillRect(0, (lane + 1) * laneHeight, rect.width, 1);
      }
    }
  }

  syncMixControls() {
    const dj = this.app.dj;
    this.el.btnMixes.setAttribute("aria-pressed", dj.mixes ? "true" : "false");
    this.el.btnFx.textContent = FX_SHORT_LABELS[dj.fxMode] || "FX: Auto";
    this.el.btnFx.setAttribute("aria-pressed", dj.fxMode !== "auto" ? "true" : "false");

    const nextTrack = dj.getUpNextTrack();
    const song = this.displayedSong();
    const canMix = dj.isMixAllowedForTrack(song || dj.currentTrack);
    const deck = this.app.engine.activeDeck;
    const isTrackReady = !dj.isLoadingTrack && Boolean(deck && !deck.disposed && deck.track?.id === (song?.id || dj.currentTrack?.id) && deck.isLoaded());
    const trProg = this.app.engine.getTransitionProgress();
    const activeMix = Boolean(trProg && trProg.phase === "mixing");

    if (dj.interludeReady) {
      this.el.btnMixNow.textContent = "Iniciar intermedio";
      this.el.btnMixNow.disabled = false;
      this.el.btnMixNow.classList.remove("is-mixing", "hidden");
    } else if (dj.isMixingNow) {
      this.el.btnMixNow.textContent = "Preparando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.add("is-mixing");
      this.el.btnMixNow.classList.remove("hidden");
    } else if (activeMix) {
      this.el.btnMixNow.textContent = "Mezclando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.add("is-mixing");
      this.el.btnMixNow.classList.remove("hidden");
    } else if (!isTrackReady) {
      this.el.btnMixNow.textContent = "Cargando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.remove("is-mixing");
      this.el.btnMixNow.classList.toggle("hidden", !nextTrack);
    } else {
      this.el.btnMixNow.textContent = canMix ? "Mezclar ahora" : "Siguiente tema";
      this.el.btnMixNow.disabled = !nextTrack;
      this.el.btnMixNow.classList.remove("is-mixing");
      this.el.btnMixNow.classList.toggle("hidden", !nextTrack);
    }

    this.el.btnInterlude.classList.toggle("hidden", !dj.interludeReady);
  }

  async syncWithTrack(preloadedLyrics = null) {
    if (!this.isOpen) return;
    const song = this.displayedSong();
    if (!song) return;

    this.el.modal.style.setProperty("--fs-accent", song.accent || "#286ba6");
    this.el.bgCover.src = `./${song.cover}`;
    this.el.cover.src = `./${song.cover}`;
    this.el.title.textContent = song.title;
    this.el.sub.textContent =
      song.kind === "interlude"
        ? "Intermedio musical"
        : `${song.blockTitle} · ${song.artist}`;

    const hasPhon = Boolean(song.hasPhonetics || this.app.phonetics?.[song.id]);
    this.el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

    const playing = Boolean(this.app.engine.activeDeck?.isPlaying);
    applyCoverAura(this.el.coverWrap, song, playing);
    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);

    this.syncMixControls();
    this.syncOffsetDisplay();
    this.renderSliders(song);
    this.syncSpectrumUI(song);
    this.renderTimeline(this.app.currentPosition());
    this.renderMixHud(this.app.currentPosition());

    if (this.trackId !== song.id) {
      this.trackId = song.id;
      this.activeIdx = -1;
      this.manualScrollUntil = 0;
      this.el.syncFollow?.classList.add("hidden");
      if (preloadedLyrics) {
        this.lyrics = preloadedLyrics;
        this.renderLyrics(true);
      } else if (!song.lrc) {
        this.lyrics = [];
        this.renderNoLyricsScreen(song);
      } else if (this.app.practiceUI.lyricsTrackId === song.id && this.app.practiceUI.lyrics.length) {
        this.lyrics = this.app.practiceUI.lyrics;
        this.renderLyrics(true);
      } else {
        this.el.lyricsScroll.innerHTML = `<div class="fs-empty">...</div>`;
        try {
          const resp = await fetch(`./${song.lrc}?v=28`);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const raw = await resp.text();
          if (this.displayedSong()?.id !== song.id) return;
          this.lyrics = parseLrc(raw);
          this.renderLyrics(true);
        } catch {
          this.lyrics = [];
          this.renderNoLyricsScreen(song);
        }
      }
    }
  }

  renderNoLyricsScreen(song) {
    const dj = this.app.dj;
    if (song.kind === "interlude") {
      const targetId = dj.activeInterludeTargetBlockId || dj.interludeReady?.nextBlockId;
      const nextBlk = targetId ? dj.getBlock(targetId) : null;
      const nextFirst = nextBlk ? dj.trackById.get(nextBlk.trackIds[0]) : null;
      const nextMsg = nextFirst
        ? `Sigue: Bloque ${nextBlk.id} · ${nextFirst.title}`
        : "Preparando siguiente bloque";
      this.el.lyricsScroll.innerHTML = `
        <div class="fs-interlude-screen">
          <span class="fs-tag">Intermedio</span>
          <h2>${escapeHtml(song.title)}</h2>
          <p class="fs-artist">${escapeHtml(song.artist || "")}</p>
          <p class="fs-next-hint">${escapeHtml(nextMsg)}</p>
        </div>
      `;
    } else {
      this.el.lyricsScroll.innerHTML = `
        <div class="fs-interlude-screen">
          <span class="fs-tag">Instrumental</span>
          <h2>${escapeHtml(song.title)}</h2>
          <p class="fs-artist">${escapeHtml(song.role || "")}</p>
        </div>
      `;
    }
  }

  renderLyrics(forceScroll = false) {
    if (!this.lyrics.length) return;
    const song = this.displayedSong();
    const phonMap = song && this.app.showPhonetics ? this.app.phonetics?.[song.id] || null : null;
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

    const frag = buildLyricsFragment(this.lyrics, {
      phoneticsMap: phonMap,
      lineClass: "fs-line",
      pauseClass: "fs-pause",
      onSeekLine: (item) => {
        if (!song) return;
        this.bumpIdle();
        this.app.engine.ensureContext(true);
        if (this.app.dj.currentTrack?.id !== song.id) {
          this.customSong = null;
          this.app.dj.selectTrack(song, {
            autoPlay: true,
            startAtSec: item.time,
            fromGesture: true,
            resetQueue: true,
          });
          return;
        }
        const offset = this.app.offsetBySong[song.id] || 0;
        this.app.dj.seekActive(Math.max(0, item.time - offset));
        if (!this.app.engine.activeDeck?.isPlaying) this.app.dj.playOrResume();
      },
    });
    this.el.lyricsScroll.innerHTML = "";
    this.el.lyricsScroll.appendChild(frag);
    this.activeIdx = -1;
    this.tick(this.app.currentPosition(), forceScroll);
  }

  syncOffsetDisplay() {
    if (!this.el.lrcOffsetVal) return;
    const song = this.displayedSong();
    const cur = song ? this.app.offsetBySong[song.id] || 0 : 0;
    this.el.lrcOffsetVal.textContent = `${cur >= 0 ? "+" : ""}${cur.toFixed(1)}s`;
  }

  renderSliders(song) {
    const mix = this.app.engine.getSongMix(song);
    const singleMix = song.stems.length === 1 && song.stems[0].key === "mix";
    this.el.sliders.innerHTML = "";

    song.stems.forEach((st) => {
      const m = mix[st.key];
      const lbl = singleMix ? "Volumen" : STEM_LABELS[st.key] || st.label;
      const item = document.createElement("div");
      item.className = "fs-slider-item";
      item.innerHTML = `
        <span class="fs-sl-lbl">${escapeHtml(lbl)}</span>
        <input class="fs-sl-range" type="range" min="0" max="100" step="1" value="${m.gainPct}" aria-label="${escapeHtml(lbl)}" />
        <span class="fs-sl-pct">${m.gainPct}%</span>
      `;
      const range = item.querySelector(".fs-sl-range");
      const pct = item.querySelector(".fs-sl-pct");
      range.style.setProperty("--val", `${m.gainPct}%`);
      range.addEventListener("input", () => {
        this.bumpIdle();
        const val = parseInt(range.value, 10);
        range.style.setProperty("--val", `${val}%`);
        const cur = this.app.engine.getSongMix(song);
        cur[st.key].gainPct = val;
        cur[st.key].enabled = singleMix ? true : val > 0;
        this.app.engine.saveSongMix(song, cur);
        pct.textContent = `${val}%`;
        this.app.engine.activeDeck?.applyStemGains();
        this.app.practiceUI.renderMixer(song);
      });
      this.el.sliders.appendChild(item);
    });

    if (song.stems.some((s) => s.key === "back")) {
      const normBtn = document.createElement("button");
      normBtn.type = "button";
      normBtn.id = "fs-norm-back";
      normBtn.className = "fs-norm-chip";
      normBtn.setAttribute("aria-pressed", this.app.engine.backNormalize ? "true" : "false");
      normBtn.textContent = "Normalizar fondo";
      normBtn.addEventListener("click", () => {
        this.bumpIdle();
        this.app.engine.ensureContext(true);
        const next = !this.app.engine.backNormalize;
        this.app.engine.setBackNormalize(next);
        normBtn.setAttribute("aria-pressed", next ? "true" : "false");
        this.app.practiceUI.renderMixer(song);
      });
      this.el.sliders.appendChild(normBtn);
    }

    this.renderMidiBar(song);
  }

  syncMidiVisualizer(song) {
    const show = Boolean(
      this.isOpen &&
      song?.midi &&
      !song.midi.maintenance &&
      song.midi.voices?.length &&
      this.app.dj.mode !== "live"
    );
    if (!show) {
      this.el.btnMidiVis?.classList.add("hidden");
      this.el.midiRollWrap?.classList.add("hidden");
      this.midiRoll?.setData(null);
      return;
    }

    const mg = this.app.midiGuide;
    mg.loadForTrack(song);
    this.el.btnMidiVis?.classList.remove("hidden");
    this.el.btnMidiVis?.setAttribute("aria-pressed", this.midiVisVisible ? "true" : "false");
    this.el.midiRollWrap?.classList.toggle("hidden", !this.midiVisVisible);

    const data = mg.currentData?.id === song.id ? mg.currentData : mg.cache.get(song.id) || null;
    if (data) {
      this.midiRoll?.setData(data);
      if (this.midiVisVisible) {
        const sameTrack = this.app.dj.currentTrack?.id === song.id;
        const pos = sameTrack ? this.app.currentPosition() : 0;
        const playing = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);
        this.midiRoll?.ensureSize();
        this.midiRoll?.forceRedraw();
        this.midiRoll?.render(pos, performance.now(), playing);
      }
    } else {
      this.midiRoll?.setData(null);
    }
  }

  renderMidiBar(song) {
    this.syncMidiVisualizer(song);
    const bar = this.el.midiBar;
    if (!bar) return;
    if (!song?.midi || this.app.dj.mode === "live") {
      bar.classList.add("hidden");
      bar.classList.remove("is-maintenance");
      bar.innerHTML = "";
      this._lastFsMidiSig = "";
      return;
    }

    const mg = this.app.midiGuide;
    if (song.midi.maintenance || !song.midi.voices?.length) {
      bar.classList.remove("hidden");
      bar.classList.add("is-maintenance");
      if (mg.enabled) mg.setEnabled(false);
      const sig = `${song.id}|maint`;
      if (this._lastFsMidiSig !== sig) {
        this._lastFsMidiSig = sig;
        bar.innerHTML = `
          <div class="fs-midi-maint-row">
            <span class="fs-sl-lbl">Guía MIDI</span>
            <button id="fs-midi-maint-pill" class="fs-midi-maint-pill" type="button">En mantenimiento</button>
            <span class="fs-midi-maint-sub">Próximamente voces y armonías</span>
          </div>
        `;
        bar.querySelector("#fs-midi-maint-pill")?.addEventListener("click", () => {
          this.bumpIdle();
          this.app.showToast("Guía MIDI en mantenimiento · Próximamente");
        });
      }
      return;
    }

    bar.classList.remove("hidden", "is-maintenance");
    mg.loadForTrack(song);
    const vState = mg.getSongVoiceState(song);
    const soloKey = mg.getSoloVoice(song.id) || "";
    const enabled = Boolean(mg.enabled);
    const sig = `${song.id}|${enabled ? 1 : 0}|${soloKey}|${song.midi.voices
      .map((v) => `${v.key}:${vState[v.key]?.enabled ? 1 : 0}`)
      .join(",")}`;

    const existingToggle = bar.querySelector("#fs-midi-toggle");
    if (sig === this._lastFsMidiSig && existingToggle) {
      const mRange = bar.querySelector("#fs-midi-master");
      const mPct = bar.querySelector("#fs-midi-master-pct");
      if (mRange && document.activeElement !== mRange) {
        mRange.value = String(mg.masterGainPct);
        mRange.style.setProperty("--val", `${Math.min(100, (mg.masterGainPct / 150) * 100).toFixed(0)}%`);
      }
      if (mPct) mPct.textContent = `${mg.masterGainPct}%`;
      return;
    }
    this._lastFsMidiSig = sig;

    const masterBar = Math.min(100, (mg.masterGainPct / 150) * 100).toFixed(0);
    bar.innerHTML = `
      <div class="fs-midi-head">
        <button id="fs-midi-toggle" class="fs-pill" type="button" aria-pressed="${enabled ? "true" : "false"}">Guía MIDI</button>
        <div class="fs-slider-item" style="grid-template-columns:46px 104px 36px;">
          <span class="fs-sl-lbl">Ayuda</span>
          <input id="fs-midi-master" class="fs-midi-range" type="range" min="0" max="150" step="1" value="${mg.masterGainPct}" style="--val:${masterBar}%" aria-label="Volumen general de guía MIDI" />
          <span id="fs-midi-master-pct" class="fs-sl-pct">${mg.masterGainPct}%</span>
        </div>
      </div>
      <div class="fs-midi-voices"></div>
    `;

    bar.querySelector("#fs-midi-toggle")?.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      const next = !mg.enabled;
      if (next) this.app.practiceUI.midiVoicesExpanded = true;
      mg.setEnabled(next);
      this.renderMidiBar(song);
      this.app.practiceUI.renderMidiGuide(song);
    });

    const masterRange = bar.querySelector("#fs-midi-master");
    const masterPctEl = bar.querySelector("#fs-midi-master-pct");
    masterRange?.addEventListener("input", () => {
      this.bumpIdle();
      const val = parseInt(masterRange.value, 10);
      mg.setMasterGainPct(val);
      masterRange.style.setProperty("--val", `${Math.min(100, (val / 150) * 100).toFixed(0)}%`);
      if (masterPctEl) masterPctEl.textContent = `${val}%`;
      this.app.practiceUI.renderMidiGuide(song);
    });

    const voicesWrap = bar.querySelector(".fs-midi-voices");
    for (const v of song.midi.voices) {
      const st = vState[v.key] || { enabled: true, gainPct: 100 };
      const effectiveOn = soloKey ? soloKey === v.key : st.enabled && st.gainPct > 0;
      const pctBar = Math.min(100, (st.gainPct / 150) * 100).toFixed(0);
      const item = document.createElement("div");
      item.className = `fs-midi-voice-item${effectiveOn ? "" : " is-off"}`;
      item.innerHTML = `
        <button class="fs-midi-vbtn" type="button" aria-pressed="${st.enabled ? "true" : "false"}">
          <span class="midi-voice-dot" style="background:${escapeHtml(v.color || "#286ba6")}"></span>
          <span>${escapeHtml(v.short || v.label)}</span>
        </button>
        <input class="fs-midi-range" type="range" min="0" max="150" step="1" value="${st.gainPct}" style="--val:${pctBar}%" aria-label="Volumen de ${escapeHtml(v.label)}" />
        <span class="fs-sl-pct">${st.gainPct}%</span>
      `;
      const vBtn = item.querySelector(".fs-midi-vbtn");
      const vRange = item.querySelector(".fs-midi-range");
      const vPct = item.querySelector(".fs-sl-pct");
      vBtn?.addEventListener("click", () => {
        this.bumpIdle();
        this.app.engine.ensureContext(true);
        mg.toggleVoiceEnabled(song, v.key);
        this.renderMidiBar(song);
        this.app.practiceUI.renderMidiGuide(song);
      });
      vRange?.addEventListener("input", () => {
        this.bumpIdle();
        const val = parseInt(vRange.value, 10);
        mg.setVoiceGainPct(song, v.key, val);
        vRange.style.setProperty("--val", `${Math.min(100, (val / 150) * 100).toFixed(0)}%`);
        if (vPct) vPct.textContent = `${val}%`;
        item.classList.toggle("is-off", soloKey ? soloKey !== v.key : val === 0);
        this.app.practiceUI.renderMidiGuide(song);
      });
      voicesWrap?.appendChild(item);
    }
  }

  renderTimeline(posSec) {
    const song = this.displayedSong();
    if (!song) return;
    const dj = this.app.dj;
    const sameTrack = dj.currentTrack?.id === song.id;
    const pos = sameTrack ? posSec : 0;
    const start = this.segmentStart(song);
    const end = this.segmentEnd(song);
    const span = Math.max(1, end - start);
    const pctTenth = Math.max(0, Math.min(1000, Math.round(((pos - start) / span) * 1000)));
    const curTxt = fmtTime(Math.max(0, pos - start));
    const remTxt = `-${fmtTime(Math.max(0, end - pos))}`;

    const tc = this._tlCache;
    if (tc.curTxt !== curTxt) {
      tc.curTxt = curTxt;
      this.el.timeCur.textContent = curTxt;
    }
    if (tc.remTxt !== remTxt) {
      tc.remTxt = remTxt;
      this.el.timeRem.textContent = remTxt;
    }
    if (tc.pctTenth !== pctTenth) {
      tc.pctTenth = pctTenth;
      const pctStr = `${pctTenth / 10}%`;
      this.el.seekFill.style.width = pctStr;
      this.el.seekThumb.style.left = pctStr;
    }

    const nextTrack = dj.getUpNextTrack();
    const showZone = Boolean(sameTrack && dj.isMixAllowedForTrack(song) && nextTrack && dj.continuous);
    if (showZone) {
      const zSig = `${song.id}|${nextTrack.id}|${dj.fxMode}|${dj.b4Length}|${start}|${end}|${dj.activeInterludeTargetBlockId ?? ""}`;
      if (this._zoneCache.sig !== zSig) {
        this._zoneCache.sig = zSig;
        const cfg = dj.getActiveTransitionConfig();
        const ts = dj.getTransitionStartTime(song, cfg, nextTrack);
        const zoneLeft = Math.max(0, Math.min(100, ((ts - start) / span) * 100));
        this.el.mixZone.style.left = `${zoneLeft}%`;
        this.el.mixZone.style.width = `${Math.max(0, 100 - zoneLeft)}%`;
      }
      if (!this._zoneCache.visible) {
        this._zoneCache.visible = true;
        this.el.mixZone.classList.remove("hidden");
      }
    } else if (this._zoneCache.visible !== false) {
      this._zoneCache.visible = false;
      this._zoneCache.sig = "";
      this.el.mixZone.classList.add("hidden");
    }
  }

  renderMixHud(posSec) {
    const dj = this.app.dj;
    const tr = this.app.engine.getTransitionProgress();
    const showActive = Boolean(dj.isMixingNow || (tr && tr.phase === "mixing"));

    this.el.mixActive.classList.toggle("hidden", !showActive);
    this.el.mixIdle.classList.toggle("hidden", showActive);

    if (showActive) {
      this.el.modal.classList.remove("is-idle");
      if (dj.isMixingNow && (!tr || tr.phase !== "mixing")) {
        const next = dj.getUpNextTrack();
        if (dj.currentTrack?.cover) this.el.mixOutCover.src = `./${dj.currentTrack.cover}`;
        if (next?.cover) this.el.mixInCover.src = `./${next.cover}`;
        this.el.mixPair.textContent = `${dj.currentTrack?.title || "Actual"} → ${next?.title || "Siguiente"}`;
        this.el.mixFx.textContent = "Cargando pistas para mezclar...";
        this.el.mixPct.textContent = "...";
        this.el.mixFill.style.width = "16%";
        this.el.mixBeatLed.classList.remove("pulse");
      } else {
        if (tr.outTrack?.cover) this.el.mixOutCover.src = `./${tr.outTrack.cover}`;
        if (tr.inTrack?.cover) this.el.mixInCover.src = `./${tr.inTrack.cover}`;
        this.el.mixPair.textContent = `${tr.outTrack?.title || "Saliente"} → ${tr.inTrack?.title || "Entrante"}`;
        const barTag = tr.barIndex > 0 ? `Compás ${tr.barIndex} de ${tr.bars} · ` : "";
        this.el.mixFx.textContent = `${barTag}${tr.fxLabel}`;
        const pct = Math.round(tr.progress * 100);
        this.el.mixPct.textContent = `${pct}%`;
        this.el.mixFill.style.width = `${pct}%`;
        this.el.mixBeatLed.classList.toggle("pulse", tr.beatPhase < 0.35);
      }
      return;
    }

    const song = this.displayedSong();
    const nextTrack = dj.getUpNextTrack();
    this.el.fxTag.textContent = FX_SHORT_LABELS[dj.fxMode] || "FX: Auto";

    if (dj.interludeReady) {
      this.el.nextTitle.textContent = `Intermedio: ${dj.interludeReady.interlude.title}`;
      this.el.mixCountdown.textContent = `Listo · Bloque ${dj.interludeReady.nextBlockId}`;
    } else if (nextTrack) {
      this.el.nextTitle.textContent = `Sigue: ${nextTrack.title}`;
      if (song && dj.currentTrack?.id === song.id && dj.isMixAllowedForTrack(song) && dj.continuous) {
        const ts = dj.getTransitionStartTime(song, dj.getActiveTransitionConfig(), nextTrack);
        const rem = Math.max(0, ts - posSec);
        if (rem <= 0.5) {
          this.el.mixCountdown.textContent = "Mezclando...";
        } else if (tr && tr.phase === "pending" && tr.rampProgress > 0) {
          this.el.mixCountdown.textContent = `Igualando pulso · ${fmtTime(rem)}`;
        } else {
          this.el.mixCountdown.textContent = `Mezcla en ${fmtTime(rem)}`;
        }
      } else if (song) {
        const end = this.segmentEnd(song);
        this.el.mixCountdown.textContent = dj.continuous ? `Sigue en ${fmtTime(Math.max(0, end - posSec))}` : "En espera";
      }
    } else if (song) {
      this.el.nextTitle.textContent = song.blockTitle || `Bloque ${song.block}`;
      this.el.mixCountdown.textContent = "Último tema del bloque";
    }
  }

  tick(posSec, forceScroll = false, nowMs = performance.now()) {
    if (!this.isOpen) return;
    if (!this.isScrubbing) {
      this.renderTimeline(posSec);
    }
    this.renderMixHud(posSec);
    this.drawSpectrum(nowMs);

    if (this.manualScrollUntil > 0 && Date.now() > this.manualScrollUntil) {
      this.manualScrollUntil = 0;
      this.el.syncFollow?.classList.add("hidden");
    }

    const song = this.displayedSong();
    const sameTrack = song && this.app.dj.currentTrack?.id === song.id;
    const isPlaying = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);
    this.el.coverWrap?.classList.toggle("is-playing", isPlaying);

    if (
      this.midiVisVisible &&
      this.el.midiRollWrap &&
      !this.el.midiRollWrap.classList.contains("hidden") &&
      this.midiRoll?.data
    ) {
      const showPos = this.isScrubbing ? this.scrubOffset : (sameTrack ? posSec : 0);
      this.midiRoll.render(showPos, nowMs, isPlaying);
    }

    if (!this.lyrics.length) return;
    const adj = sameTrack ? posSec + (this.app.offsetBySong[song.id] || 0) : 0;

    this.activeIdx = updateLyricsView(this.el.lyricsScroll, this.lyrics, isPlaying || posSec > 0 ? adj : -1, {
      isPlaying,
      forceScroll,
      manualScrollUntil: this.manualScrollUntil,
      prevActiveIdx: this.activeIdx,
      centerRatio: 0.4,
      lineClass: "fs-line",
    });
  }
}
