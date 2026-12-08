import { isAndroidDevice, isIOSDevice, loadJsonStorage, loadSimpleStorage, saveJsonStorage, saveSimpleStorage } from "./engine.js?v=44";
import { buildLyricsFragment, computePauseCountdown, parseLrc, updateLyricsView } from "./lyrics.js?v=44";
import { getVoiceDotColor, isLeadVoice, MidiRollVisualizer } from "./midi-visualizer.js?v=44";
import { createFullscreenSnow } from "./snow.js?v=44";
import { FX_LONG_LABELS, FX_MODE_ORDER, FX_SHORT_LABELS } from "./ui-live.js?v=44";
import { applyCoverAura, escapeHtml, fmtTime } from "./ui-practice.js?v=44";

const STORAGE_FS_WAVE_KEY = "enp1_noel_fs_wave_v1";
const STORAGE_FS_WAVE_SCALE_KEY = "enp1_noel_fs_wave_scale_v1";
const STORAGE_FS_WAVE_LAYERS_KEY = "enp1_noel_fs_wave_layers_v1";
const STORAGE_FS_SNOW_KEY = "enp1_noel_fs_snow_v1";

const STEM_LABELS = {
  inst: "Instrumental",
  back: "Fondo",
  lead: "Voz",
  mix: "Volumen",
};

const WAVE_LEGEND_LABELS = {
  inst: "Instrumental",
  back: "Voces de fondo",
  lead: "Voz principal",
  mix: "Audio completo",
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
    this.waveformPref = loadSimpleStorage(STORAGE_FS_WAVE_KEY) === "1";
    this.waveformVisible = this.waveformPref;
    const savedWaveScale = loadSimpleStorage(STORAGE_FS_WAVE_SCALE_KEY);
    this.waveformScaleMode = savedWaveScale === "fixed" ? "fixed" : "volume";
    const savedWaveLayers = loadJsonStorage(STORAGE_FS_WAVE_LAYERS_KEY, null);
    this.waveformLayerVis = {
      inst: savedWaveLayers?.inst !== false,
      back: savedWaveLayers?.back !== false,
      lead: savedWaveLayers?.lead !== false,
      mix: savedWaveLayers?.mix !== false,
    };
    this.waveformKeys = [];
    this.waveformDeck = null;
    const savedSnow = loadSimpleStorage(STORAGE_FS_SNOW_KEY);
    this.fsSnowMode = savedSnow === "off" || savedSnow === "constant" ? savedSnow : "music";
    this._lastWaveformDraw = 0;
    this._waveformLegendSig = "";
    this._lastDrawnStems = [];
    this._lastStemScales = {};
    this._lastFsMidiSig = "";
    this._lastPauseSig = "";
    this._lastPauseProg = "";
    this._tlCache = {};
    this._zoneCache = {};

    this.el = {
      modal: document.getElementById("fullscreen-modal"),
      bgCover: document.getElementById("fs-bg-cover"),
      snowCanvas: document.getElementById("fs-snow-canvas"),
      coverWrap: document.getElementById("fs-cover-wrap"),
      cover: document.getElementById("fs-cover"),
      title: document.getElementById("fs-title"),
      sub: document.getElementById("fs-sub"),
      audienceNext: document.getElementById("fs-audience-next"),
      vinylOverlay: document.getElementById("fs-vinyl-overlay"),
      btnMidiVis: document.getElementById("fs-btn-midi-vis"),
      optionsMenu: document.getElementById("fs-options-menu"),
      volumeMenu: document.getElementById("fs-volume-menu"),
      btnWaveform: document.getElementById("fs-btn-waveform"),
      spectrumSubopts: document.getElementById("fs-spectrum-subopts"),
      btnWaveScaleVol: document.getElementById("fs-wave-scale-vol"),
      btnWaveScaleFix: document.getElementById("fs-wave-scale-fix"),
      optWaveLayers: document.getElementById("fs-opt-wave-layers"),
      waveformStage: document.getElementById("fs-waveform-stage"),
      waveformCanvas: document.getElementById("fs-waveform-canvas"),
      legendWrap: document.getElementById("fs-waveform-legend-wrap"),
      waveformLegend: document.getElementById("fs-waveform-legend"),
      waveformStatus: document.getElementById("fs-waveform-status"),
      btnPhonetics: document.getElementById("fs-btn-phonetics"),
      btnSnowOff: document.getElementById("fs-snow-off"),
      btnSnowConst: document.getElementById("fs-snow-const"),
      btnSnowMusic: document.getElementById("fs-snow-music"),
      btnInterlude: document.getElementById("fs-btn-interlude"),
      btnClose: document.getElementById("fs-close"),
      mixHud: document.getElementById("fs-mix-hud"),
      practiceBlockCard: document.getElementById("fs-practice-block-card"),
      practiceBlockMsg: document.getElementById("fs-prac-block-msg"),
      btnPracticeStay: document.getElementById("fs-btn-prac-stay"),
      btnPracticeNext: document.getElementById("fs-btn-prac-next"),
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
      pauseCountdown: document.getElementById("fs-pause-countdown"),
      lyricsScroll: document.getElementById("fs-lyrics-scroll"),
      syncFollow: document.getElementById("fs-sync-follow"),
      attribution: document.getElementById("fs-attribution"),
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

    this.fsSnow = createFullscreenSnow(this.el.snowCanvas, () => this.getSnowAudioState());
    if (isAndroidDevice) this.fsSnowMode = "off";
    this.fsSnow.setMode(this.fsSnowMode);
    this.syncSnowButtons();

    this.wire();
  }

  wire() {
    this.el.btnClose.addEventListener("click", () => this.close());
    this.el.btnMidiVis?.addEventListener("click", () => {
      this.bumpIdle();
      this.midiVisVisible = !this.midiVisVisible;
      this.syncMidiVisualizer(this.displayedSong());
    });
    this.el.btnWaveform?.addEventListener("click", () => this.toggleWaveform());
    this.el.btnWaveScaleVol?.addEventListener("click", () => this.setWaveformScaleMode("volume"));
    this.el.btnWaveScaleFix?.addEventListener("click", () => this.setWaveformScaleMode("fixed"));
    this.el.btnPhonetics.addEventListener("click", () => {
      this.bumpIdle();
      this.app.togglePhonetics();
      this.renderLyrics(true);
    });
    this.el.btnSnowOff?.addEventListener("click", () => this.setFsSnowMode("off"));
    this.el.btnSnowConst?.addEventListener("click", () => this.setFsSnowMode("constant"));
    this.el.btnSnowMusic?.addEventListener("click", () => this.setFsSnowMode("music"));
    this.el.btnInterlude.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.playInterludeNow();
      this.closeOptionsMenu();
    });
    this.el.btnPracticeNext?.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.confirmPracticeNextBlock();
    });
    this.el.btnPracticeStay?.addEventListener("click", () => {
      this.bumpIdle();
      this.app.dj.dismissPracticeBlockPrompt();
    });

    this.el.optionsMenu?.addEventListener("toggle", () => {
      if (this.el.optionsMenu.open) {
        this.closeVolumeMenu();
        this.setDrawerOpen(false);
      }
      this.bumpIdle();
    });
    this.el.volumeMenu?.addEventListener("toggle", () => {
      if (this.el.volumeMenu.open) {
        this.closeOptionsMenu();
        this.setDrawerOpen(false);
      }
      this.bumpIdle();
    });
    this.el.btnPlay.addEventListener("click", async () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      if (this.customSong && this.app.dj.currentTrack?.id !== this.customSong.id) {
        const target = this.customSong;
        this.customSong = null;
        this.app.markAudioSession("practice");
        await this.app.dj.selectTrack(target, { autoPlay: true, fromGesture: true, resetQueue: true });
        return;
      }
      this.app.dj.playOrResume();
    });
    this.el.btnPrev.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.customSong = null;
      this.app.skipPrev();
    });
    this.el.btnNext.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.customSong = null;
      this.app.skipNext();
    });
    this.el.btnMixNow.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.customSong = null;
      this.app.engine.ensureContext(true);
      this.app.dj.mixNow({ phraseAligned: true });
    });

    this.el.btnMixes.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.app.dj.setMixes(!this.app.dj.mixes);
      this.syncMixControls();
    });
    this.el.btnFx.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      const idx = FX_MODE_ORDER.indexOf(this.app.dj.fxMode);
      const next = FX_MODE_ORDER[(idx + 1) % FX_MODE_ORDER.length];
      this.app.dj.setFxMode(next);
      this.syncMixControls();
      this.app.showToast(FX_LONG_LABELS[next]);
    });
    this.el.btnMixer.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      const nextOpen = !this.drawerOpen;
      if (nextOpen) {
        this.closeOptionsMenu();
        this.closeVolumeMenu();
      }
      this.setDrawerOpen(nextOpen);
      this.bumpIdle();
    });
    this.el.btnLrcMinus?.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.app.changeLrcOffset(-0.5);
    });
    this.el.btnLrcPlus?.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      this.bumpIdle();
      this.app.changeLrcOffset(0.5);
    });
    this.el.syncFollow?.addEventListener("click", () => {
      this.manualScrollUntil = 0;
      this.el.syncFollow.classList.add("hidden");
      this.bumpIdle();
      this.tick(this.app.currentPosition(), true);
    });

    // Cerrar popovers al tocar fuera de ellos
    this.el.modal.addEventListener("pointerdown", (e) => {
      if (this.el.optionsMenu?.open && !e.target.closest("#fs-options-menu")) {
        this.closeOptionsMenu();
      }
      if (this.el.volumeMenu?.open && !e.target.closest("#fs-volume-menu")) {
        this.closeVolumeMenu();
      }
      if (window.innerWidth <= 640 && this.el.legendWrap?.open && !e.target.closest("#fs-waveform-legend-wrap")) {
        this.el.legendWrap.open = false;
      }
      this.bumpIdle();
    }, { passive: true });

    // Tap empty background to toggle controls
    this.el.modal.addEventListener("click", (e) => {
      if (e.target.closest(".fs-line, .fs-top, #fs-mix-hud, #fs-practice-block-card, #fs-midi-roll-wrap, #fs-waveform-legend-wrap, #fs-controls, details, summary, .fs-options-panel, .fs-volume-row, button, input")) return;
      if (this.el.modal.classList.contains("is-idle")) {
        this.bumpIdle();
      } else if (!this.hasOpenPopover()) {
        if (this.idleTimer) {
          clearTimeout(this.idleTimer);
          this.idleTimer = null;
        }
        this.el.modal.classList.add("is-idle");
      }
    });

    const markTouch = () => this.bumpIdle();
    this.el.modal.addEventListener("pointermove", markTouch, { passive: true });
    window.addEventListener(
      "resize",
      () => {
        if (this.isOpen && this.waveformVisible && this.el.legendWrap && window.innerWidth > 640) {
          this.el.legendWrap.open = true;
        }
      },
      { passive: true }
    );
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
      if (this.app.sync?.role === "audience") return;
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
      if (this.app.sync?.role === "audience") return;
      if (!this.isScrubbing) return;
      this.isScrubbing = false;
      try {
        this.el.seekTrack.releasePointerCapture(e.pointerId);
      } catch {}
      const song = this.displayedSong();
      if (song && this.app.dj.currentTrack?.id === song.id) {
        this.app.dj.seekActive(this.scrubOffset);
      } else if (song && this.customSong && this.app.dj.currentTrack?.id !== song.id) {
        this.customSong = null;
        this.app.markAudioSession("practice");
        this.app.dj.selectTrack(song, {
          autoPlay: true,
          startAtSec: this.scrubOffset,
          fromGesture: true,
          resetQueue: true,
        });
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

  hasOpenPopover() {
    return Boolean(
      this.drawerOpen ||
      this.el.optionsMenu?.open ||
      this.el.volumeMenu?.open ||
      (window.innerWidth <= 640 && this.el.legendWrap?.open) ||
      this.app.dj?.practiceBlockPrompt
    );
  }

  closeAllPopovers() {
    this.closeOptionsMenu();
    this.closeVolumeMenu();
    this.setDrawerOpen(false);
    this.bumpIdle();
  }

  setDrawerOpen(open) {
    this.drawerOpen = Boolean(open);
    this.el.mixerDrawer?.classList.toggle("hidden", !this.drawerOpen);
    this.el.modal?.classList.toggle("has-drawer-open", this.drawerOpen);
    this.el.btnMixer?.setAttribute("aria-pressed", this.drawerOpen ? "true" : "false");
  }

  bumpIdle() {
    this.el.modal.classList.remove("is-idle");
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const activeMix = Boolean(this.app.dj?.isMixingNow || this.app.engine?.transition);
    if (
      this.app.engine.activeDeck?.isPlaying &&
      this.isOpen &&
      !this.hasOpenPopover() &&
      !this.isScrubbing &&
      !activeMix
    ) {
      this.idleTimer = setTimeout(() => {
        const stillMixing = Boolean(this.app.dj?.isMixingNow || this.app.engine?.transition);
        if (
          this.isOpen &&
          this.app.engine.activeDeck?.isPlaying &&
          !this.hasOpenPopover() &&
          !stillMixing
        ) {
          this.el.modal.classList.add("is-idle");
        }
      }, 4200);
    }
  }

  syncSnowButtons() {
    this.el.btnSnowOff?.setAttribute("aria-pressed", this.fsSnowMode === "off" ? "true" : "false");
    this.el.btnSnowConst?.setAttribute("aria-pressed", this.fsSnowMode === "constant" ? "true" : "false");
    this.el.btnSnowMusic?.setAttribute("aria-pressed", this.fsSnowMode === "music" ? "true" : "false");
  }

  setFsSnowMode(nextMode) {
    this.bumpIdle();
    const clean = nextMode === "off" || nextMode === "constant" ? nextMode : "music";
    this.fsSnowMode = clean;
    saveSimpleStorage(STORAGE_FS_SNOW_KEY, clean);
    this.syncSnowButtons();
    this.fsSnow?.setMode(clean);
    if (this.isOpen && clean !== "off") {
      this.fsSnow?.start();
    }
  }

  getSnowAudioState() {
    const song = this.displayedSong();
    const active = this.app.engine.activeDeck;
    const matches = active && !active.disposed && active.track?.id === song?.id;
    const localPlaying = Boolean(matches && active.isPlaying);
    const followSync = Boolean(song && !localPlaying && this.app.sync?.isFollowingTrack?.(song.id));
    const isPlaying = localPlaying || Boolean(followSync && this.app.sync.remoteState?.isPlaying);
    const pos = this.isScrubbing
      ? this.scrubOffset
      : followSync
        ? this.app.sync.getInterpolatedPosition()
        : matches
          ? active.currentSongTime()
          : 0;
    const bpm = parseFloat(song?.bpm) || Number(song?.metronome?.bpm) || 95;
    const rate = matches ? (active.currentRate() || 1) : 1;
    const beatPhase = isPlaying ? (((pos * (bpm * rate / 60)) % 1) + 1) % 1 : 0;

    let energy = 0;
    const peaksMap = matches ? active.waveformPeaks : null;
    if (isPlaying && peaksMap) {
      const duration = Math.max(0.1, active.effectiveDuration?.() || active.decodedDuration || song?.duration || 1);
      const keys = Object.keys(peaksMap);
      let sum = 0;
      let count = 0;
      for (const key of keys) {
        const peaks = peaksMap[key];
        if (!peaks?.length) continue;
        const idx = Math.max(0, Math.min(peaks.length - 1, Math.round((pos / duration) * (peaks.length - 1))));
        const gain = song ? this.app.engine.getEffectiveStemGain(song, key) : 1;
        sum += (peaks[idx] || 0) * Math.min(1.2, gain);
        count++;
      }
      if (count > 0) {
        energy = Math.min(1, (sum / count) * 1.48);
      }
    }
    if (isPlaying && energy === 0) {
      energy = 0.25 + 0.35 * Math.pow(Math.max(0, 1 - beatPhase * 2), 2);
    }
    return { isPlaying, energy, beatPhase, bpm: bpm * rate };
  }

  async open(optionalSong = null, preloadedLyrics = null) {
    this.isOpen = true;
    this.drawerOpen = false;
    this.el.mixerDrawer.classList.add("hidden");
    this.el.btnMixer.setAttribute("aria-pressed", "false");
    this.customSong = optionalSong?.id !== this.app.dj.currentTrack?.id ? optionalSong : null;
    this.trackId = null;
    this.el.modal.classList.remove("hidden", "is-idle");
    document.body.classList.add("has-fullscreen");

    await this.syncWithTrack(preloadedLyrics);
    this.app.refreshVolumeUI?.();
    this.syncSnowButtons();
    if (this.fsSnowMode !== "off" && !isAndroidDevice) {
      this.fsSnow?.start();
    }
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
    this.closeAllPopovers();
    if (this.el.legendWrap) this.el.legendWrap.open = false;
    this.el.modal.classList.remove("has-spectrum-active", "has-drawer-open", "has-centered-midi");
    this.el.waveformStage?.classList.add("hidden");
    this.el.legendWrap?.classList.add("hidden");
    this.el.practiceBlockCard?.classList.add("hidden");
    this.updatePauseCountdown(null);
    this.fsSnow?.stop();
    this.waveformDeck = null;
  }

  displayedSong() {
    return this.customSong || this.app.dj.currentTrack;
  }

  waveformStemKeys(song) {
    const available = new Set((song?.stems || []).map((stem) => stem.key));
    return ["inst", "back", "lead", "mix"].filter((key) => available.has(key));
  }

  updateWaveformButtons() {
    const pressed = this.waveformVisible ? "true" : "false";
    this.el.btnWaveform?.setAttribute("aria-pressed", pressed);
  }

  toggleWaveform() {
    if (this.waveformKeys.length < 1) return;
    this.bumpIdle();
    this.waveformPref = !this.waveformVisible;
    this.waveformVisible = this.waveformPref;
    saveSimpleStorage(STORAGE_FS_WAVE_KEY, this.waveformPref ? "1" : "0");
    this.applySpectrumState();
    this.app.wakeTickLoop?.();
  }

  setWaveformScaleMode(mode) {
    this.bumpIdle();
    this.waveformScaleMode = mode === "fixed" ? "fixed" : "volume";
    saveSimpleStorage(STORAGE_FS_WAVE_SCALE_KEY, this.waveformScaleMode);
    this.syncWaveformControlsUI();
    if (this.waveformVisible) {
      this.drawWaveform(this.app.currentPosition(), performance.now(), true);
    }
  }

  toggleWaveformScaleMode() {
    this.setWaveformScaleMode(this.waveformScaleMode === "fixed" ? "volume" : "fixed");
  }

  toggleWaveformLayer(stemKey) {
    if (!stemKey || !["inst", "back", "lead", "mix"].includes(stemKey)) return;
    this.bumpIdle();
    this.waveformLayerVis[stemKey] = !(this.waveformLayerVis[stemKey] !== false);
    saveJsonStorage(STORAGE_FS_WAVE_LAYERS_KEY, this.waveformLayerVis);
    if (!this.waveformVisible && this.waveformKeys.length >= 1) {
      this.waveformPref = true;
      this.waveformVisible = true;
      saveSimpleStorage(STORAGE_FS_WAVE_KEY, "1");
      this.applySpectrumState();
      this.app.wakeTickLoop?.();
      return;
    }
    this.syncWaveformControlsUI();
    if (this.waveformVisible) {
      this.drawWaveform(this.app.currentPosition(), performance.now(), true);
    }
  }

  renderWaveformControls(keys) {
    const canShow = keys.length >= 1;
    const isFixed = this.waveformScaleMode === "fixed";

    if (this.el.waveformLegend) {
      this.el.waveformLegend.innerHTML = keys
        .map((key) => {
          const on = this.waveformLayerVis[key] !== false;
          return `<button class="fs-waveform-key${on ? "" : " is-off"}" type="button" data-stem="${key}" aria-pressed="${on ? "true" : "false"}" title="Activar o desactivar espectro de ${WAVE_LEGEND_LABELS[key]}">${WAVE_LEGEND_LABELS[key]}</button>`;
        })
        .join("") +
        `<button class="fs-waveform-scale-chip" type="button" aria-pressed="${isFixed ? "true" : "false"}" title="Alternar entre escala según volumen o siempre visible aunque esté muteada">${isFixed ? "Escala: Visible en mute" : "Escala: Según volumen"}</button>`;

      this.el.waveformLegend.querySelectorAll(".fs-waveform-key").forEach((btn) => {
        btn.addEventListener("click", () => this.toggleWaveformLayer(btn.dataset.stem));
      });
      this.el.waveformLegend.querySelector(".fs-waveform-scale-chip")?.addEventListener("click", () => {
        this.toggleWaveformScaleMode();
      });
    }

    if (this.el.optWaveLayers) {
      if (!canShow) {
        this.el.optWaveLayers.innerHTML = "";
      } else {
        this.el.optWaveLayers.innerHTML = keys
          .map((key) => {
            const on = this.waveformLayerVis[key] !== false;
            return `<button class="fs-opt-layer-chip${on ? "" : " is-off"}" type="button" data-stem="${key}" aria-pressed="${on ? "true" : "false"}"><span class="fs-opt-layer-dot" data-stem="${key}"></span><span>${STEM_LABELS[key] || WAVE_LEGEND_LABELS[key]}</span></button>`;
          })
          .join("");
        this.el.optWaveLayers.querySelectorAll(".fs-opt-layer-chip").forEach((btn) => {
          btn.addEventListener("click", () => this.toggleWaveformLayer(btn.dataset.stem));
        });
      }
    }
    this.syncWaveformControlsUI();
  }

  syncWaveformControlsUI() {
    const canShow = this.waveformKeys.length >= 1;
    const isFixed = this.waveformScaleMode === "fixed";
    this.el.spectrumSubopts?.classList.toggle("hidden", !canShow);
    this.el.btnWaveScaleVol?.setAttribute("aria-pressed", !isFixed ? "true" : "false");
    this.el.btnWaveScaleFix?.setAttribute("aria-pressed", isFixed ? "true" : "false");

    const scaleChip = this.el.waveformLegend?.querySelector(".fs-waveform-scale-chip");
    if (scaleChip) {
      scaleChip.setAttribute("aria-pressed", isFixed ? "true" : "false");
      scaleChip.textContent = isFixed ? "Escala: Visible en mute" : "Escala: Según volumen";
    }

    [this.el.waveformLegend, this.el.optWaveLayers].forEach((wrap) => {
      wrap?.querySelectorAll("[data-stem]").forEach((btn) => {
        if (!btn.matches("button")) return;
        const on = this.waveformLayerVis[btn.dataset.stem] !== false;
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.classList.toggle("is-off", !on);
      });
    });

    this.el.legendWrap?.querySelectorAll("[data-dot-stem]").forEach((dot) => {
      const k = dot.getAttribute("data-dot-stem");
      const avail = this.waveformKeys.includes(k);
      const on = avail && this.waveformLayerVis[k] !== false;
      dot.classList.toggle("hidden", !avail);
      dot.classList.toggle("is-off", !on);
    });
  }

  waveformWindowSec(w) {
    return w < 640 ? 7.0 : 9.8;
  }

  waveformPlayheadFrac(w) {
    return w < 640 ? 0.58 : 0.62;
  }

  isCenteredMidiActive() {
    return Boolean(
      this.isOpen &&
      this.waveformKeys.length >= 1 &&
      this.waveformVisible &&
      this.midiVisVisible &&
      this.el.midiRollWrap &&
      !this.el.midiRollWrap.classList.contains("hidden")
    );
  }

  syncCenteredMidiLayout() {
    this.el.modal?.classList.toggle("has-centered-midi", this.isCenteredMidiActive());
  }

  getSyncedMidiViewport() {
    if (
      !this.waveformVisible ||
      this.waveformKeys.length < 1 ||
      !this.el.waveformCanvas ||
      !this.el.midiRollCanvas ||
      this.el.waveformStage?.classList.contains("hidden")
    ) {
      return null;
    }
    const waveRect = this.el.waveformCanvas.getBoundingClientRect();
    const midiRect = this.el.midiRollCanvas.getBoundingClientRect();
    if (waveRect.width <= 40 || midiRect.width <= 40) return null;
    const windowSec = this.waveformWindowSec(waveRect.width);
    const wavePlayheadX = waveRect.width * this.waveformPlayheadFrac(waveRect.width);
    return {
      playheadX: waveRect.left + wavePlayheadX - midiRect.left,
      pxPerSec: waveRect.width / windowSec,
    };
  }

  updatePauseCountdown(info) {
    const el = this.el.pauseCountdown;
    if (!el) return;
    if (!info || !info.active) {
      if (this._lastPauseSig !== "") {
        this._lastPauseSig = "";
        this._lastPauseProg = "";
        el.classList.add("hidden");
        el.classList.remove("is-long");
        el.innerHTML = "";
      }
      return;
    }
    const sig = `${info.count}|${info.unit}|${info.isLong ? 1 : 0}|${info.nextSection}`;
    if (sig !== this._lastPauseSig) {
      this._lastPauseSig = sig;
      el.classList.remove("hidden");
      el.classList.toggle("is-long", Boolean(info.isLong));
      const lead = info.nextSection
        ? `Entra · ${escapeHtml(info.nextSection)}`
        : "Siguiente verso en";
      el.innerHTML = `
        <span class="cd-lead">${lead}</span>
        <span class="cd-main"><strong class="cd-num">${info.count}</strong> <span class="cd-unit">${escapeHtml(info.unit)}</span></span>
        <span class="cd-bar"><span class="cd-bar-fill"></span></span>
      `;
    }
    const progPct = `${Math.round(info.progress * 100)}%`;
    if (progPct !== this._lastPauseProg) {
      this._lastPauseProg = progPct;
      el.style.setProperty("--cd-prog", progPct);
    }
  }

  applySpectrumState() {
    const showWave = this.waveformKeys.length >= 1 && this.waveformVisible;
    this.updateWaveformButtons();
    this.el.modal.classList.toggle("has-spectrum-active", showWave);
    this.el.waveformStage?.classList.toggle("hidden", !showWave);
    this.el.legendWrap?.classList.toggle("hidden", !showWave);
    if (this.el.legendWrap) {
      this.el.legendWrap.open = Boolean(showWave && window.innerWidth > 640);
    }
    this.syncCenteredMidiLayout();
    this.syncWaveformControlsUI();
    if (showWave) {
      this.syncWaveformDeck();
      this.drawWaveform(this.app.currentPosition(), performance.now(), true);
    }
    requestAnimationFrame(() => {
      if (!this.isOpen) return;
      this.syncCenteredMidiLayout();
      if (this.midiVisVisible && this.midiRoll?.data) {
        this.midiRoll.ensureSize();
        this.midiRoll.forceRedraw();
        this.midiRoll.render(
          this.app.currentPosition(),
          performance.now(),
          Boolean(this.app.engine.activeDeck?.isPlaying),
          this.getSyncedMidiViewport()
        );
      }
      if (this.lyrics.length) {
        this.tick(this.app.currentPosition(), true);
      }
    });
  }

  syncWaveformUI(song) {
    const keys = this.waveformStemKeys(song);
    const canShow = keys.length >= 1;
    const legendSig = keys.join("|");
    this.waveformKeys = keys;
    this.el.btnWaveform?.classList.toggle("hidden", !canShow);

    if (this._waveformLegendSig !== legendSig) {
      this._waveformLegendSig = legendSig;
      this.renderWaveformControls(keys);
    } else {
      this.syncWaveformControlsUI();
    }

    if (!canShow) {
      this.waveformVisible = false;
      this.waveformDeck = null;
    } else {
      this.waveformVisible = this.waveformPref;
    }
    this.applySpectrumState();
  }

  syncWaveformDeck() {
    const song = this.displayedSong();
    const active = this.app.engine.activeDeck;
    const matches = active && !active.disposed && active.track?.id === song?.id;
    this.waveformDeck = matches ? active : null;
    return this.waveformDeck;
  }

  drawWaveform(posSec = 0, nowMs = performance.now(), force = false) {
    const canvas = this.el.waveformCanvas;
    if (!this.waveformVisible || !canvas || this.el.waveformStage?.classList.contains("hidden")) return;
    const minDeltaMs = isAndroidDevice ? 50 : isIOSDevice ? 38 : 32;
    if (!force && nowMs - this._lastWaveformDraw < minDeltaMs) return;
    this._lastWaveformDraw = nowMs;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = isAndroidDevice
      ? 1
      : isIOSDevice
        ? Math.min(1.25, window.devicePixelRatio || 1)
        : Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const deck = this.syncWaveformDeck();
    const song = this.displayedSong();
    const hasPeaks = this.waveformKeys.some((key) => deck?.waveformPeaks?.[key]?.length);
    const activeKeys = this.waveformKeys.filter((key) => this.waveformLayerVis[key] !== false);
    if (this.el.waveformStatus) {
      const status = !deck
        ? "Reproduce esta canción para cargar el espectro."
        : !hasPeaks
          ? "Preparando espectro de audio…"
          : activeKeys.length === 0
            ? "Todas las capas del espectro están ocultas."
            : "";
      this.el.waveformStatus.textContent = status;
      this.el.waveformStatus.classList.toggle("hidden", !status);
    }
    this._lastDrawnStems = [];
    this._lastStemScales = {};
    if (!deck || !hasPeaks) return;

    const duration = Math.max(0.1, deck.effectiveDuration?.() || deck.decodedDuration || song?.duration || 1);
    const w = rect.width;
    const h = rect.height;
    const centerY = h * 0.5;
    const windowSec = this.waveformWindowSec(w);
    // Cabezal unificado con el MIDI, ligeramente recorrido a la izquierda para dar aire adelante
    const playheadX = w * this.waveformPlayheadFrac(w);
    const stepPx = isAndroidDevice ? 4 : 2;

    // Marcas rítmicas verticales discretas cada 1s / 4s que acompañan el avance de las ondas
    const secStart = Math.max(0, Math.ceil(posSec - (playheadX / w) * windowSec));
    const secEnd = Math.min(Math.floor(duration), Math.floor(posSec + ((w - playheadX) / w) * windowSec));
    for (let s = secStart; s <= secEnd; s++) {
      const gx = playheadX + ((s - posSec) / windowSec) * w;
      if (gx < 18 || gx > w - 12) continue;
      const major = s % 4 === 0;
      ctx.strokeStyle = major ? "rgba(186, 224, 255, 0.14)" : "rgba(154, 204, 250, 0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, h * (major ? 0.14 : 0.24));
      ctx.lineTo(gx, h * (major ? 0.86 : 0.76));
      ctx.stroke();
    }

    // Eje horizontal único luminoso compartido por todas las ondas encimadas
    const axisGrad = ctx.createLinearGradient(0, 0, w, 0);
    axisGrad.addColorStop(0, "rgba(180, 218, 255, 0.06)");
    axisGrad.addColorStop(Math.max(0.1, Math.min(0.88, playheadX / w)), "rgba(218, 240, 255, 0.34)");
    axisGrad.addColorStop(1, "rgba(180, 218, 255, 0.12)");
    ctx.strokeStyle = axisGrad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(w, centerY);
    ctx.stroke();

    if (activeKeys.length === 0) return;

    const layerStyles = {
      inst: {
        ampRatio: 0.48,
        futureInner: "rgba(38, 122, 232, 0.18)",
        futureEdge: "rgba(74, 162, 255, 0.44)",
        pastInner: "rgba(38, 122, 232, 0.10)",
        pastEdge: "rgba(56, 132, 218, 0.25)",
        stroke: "rgba(126, 194, 255, 0.66)",
        lineW: 1.05,
        glowRgb: "64, 152, 255",
      },
      back: {
        ampRatio: 0.40,
        futureInner: "rgba(72, 186, 255, 0.20)",
        futureEdge: "rgba(118, 214, 255, 0.48)",
        pastInner: "rgba(72, 186, 255, 0.11)",
        pastEdge: "rgba(96, 188, 248, 0.27)",
        stroke: "rgba(176, 232, 255, 0.76)",
        lineW: 1.15,
        glowRgb: "110, 204, 255",
      },
      lead: {
        ampRatio: 0.34,
        futureInner: "rgba(232, 246, 255, 0.24)",
        futureEdge: "rgba(255, 255, 255, 0.52)",
        pastInner: "rgba(232, 246, 255, 0.13)",
        pastEdge: "rgba(244, 250, 255, 0.30)",
        stroke: "rgba(255, 255, 255, 0.90)",
        lineW: 1.55,
        glowRgb: "238, 247, 255",
      },
      mix: {
        ampRatio: 0.46,
        futureInner: "rgba(56, 152, 248, 0.20)",
        futureEdge: "rgba(116, 206, 255, 0.50)",
        pastInner: "rgba(42, 126, 224, 0.11)",
        pastEdge: "rgba(84, 168, 242, 0.28)",
        stroke: "rgba(218, 242, 255, 0.84)",
        lineW: 1.35,
        glowRgb: "120, 206, 255",
      },
    };

    const samplePeakAt = (peaks, t) => {
      if (t < 0 || t > duration) return 0;
      const fIdx = (t / duration) * (peaks.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(peaks.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const v0 = peaks[i0] || 0;
      const v1 = peaks[i1] || 0;
      return v0 + (v1 - v0) * frac;
    };

    const cols = Math.floor(w / stepPx) + 1;
    const xs = new Float32Array(cols);
    const halfHs = new Float32Array(cols);
    const playAnchors = [];
    let liveEnergy = 0;

    for (const key of activeKeys) {
      const peaks = deck.waveformPeaks?.[key];
      if (!peaks?.length) continue;
      const style = layerStyles[key] || layerStyles.inst;
      const effGain = song ? this.app.engine.getEffectiveStemGain(song, key) : 1;
      const gainScale =
        this.waveformScaleMode === "fixed"
          ? 1.0
          : effGain <= 0.001
            ? 0
            : Math.min(1.2, effGain);
      this._lastStemScales[key] = gainScale;
      if (gainScale <= 0.001) continue;
      this._lastDrawnStems.push(key);
      const maxAmp = h * style.ampRatio * gainScale;
      const curRaw = samplePeakAt(peaks, posSec);
      const curAmp = Math.max(1.5, Math.pow(Math.max(0.012, curRaw), 0.78) * maxAmp);
      liveEnergy += curRaw * gainScale;
      playAnchors.push({ amp: curAmp, rgb: style.glowRgb, isLead: key === "lead" });

      for (let i = 0; i < cols; i++) {
        const x = Math.min(w, i * stepPx);
        xs[i] = x;
        const songT = posSec + ((x - playheadX) / w) * windowSec;
        if (songT < 0 || songT > duration) {
          halfHs[i] = 0;
          continue;
        }
        const raw = samplePeakAt(peaks, songT);
        const shaped = Math.pow(Math.max(0.012, raw), 0.78);
        const edgeFade = Math.min(1, x / 22, (w - x) / 22);
        halfHs[i] = Math.max(1.2, shaped * maxAmp * edgeFade);
      }

      const traceEnvelope = () => {
        ctx.beginPath();
        ctx.moveTo(xs[0], centerY - halfHs[0]);
        for (let i = 1; i < cols; i++) {
          ctx.lineTo(xs[i], centerY - halfHs[i]);
        }
        for (let i = cols - 1; i >= 0; i--) {
          ctx.lineTo(xs[i], centerY + halfHs[i]);
        }
        ctx.closePath();
      };

      let pastFill = style.pastEdge;
      let futureFill = style.futureEdge;
      let lineStroke = style.stroke;
      if (!isAndroidDevice) {
        const pastGrad = ctx.createLinearGradient(0, centerY - maxAmp, 0, centerY + maxAmp);
        pastGrad.addColorStop(0, style.pastEdge);
        pastGrad.addColorStop(0.5, style.pastInner);
        pastGrad.addColorStop(1, style.pastEdge);
        pastFill = pastGrad;

        const futureGrad = ctx.createLinearGradient(0, centerY - maxAmp, 0, centerY + maxAmp);
        futureGrad.addColorStop(0, style.futureEdge);
        futureGrad.addColorStop(0.5, style.futureInner);
        futureGrad.addColorStop(1, style.futureEdge);
        futureFill = futureGrad;

        const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
        strokeGrad.addColorStop(0, "rgba(186, 224, 255, 0.14)");
        strokeGrad.addColorStop(Math.max(0.1, Math.min(0.85, (playheadX - 36) / w)), style.stroke);
        strokeGrad.addColorStop(Math.min(0.98, (playheadX + 48) / w), "#ffffff");
        strokeGrad.addColorStop(1, style.stroke);
        lineStroke = strokeGrad;
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, playheadX, h);
      ctx.clip();
      traceEnvelope();
      ctx.fillStyle = pastFill;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(playheadX, 0, w - playheadX, h);
      ctx.clip();
      traceEnvelope();
      ctx.fillStyle = futureFill;
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = lineStroke;
      ctx.lineWidth = style.lineW || (key === "lead" ? 1.55 : 1.05);
      ctx.beginPath();
      ctx.moveTo(xs[0], centerY - halfHs[0]);
      for (let i = 1; i < cols; i++) ctx.lineTo(xs[i], centerY - halfHs[i]);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(xs[0], centerY + halfHs[0]);
      for (let i = 1; i < cols; i++) ctx.lineTo(xs[i], centerY + halfHs[i]);
      ctx.stroke();
    }

    const energyNorm = Math.min(1.25, liveEnergy * 0.45);
    ctx.save();
    if (!isAndroidDevice) {
      const bloomRadius = h * (0.28 + 0.12 * energyNorm);
      const orbBloom = ctx.createRadialGradient(playheadX, centerY, 4, playheadX, centerY, bloomRadius);
      orbBloom.addColorStop(0, `rgba(218, 242, 255, ${(0.24 + 0.18 * energyNorm).toFixed(3)})`);
      orbBloom.addColorStop(0.45, `rgba(92, 184, 255, ${(0.14 + 0.10 * energyNorm).toFixed(3)})`);
      orbBloom.addColorStop(1, "rgba(56, 132, 214, 0)");

      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = orbBloom;
      ctx.fillRect(Math.max(0, playheadX - bloomRadius), 0, bloomRadius * 2, h);
    }

    const glow = ctx.createLinearGradient(playheadX - 22, 0, playheadX + 22, 0);
    glow.addColorStop(0, "rgba(180, 226, 255, 0)");
    glow.addColorStop(0.5, `rgba(232, 246, 255, ${(0.22 + 0.14 * energyNorm).toFixed(3)})`);
    glow.addColorStop(1, "rgba(180, 226, 255, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(playheadX - 22, 0, 44, h);

    for (const anc of playAnchors) {
      const r = anc.isLead ? 3.2 : 2.3;
      for (const yy of [centerY - anc.amp, centerY + anc.amp]) {
        ctx.fillStyle = `rgba(${anc.rgb}, 0.34)`;
        ctx.beginPath();
        ctx.arc(playheadX, yy, r + 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(playheadX, yy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(248, 252, 255, 0.92)";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(playheadX, 8);
    ctx.lineTo(playheadX, h - 8);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    for (const dy of [8, h - 8]) {
      ctx.beginPath();
      ctx.moveTo(playheadX, dy - 4);
      ctx.lineTo(playheadX + 4, dy);
      ctx.lineTo(playheadX, dy + 4);
      ctx.lineTo(playheadX - 4, dy);
      ctx.closePath();
      ctx.fill();
    }
  }

  closeOptionsMenu() {
    if (this.el.optionsMenu) this.el.optionsMenu.open = false;
  }

  closeVolumeMenu() {
    if (this.el.volumeMenu) this.el.volumeMenu.open = false;
  }

  syncPracticeBlockPrompt() {
    const card = this.el.practiceBlockCard;
    if (!card) return;
    const dj = this.app.dj;
    const prompt = dj?.mode === "practice" ? dj.practiceBlockPrompt : null;
    if (!prompt) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    if (this.el.practiceBlockMsg) {
      this.el.practiceBlockMsg.textContent = prompt.finishedAll
        ? `Terminaste el Bloque ${prompt.finishedBlockId} (Cierre Final). ¿Quieres volver al inicio?`
        : `Terminaste el Bloque ${prompt.finishedBlockId}. ¿Continuar al Bloque ${prompt.nextBlockId}?`;
    }
    if (this.el.btnPracticeNext) {
      this.el.btnPracticeNext.textContent = prompt.finishedAll
        ? "Ir al Bloque 1"
        : `Ir al Bloque ${prompt.nextBlockId}`;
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
    if (this.customSong && this.app.dj.currentTrack?.id === this.customSong.id) {
      this.customSong = null;
    }
    const song = this.displayedSong();
    if (!song) return;
    const audience = this.app.sync?.role === "audience";
    this.el.modal.classList.toggle("is-audience", audience);
    this.el.seekTrack?.setAttribute("role", audience ? "progressbar" : "slider");
    this.el.seekTrack?.setAttribute("tabindex", audience ? "-1" : "0");
    if (audience) {
      this.el.seekTrack?.setAttribute("aria-valuemin", "0");
      this.el.seekTrack?.setAttribute("aria-valuemax", "100");
      this.el.seekTrack?.setAttribute("aria-label", "Avance de la canción");
    } else {
      this.el.seekTrack?.setAttribute("aria-label", "Progreso en pantalla completa");
    }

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

    const sameTrack = this.app.dj.currentTrack?.id === song.id;
    const localPlaying = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);
    const followSync = Boolean(!localPlaying && this.app.sync?.isFollowingTrack?.(song.id));
    const playing = localPlaying || Boolean(followSync && this.app.sync.remoteState?.isPlaying);
    this.renderVinylOverlay(song, playing);
    this.syncAudienceNext();
    applyCoverAura(this.el.coverWrap, song, playing);
    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);

    if (this.trackId === song.id && !this.lyrics.length) {
      const nextHintEl = this.el.lyricsScroll?.querySelector(".fs-vinyl-next");
      if (nextHintEl) {
        const upNext = this.app.dj.getUpNextTrack();
        nextHintEl.textContent = upNext ? `Sigue: ${upNext.title}` : "";
        nextHintEl.classList.toggle("hidden", !upNext);
      }
    }

    try {
      this.syncMixControls();
      this.syncOffsetDisplay();
      this.syncPracticeBlockPrompt();
      this.renderSliders(song);
      this.syncWaveformUI(song);
      this.renderTimeline(this.app.currentPosition());
      this.renderMixHud(this.app.currentPosition());
      this.bumpIdle();
    } catch (err) {
      console.error("Fullscreen sync subrender error:", err);
    }

    if (this.trackId !== song.id) {
      this.trackId = song.id;
      this.activeIdx = -1;
      this.manualScrollUntil = 0;
      this.updatePauseCountdown(null);
      this.el.syncFollow?.classList.add("hidden");
      this.lyrics = [];
      if (Array.isArray(preloadedLyrics) && preloadedLyrics.length > 0) {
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
          const resp = await fetch(`./${song.lrc}?v=44`);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const raw = await resp.text();
          if (this.trackId !== song.id || this.displayedSong()?.id !== song.id) return;
          this.lyrics = parseLrc(raw);
          this.renderLyrics(true);
        } catch {
          if (this.trackId !== song.id || this.displayedSong()?.id !== song.id) return;
          this.lyrics = [];
          this.renderNoLyricsScreen(song);
        }
      }
    }
  }

  renderVinylOverlay(song, isPlaying) {
    const wrap = this.el.vinylOverlay;
    if (!wrap || !song) return;
    const isInterlude = song.kind === "interlude";
    const isDance = !isInterlude && (song.block === 4 || song.block === 6);
    wrap.classList.remove("hidden");
    wrap.classList.toggle("is-dance", isDance);
    wrap.classList.toggle("is-spinning", Boolean(isPlaying));
    if (wrap.dataset.trackId === song.id) return;

    wrap.dataset.trackId = song.id;
    const cover = song.cover || "assets/icons/icon-512.png?v=44";
    wrap.innerHTML = `
      <span class="vinyl-particle vinyl-particle-a"></span><span class="vinyl-particle vinyl-particle-b"></span>
      <span class="vinyl-particle vinyl-particle-c"></span><span class="vinyl-particle vinyl-particle-d"></span>
      <div class="vinyl-disc fs-vinyl-disc">
        <div class="vinyl-grooves" aria-hidden="true"></div><div class="vinyl-sheen" aria-hidden="true"></div>
        <div class="vinyl-label-ring"><img class="vinyl-label-cover" src="./${escapeHtml(cover)}" alt="" /></div>
        <span class="vinyl-spindle" aria-hidden="true"></span>
      </div>`;
  }

  syncAudienceNext() {
    const isAudience = this.app.sync?.role === "audience";
    const nextId = this.app.sync?.remoteState?.nextTrackId;
    const next = nextId ? this.app.dj?.trackById?.get(nextId) : null;
    this.el.audienceNext?.classList.toggle("hidden", !isAudience);
    if (isAudience && this.el.audienceNext) {
      this.el.audienceNext.textContent = next ? `Sigue: ${next.title}` : "Fin del bloque";
    }
  }

  renderNoLyricsScreen(song) {
    const label = this.app.sync?.role === "audience"
      ? "No hay letra sincronizada para este tema."
      : song.kind === "interlude"
        ? "Intermedio musical"
        : "Pista instrumental";
    this.el.lyricsScroll.innerHTML = `<div class="fs-empty fs-no-lyrics">${escapeHtml(label)}</div>`;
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
        if (this.app.sync?.role === "audience") return;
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
    this.el.lyricsScroll.scrollTop = 0;
    this.activeIdx = -1;
    this.tick(this.app.currentPosition(), forceScroll);
    if (forceScroll) {
      requestAnimationFrame(() => {
        if (this.isOpen) this.tick(this.app.currentPosition(), true);
      });
    }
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
        this.drawWaveform(this.app.currentPosition(), performance.now(), true);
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
        this.drawWaveform(this.app.currentPosition(), performance.now(), true);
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
      this.syncCenteredMidiLayout();
      this.midiRoll?.setData(null);
      return;
    }

    const mg = this.app.midiGuide;
    mg.loadForTrack(song);
    this.el.btnMidiVis?.classList.remove("hidden");
    this.el.btnMidiVis?.setAttribute("aria-pressed", this.midiVisVisible ? "true" : "false");
    this.el.midiRollWrap?.classList.toggle("hidden", !this.midiVisVisible);
    this.syncCenteredMidiLayout();

    const data = mg.currentData?.id === song.id ? mg.currentData : mg.cache.get(song.id) || null;
    if (data) {
      this.midiRoll?.setData(data);
      if (this.midiVisVisible) {
        const sameTrack = this.app.dj.currentTrack?.id === song.id;
        const pos = sameTrack ? this.app.currentPosition() : 0;
        const playing = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);
        try {
          this.midiRoll?.ensureSize();
          this.midiRoll?.forceRedraw();
          this.midiRoll?.render(pos, performance.now(), playing, this.getSyncedMidiViewport());
        } catch (err) {
          console.error("Fullscreen MIDI render error:", err);
        }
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
    song.midi.voices.forEach((v, idx) => {
      const st = vState[v.key] || { enabled: true, gainPct: 100 };
      const effectiveOn = soloKey ? soloKey === v.key : st.enabled && st.gainPct > 0;
      const pctBar = Math.min(100, (st.gainPct / 150) * 100).toFixed(0);
      const dotColor = getVoiceDotColor(v, idx);
      const leadDotCls = isLeadVoice(v, idx) ? " is-lead-white" : "";
      const item = document.createElement("div");
      item.className = `fs-midi-voice-item${effectiveOn ? "" : " is-off"}`;
      item.innerHTML = `
        <button class="fs-midi-vbtn" type="button" aria-pressed="${st.enabled ? "true" : "false"}">
          <span class="midi-voice-dot${leadDotCls}" style="background:${escapeHtml(dotColor)}"></span>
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
    });
  }

  renderTimeline(posSec) {
    const song = this.displayedSong();
    if (!song) return;
    const dj = this.app.dj;
    const localMatch = dj.currentTrack?.id === song.id;
    const localPlaying = Boolean(localMatch && this.app.engine.activeDeck?.isPlaying);
    const followSync = Boolean(!localPlaying && this.app.sync?.isFollowingTrack?.(song.id));
    const sameTrack = localMatch || followSync;
    const pos = followSync ? this.app.sync.getInterpolatedPosition() : (localMatch ? posSec : 0);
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
      if (this.app.sync?.role === "audience") {
        this.el.seekTrack?.setAttribute("aria-valuenow", String(pctTenth / 10));
      }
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
    const song = this.displayedSong();
    const localMatch = Boolean(song && this.app.dj.currentTrack?.id === song.id);
    const localPlaying = Boolean(localMatch && this.app.engine.activeDeck?.isPlaying);
    const followSync = Boolean(song && !localPlaying && this.app.sync?.isFollowingTrack?.(song.id));
    const effPos = followSync ? this.app.sync.getInterpolatedPosition() : posSec;
    const sameTrack = localMatch || followSync;
    const isPlaying = localPlaying || Boolean(followSync && this.app.sync.remoteState?.isPlaying);
    this.el.attribution?.classList.toggle("hidden", !(sameTrack && isPlaying));
    this.el.vinylOverlay?.classList.toggle("is-spinning", isPlaying);
    this.syncAudienceNext();

    if (!this.isScrubbing) {
      this.renderTimeline(effPos);
    }
    this.renderMixHud(effPos);
    this.drawWaveform(this.isScrubbing ? this.scrubOffset : effPos, nowMs);

    if (this.manualScrollUntil > 0 && Date.now() > this.manualScrollUntil) {
      this.manualScrollUntil = 0;
      this.el.syncFollow?.classList.add("hidden");
    }

    this.el.coverWrap?.classList.toggle("is-playing", isPlaying);

    if (
      this.midiVisVisible &&
      this.el.midiRollWrap &&
      !this.el.midiRollWrap.classList.contains("hidden") &&
      this.midiRoll?.data
    ) {
      const showPos = this.isScrubbing ? this.scrubOffset : (sameTrack ? effPos : 0);
      try {
        this.midiRoll.render(showPos, nowMs, isPlaying, this.getSyncedMidiViewport());
      } catch {}
    }

    if (!this.lyrics.length) {
      this.el.lyricsScroll?.querySelector(".fs-vinyl-showcase")?.classList.toggle("is-spinning", isPlaying);
      this.updatePauseCountdown(null);
      return;
    }
    const activePos = sameTrack ? (this.isScrubbing ? this.scrubOffset : effPos) : 0;
    const adj = activePos + (this.app.offsetBySong[song.id] || 0);
    const pauseInfo = sameTrack && (isPlaying || activePos > 0)
      ? computePauseCountdown(this.lyrics, adj, song)
      : null;
    this.updatePauseCountdown(pauseInfo);

    const mobileCenteredMidi = window.innerWidth <= 640 && this.isCenteredMidiActive();

    this.activeIdx = updateLyricsView(
      this.el.lyricsScroll,
      this.lyrics,
      sameTrack && (isPlaying || activePos > 0) ? adj : -1,
      {
        isPlaying,
        forceScroll,
        manualScrollUntil: this.manualScrollUntil,
        prevActiveIdx: this.activeIdx,
        centerRatio: mobileCenteredMidi ? 0.42 : 0.4,
        lineClass: "fs-line",
      }
    );
  }
}
