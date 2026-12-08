import { SPEED_STEPS } from "./engine.js?v=44";
import { buildLyricsFragment, computePauseCountdown, parseLrc, updateLyricsView } from "./lyrics.js?v=44";
import { getVoiceDotColor, isLeadVoice, MidiRollVisualizer } from "./midi-visualizer.js?v=44";
import { renderStructuredProgram } from "./program-view.js?v=44";

export function applyCoverAura(wrapEl, song, isPlaying = false) {
  if (!wrapEl) return;
  if (song?.cover) {
    wrapEl.style.setProperty("--cover-img", `url("./${song.cover}")`);
  }
  wrapEl.style.setProperty("--cover-accent", song?.accent || "#286ba6");
  wrapEl.classList.toggle("is-playing", Boolean(isPlaying));
}

const STEM_SHORT_LABEL = {
  inst: "Instrumental",
  back: "Fondo",
  lead: "Voz",
  mix: "Volumen",
};

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatSpeed(rate) {
  const clean = Number(rate.toFixed(2));
  return `${Number.isInteger(clean) ? clean.toFixed(1) : clean}x`;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class PracticeUI {
  constructor(app) {
    this.app = app;
    this.filteredBlock = "all";
    this.searchQuery = "";
    this.expandedBlocks = new Set();
    this.lastPlaylistSig = "";
    this.mobileView = "player";
    this.lyricsExpanded = false;
    this.isScrubbing = false;
    this.scrubOffset = 0;
    this.loopA = null;
    this.loopB = null;
    this.lyrics = [];
    this.lyricsTrackId = null;
    this.activeLyricIdx = -1;
    this.manualScrollUntil = 0;
    this.midiVoicesExpanded = false;
    this.midiVisVisible = true;
    this._lastMidiSig = "";
    this._lastMidiNotesSig = "";
    this._lastPauseSig = "";
    this._lastPauseProg = "";
    this._lastAutoDrawerSongId = "";
    this._tlCache = {};

    this.el = {
      studioLayout: document.getElementById("studio-layout"),
      tabBtns: Array.from(document.querySelectorAll(".mobile-tabs .tab-btn[data-tab]")),
      panelPlayer: document.getElementById("panel-player"),
      panelLyrics: document.getElementById("panel-lyrics"),
      practiceBlockCard: document.getElementById("practice-next-block-card"),
      practiceBlockBadge: document.getElementById("prac-block-done-badge"),
      practiceBlockMsg: document.getElementById("prac-block-done-msg"),
      btnPracticeStay: document.getElementById("btn-prac-stay-block"),
      btnPracticeNext: document.getElementById("btn-prac-next-block"),
      toolsDrawer: document.getElementById("practice-tools-drawer"),
      blockFilters: document.getElementById("block-filters"),
      practiceSearch: document.getElementById("practice-search"),
      trackCountBadge: document.getElementById("track-count-badge"),
      playlistContainer: document.getElementById("playlist-container"),
      npCover: document.getElementById("np-cover"),
      npOrderBadge: document.getElementById("np-order-badge"),
      npTitle: document.getElementById("np-title"),
      npArtist: document.getElementById("np-artist"),
      npSubline: document.getElementById("np-subline"),
      btnCoverInfo: document.getElementById("btn-cover-info"),
      btnMeta: document.getElementById("btn-meta"),
      audioLoadBar: document.getElementById("audio-load-bar"),
      audioLoadFill: document.getElementById("audio-load-fill"),
      offlineNotice: document.getElementById("offline-notice"),
      seekTrack: document.getElementById("seek-track"),
      seekLoopRange: document.getElementById("seek-loop-range"),
      seekFill: document.getElementById("seek-fill"),
      seekThumb: document.getElementById("seek-thumb"),
      timeCurrent: document.getElementById("time-current"),
      timeTotal: document.getElementById("time-total"),
      loopStatus: document.getElementById("loop-status"),
      btnPrev: document.getElementById("btn-prev"),
      btnBack10: document.getElementById("btn-back10"),
      btnPlay: document.getElementById("btn-play"),
      iconPlay: document.getElementById("icon-play"),
      iconPause: document.getElementById("icon-pause"),
      btnFwd10: document.getElementById("btn-fwd10"),
      btnNext: document.getElementById("btn-next"),
      speedControl: document.getElementById("speed-control"),
      btnSpeedDown: document.getElementById("btn-speed-down"),
      btnSpeedReset: document.getElementById("btn-speed-reset"),
      btnSpeedUp: document.getElementById("btn-speed-up"),
      btnMetronome: document.getElementById("btn-metronome"),
      metroVolWrap: document.getElementById("metro-vol-wrap"),
      metroVolSlider: document.getElementById("metro-vol-slider"),
      metroVolVal: document.getElementById("metro-vol-val"),
      btnLoopA: document.getElementById("btn-loop-a"),
      btnLoopB: document.getElementById("btn-loop-b"),
      btnLoopClear: document.getElementById("btn-loop-clear"),
      btnQualityMp3: document.getElementById("btn-q-mp3"),
      btnQualityHifi: document.getElementById("btn-q-hifi"),
      btnResetMix: document.getElementById("btn-reset-mix"),
      btnPracCont: document.getElementById("btn-prac-cont"),
      btnPracMix: document.getElementById("btn-prac-mix"),
      vocalQuickPresets: document.getElementById("vocal-quick-presets"),
      vpresetBtns: Array.from(document.querySelectorAll(".vpreset-btn")),
      presetChips: document.getElementById("preset-chips"),
      stemChannels: document.getElementById("stem-channels"),
      midiGuideBox: document.getElementById("midi-guide-box"),
      btnMidiToggle: document.getElementById("btn-midi-toggle"),
      midiActiveSummary: document.getElementById("midi-active-summary"),
      midiMaintNote: document.getElementById("midi-maint-note"),
      midiMasterSlider: document.getElementById("midi-master-slider"),
      midiMasterPct: document.getElementById("midi-master-pct"),
      btnMidiDownload: document.getElementById("btn-midi-download"),
      btnMidiVis: document.getElementById("btn-midi-vis"),
      btnMidiFold: document.getElementById("btn-midi-fold"),
      midiRollWrap: document.getElementById("midi-roll-wrap"),
      midiRollLegend: document.getElementById("midi-roll-legend"),
      midiRollCue: document.getElementById("midi-roll-cue"),
      midiRollCanvas: document.getElementById("midi-roll-canvas"),
      midiVoicesPanel: document.getElementById("midi-voices-panel"),
      lyricsSub: document.getElementById("lyrics-sub"),
      pauseCountdown: document.getElementById("prac-pause-countdown"),
      lyricsContainer: document.getElementById("lyrics-container"),
      btnPhonetics: document.getElementById("btn-phonetics"),
      btnLrcMinus: document.getElementById("btn-lrc-minus"),
      btnLrcPlus: document.getElementById("btn-lrc-plus"),
      lrcOffsetVal: document.getElementById("lrc-offset-val"),
      btnFullscreenLyrics: document.getElementById("btn-open-fullscreen"),
      btnSyncFollow: document.getElementById("btn-sync-follow"),
      btnExpandLyrics: document.getElementById("btn-expand-lyrics"),
      iconExpand: document.getElementById("icon-expand"),
      iconCollapse: document.getElementById("icon-collapse"),
    };

    this.midiRoll = new MidiRollVisualizer({
      canvas: this.el.midiRollCanvas,
      legendEl: this.el.midiRollLegend,
      cueEl: this.el.midiRollCue,
      compact: false,
      getVoiceGain: (vKey) => {
        const song = this.app.dj?.currentTrack;
        return song ? this.app.midiGuide.effectiveVoiceGain(song.id, vKey) : 1;
      },
      onToggleVoice: (vKey) => {
        const song = this.app.dj?.currentTrack;
        if (!song) return;
        this.app.engine.ensureContext(true);
        this.app.midiGuide.toggleVoiceEnabled(song, vKey);
        this._lastMidiSig = "";
        this.renderMidiGuide(song);
        if (this.app.fullscreenUI?.isOpen) this.app.fullscreenUI.renderMidiBar(song);
      },
    });

    this.wire();
  }

  wire() {
    if (this.el.toolsDrawer) {
      if (window.innerWidth > 1024) this.el.toolsDrawer.open = true;
      this.el.toolsDrawer.addEventListener("toggle", () => {
        if (!this.el.toolsDrawer.open) return;
        requestAnimationFrame(() => {
          if (this.midiVisVisible && this.midiRoll?.data) {
            this.midiRoll.ensureSize();
            this.midiRoll.forceRedraw();
            this.midiRoll.render(
              this.app.currentPosition(),
              performance.now(),
              Boolean(this.app.engine.activeDeck?.isPlaying)
            );
          }
        });
      });
    }
    this.el.btnPracticeNext?.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.confirmPracticeNextBlock();
    });
    this.el.btnPracticeStay?.addEventListener("click", () => {
      this.app.dj.dismissPracticeBlockPrompt();
    });
    this.el.tabBtns.forEach((b) =>
      b.addEventListener("click", () => this.switchMobileTab(b.dataset.tab))
    );

    this.el.btnPlay.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.btnPrev.addEventListener("click", () => {
      this.app.skipPrev();
    });
    this.el.btnNext.addEventListener("click", () => {
      this.app.skipNext();
    });
    this.el.btnBack10.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      const pos = this.app.currentPosition();
      this.app.dj.seekActive(Math.max(0, pos - 10));
    });
    this.el.btnFwd10.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      const pos = this.app.currentPosition();
      this.app.dj.seekActive(pos + 10);
    });

    this.el.btnSpeedDown.addEventListener("click", () => this.stepSpeed(-1));
    this.el.btnSpeedUp.addEventListener("click", () => this.stepSpeed(1));
    this.el.btnSpeedReset.addEventListener("click", () => this.setSpeed(1.0));

    this.el.btnMetronome.addEventListener("click", () => {
      const song = this.app.dj.currentTrack;
      if (!song?.metronome) return;
      this.app.engine.ensureContext(true);
      this.app.engine.metronomeEnabled = !this.app.engine.metronomeEnabled;
      const deck = this.app.engine.activeDeck;
      if (deck?.isPlaying) {
        if (this.app.engine.metronomeEnabled) {
          deck.startMetronomeScheduler(deck.currentSongTime());
        } else {
          deck.clearMetroTimers();
        }
      }
      this.renderTransport();
      this.app.showToast(
        this.app.engine.metronomeEnabled
          ? `Metrónomo activo (${song.metronome.bpm} BPM)`
          : "Metrónomo apagado"
      );
    });

    this.el.metroVolSlider?.addEventListener("input", () => {
      const val = this.app.engine.setMetronomeVolume(parseInt(this.el.metroVolSlider.value, 10));
      const pctTrack = Math.max(0, Math.min(100, ((val - 50) / 100) * 100));
      this.el.metroVolSlider.style.setProperty("--val", `${pctTrack.toFixed(0)}%`);
      if (this.el.metroVolVal) this.el.metroVolVal.textContent = `${val}%`;
    });

    this.el.btnMidiToggle?.addEventListener("click", () => {
      const song = this.app.dj.currentTrack;
      if (!song?.midi) return;
      if (song.midi.maintenance || !song.midi.voices?.length) {
        this.app.showToast("Guía MIDI en mantenimiento · Próximamente");
        return;
      }
      this.app.engine.ensureContext(true);
      const next = !this.app.midiGuide.enabled;
      if (next) this.midiVoicesExpanded = true;
      this.app.midiGuide.setEnabled(next);
      this._lastMidiSig = "";
      this.renderMidiGuide(song);
      if (this.app.fullscreenUI?.isOpen) this.app.fullscreenUI.renderMidiBar(song);
      this.app.showToast(next ? "Guía MIDI de voces activa" : "Guía MIDI apagada");
      if (next) {
        requestAnimationFrame(() => this.el.midiRollWrap?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
    });

    this.el.btnMidiFold?.addEventListener("click", () => {
      const song = this.app.dj.currentTrack;
      if (!song?.midi) return;
      this.midiVoicesExpanded = !this.midiVoicesExpanded;
      this._lastMidiSig = "";
      this.renderMidiGuide(song);
    });

    this.el.btnMidiVis?.addEventListener("click", () => {
      const song = this.app.dj.currentTrack;
      if (!song?.midi || song.midi.maintenance) return;
      this.midiVisVisible = !this.midiVisVisible;
      this._lastMidiSig = "";
      this.renderMidiGuide(song);
      if (this.midiVisVisible) {
        requestAnimationFrame(() => this.el.midiRollWrap?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
    });

    this.el.midiMasterSlider?.addEventListener("input", () => {
      const song = this.app.dj.currentTrack;
      const val = parseInt(this.el.midiMasterSlider.value, 10);
      this.app.midiGuide.setMasterGainPct(val);
      this.el.midiMasterSlider.style.setProperty("--val", `${Math.min(100, (val / 150) * 100).toFixed(0)}%`);
      if (this.el.midiMasterPct) this.el.midiMasterPct.textContent = `${val}%`;
      if (this.app.fullscreenUI?.isOpen && song) this.app.fullscreenUI.renderMidiBar(song);
    });

    this.el.btnQualityMp3.addEventListener("click", () => this.app.setAudioQuality("mp3"));
    this.el.btnQualityHifi.addEventListener("click", () => {
      const song = this.app.dj.currentTrack;
      if (!song?.hasHifi) {
        this.app.showToast("Este tema solo está disponible en 320k");
        return;
      }
      this.app.setAudioQuality("hifi");
    });

    this.el.btnPracCont.addEventListener("click", () => {
      this.app.dj.setContinuous(!this.app.dj.continuous);
      this.renderTransport();
    });
    this.el.btnPracMix.addEventListener("click", () => {
      this.app.dj.setMixes(!this.app.dj.mixes);
      this.renderTransport();
    });

    this.el.btnLoopA.addEventListener("click", () => {
      const pos = this.app.currentPosition();
      this.loopA = pos;
      if (this.loopB !== null && this.loopB <= this.loopA + 0.3) this.loopB = null;
      this.renderLoop();
      this.app.showToast(`Punto A: ${fmtTime(pos)}`);
    });
    this.el.btnLoopB.addEventListener("click", () => {
      const pos = this.app.currentPosition();
      if (this.loopA === null) this.loopA = Math.max(0, pos - 6);
      if (pos <= this.loopA + 0.3) {
        this.app.showToast("El punto B debe ir después de A");
        return;
      }
      this.loopB = pos;
      this.renderLoop();
      this.app.showToast(`Bucle ${fmtTime(this.loopA)}–${fmtTime(this.loopB)}`);
    });
    this.el.btnLoopClear.addEventListener("click", () => {
      this.loopA = null;
      this.loopB = null;
      this.renderLoop();
      this.app.showToast("Bucle desactivado");
    });

    this.el.btnResetMix.addEventListener("click", () => {
      this.applyVocalPreset("all");
    });
    this.el.vpresetBtns?.forEach((b) =>
      b.addEventListener("click", () => this.applyVocalPreset(b.dataset.vpreset))
    );

    this.el.blockFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      this.filteredBlock = chip.dataset.block;
      this.el.blockFilters
        .querySelectorAll(".filter-chip")
        .forEach((c) => {
          const act = c === chip;
          c.classList.toggle("active", act);
          c.setAttribute("aria-pressed", act ? "true" : "false");
        });
      this.renderPlaylist();
    });
    this.el.practiceSearch?.addEventListener("input", () => {
      this.searchQuery = this.el.practiceSearch.value.trim().toLowerCase();
      this.renderPlaylist();
    });

    const markManual = () => {
      this.manualScrollUntil = Date.now() + 4500;
      this.el.btnSyncFollow.classList.remove("hidden");
    };
    this.el.lyricsContainer.addEventListener("wheel", markManual, { passive: true });
    this.el.lyricsContainer.addEventListener("touchmove", markManual, { passive: true });

    this.el.btnPhonetics.addEventListener("click", () => {
      this.app.togglePhonetics();
      this.renderLyricsList(true);
    });
    this.el.btnExpandLyrics.addEventListener("click", () => {
      this.lyricsExpanded = !this.lyricsExpanded;
      this.el.panelLyrics.classList.toggle("expanded", this.lyricsExpanded);
      this.el.btnExpandLyrics.setAttribute("aria-expanded", this.lyricsExpanded ? "true" : "false");
      this.el.iconExpand.classList.toggle("hidden", this.lyricsExpanded);
      this.el.iconCollapse.classList.toggle("hidden", !this.lyricsExpanded);
      requestAnimationFrame(() => this.updateLyricHighlight(this.app.currentPosition(), true));
    });
    this.el.btnFullscreenLyrics.addEventListener("click", () => {
      this.app.fullscreenUI.open();
    });
    this.el.btnSyncFollow.addEventListener("click", () => {
      this.manualScrollUntil = 0;
      this.el.btnSyncFollow.classList.add("hidden");
      this.updateLyricHighlight(this.app.currentPosition(), true);
    });
    this.el.btnLrcMinus.addEventListener("click", () => this.app.changeLrcOffset(-0.5));
    this.el.btnLrcPlus.addEventListener("click", () => this.app.changeLrcOffset(0.5));

    this.el.btnMeta.addEventListener("click", () => this.app.openMetadataModal());
    this.el.btnCoverInfo.addEventListener("click", () => this.app.openMetadataModal());

    this.setupScrubber();
  }

  setupScrubber() {
    const calcFromEvent = (e) => {
      const rect = this.el.seekTrack.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const ratio = rect.width > 0 ? x / rect.width : 0;
      return ratio * (this.app.currentDuration() || 0);
    };

    this.el.seekTrack.addEventListener("pointerdown", (e) => {
      if (!this.app.dj.currentTrack) return;
      this.app.engine.ensureContext(true);
      this.el.seekTrack.setPointerCapture(e.pointerId);
      this.isScrubbing = true;
      this.scrubOffset = calcFromEvent(e);
      this.renderTimeline(this.scrubOffset);
      this.updateLyricHighlight(this.scrubOffset);
      this.app.wakeTickLoop?.();
    });

    this.el.seekTrack.addEventListener("pointermove", (e) => {
      if (!this.isScrubbing) return;
      this.scrubOffset = calcFromEvent(e);
      this.renderTimeline(this.scrubOffset);
      this.updateLyricHighlight(this.scrubOffset);
    });

    const finish = (e) => {
      if (!this.isScrubbing) return;
      this.isScrubbing = false;
      try {
        this.el.seekTrack.releasePointerCapture(e.pointerId);
      } catch {}
      this.app.dj.seekActive(this.scrubOffset);
    };
    this.el.seekTrack.addEventListener("pointerup", finish);
    this.el.seekTrack.addEventListener("pointercancel", finish);
  }

  stepSpeed(dir) {
    let idx = SPEED_STEPS.findIndex((s) => Math.abs(s - this.app.engine.playbackRate) < 0.01);
    if (idx < 0) idx = SPEED_STEPS.indexOf(1.0);
    const nextIdx = Math.max(0, Math.min(SPEED_STEPS.length - 1, idx + dir));
    this.setSpeed(SPEED_STEPS[nextIdx]);
  }

  setSpeed(nextRate) {
    const clamped = SPEED_STEPS.reduce(
      (best, step) => (Math.abs(step - nextRate) < Math.abs(best - nextRate) ? step : best),
      SPEED_STEPS[0]
    );
    if (Math.abs(clamped - this.app.engine.playbackRate) < 0.001) return;
    this.app.engine.playbackRate = clamped;
    const deck = this.app.engine.activeDeck;
    if (deck?.isPlaying && !this.app.engine.transition) {
      deck.setImmediateRate(clamped);
    }
    this.renderTransport();
    this.app.sync?.notifyHostChange?.();
    this.app.showToast(clamped === 1.0 ? "Velocidad 1.0x" : `Velocidad ${formatSpeed(clamped)}`);
  }

  switchMobileTab(tabName) {
    this.mobileView = ["player", "lyrics", "playlist"].includes(tabName) ? tabName : "player";
    this.el.tabBtns.forEach((b) => {
      const act = b.dataset.tab === this.mobileView;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    this.el.studioLayout.dataset.mobileView = this.mobileView;
    if (this.mobileView !== "lyrics" && this.lyricsExpanded) {
      this.lyricsExpanded = false;
      this.el.panelLyrics.classList.remove("expanded");
    } else if (this.mobileView === "lyrics") {
      requestAnimationFrame(() => this.updateLyricHighlight(this.app.currentPosition(), true));
    } else if (this.mobileView === "player") {
      requestAnimationFrame(() => {
        if (this.midiVisVisible && this.midiRoll?.data) {
          this.midiRoll.ensureSize();
          this.midiRoll.forceRedraw();
          this.midiRoll.render(
            this.app.currentPosition(),
            performance.now(),
            Boolean(this.app.engine.activeDeck?.isPlaying)
          );
        }
      });
    }
    this.app.updateGlobalMiniPlayer?.(this.app.currentPosition());
  }

  renderPracticeBlockPrompt() {
    const card = this.el.practiceBlockCard;
    if (!card) return;
    const prompt = this.app.dj?.mode === "practice" ? this.app.dj.practiceBlockPrompt : null;
    if (!prompt) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    if (this.el.practiceBlockBadge) {
      this.el.practiceBlockBadge.textContent = `Bloque ${prompt.finishedBlockId} completado`;
    }
    if (this.el.practiceBlockMsg) {
      this.el.practiceBlockMsg.textContent = prompt.finishedAll
        ? `Terminaste el último bloque (${prompt.finishedBlockTitle}). ¿Quieres volver al Bloque 1?`
        : `Terminaste las canciones de ${prompt.finishedBlockTitle}. ¿Quieres continuar al Bloque ${prompt.nextBlockId} (${prompt.nextBlockTitle})?`;
    }
    if (this.el.btnPracticeNext) {
      this.el.btnPracticeNext.textContent = prompt.finishedAll
        ? "Volver al Bloque 1"
        : `Continuar al Bloque ${prompt.nextBlockId} →`;
    }
  }

  renderAll() {
    const song = this.app.dj.currentTrack;
    if (!song) return;
    this.renderPracticeBlockPrompt();
    this.renderNowPlaying(song);
    this.renderPlaylist(true);
    this.renderTransport();
    this.renderLoop();
    this.renderMixer(song);
    this.ensureLyricsLoaded(song);
  }

  renderNowPlaying(song) {
    if (this.el.npCover.getAttribute("src") !== `./${song.cover}`) {
      this.el.npCover.classList.remove("cover-swap");
      void this.el.npCover.offsetWidth;
      this.el.npCover.src = `./${song.cover}`;
      this.el.npCover.classList.add("cover-swap");
    }
    applyCoverAura(this.el.btnCoverInfo, song, Boolean(this.app.engine.activeDeck?.isPlaying));
    this.el.npOrderBadge.textContent = song.kind === "interlude" ? "INT" : `#${song.order}`;
    this.el.npTitle.textContent = song.title;
    this.el.npArtist.textContent = song.artist || "—";
    this.el.npSubline.textContent = [
      this.app.dj.isLoadingTrack ? "Cargando audio..." : null,
      song.kind === "interlude" ? "Intermedio" : `Bloque ${song.block}`,
      song.role,
      song.key,
    ]
      .filter(Boolean)
      .join(" · ");
    this.el.timeTotal.textContent = fmtTime(this.app.currentDuration());

    const wantQ = song.hasHifi ? this.app.engine.audioQuality : "mp3";
    const deck = this.app.engine.activeDeck;
    const ready = Boolean(
      deck && !deck.disposed && deck.track.id === song.id && deck.quality === wantQ && deck.isLoaded()
    );
    this.el.panelPlayer.dataset.audioReady = ready ? "1" : "0";
    this.el.panelPlayer.dataset.audioQuality = ready ? deck.quality : wantQ;
    this.el.panelPlayer.dataset.backNorm = this.app.engine.backNormalize ? "1" : "0";

    const qmBlock = document.getElementById("qm-block");
    const qmRole = document.getElementById("qm-role");
    const qmKey = document.getElementById("qm-key");
    const qmBpm = document.getElementById("qm-bpm");
    const qmDur = document.getElementById("qm-dur");
    const qmNote = document.getElementById("qm-note");
    if (qmBlock) qmBlock.textContent = song.kind === "interlude" ? "Intermedio" : `Bloque ${song.block}`;
    if (qmRole) qmRole.textContent = song.role || "—";
    if (qmKey) qmKey.textContent = song.key || "—";
    if (qmBpm) qmBpm.textContent = song.metronome?.bpm ? `${song.metronome.bpm} BPM` : (song.bpm ? `${song.bpm} BPM` : "—");
    if (qmDur) qmDur.textContent = fmtTime(this.app.currentDuration());
    if (qmNote) qmNote.textContent = `${song.blockTitle || "Programa"} · ${song.artist || "—"}`;
  }

  renderTransport() {
    const song = this.app.dj.currentTrack;
    const playing = Boolean(this.app.engine.activeDeck?.isPlaying);
    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);
    this.el.btnPlay.classList.toggle("is-playing", playing);
    this.el.btnPlay.classList.toggle("is-loading", Boolean(this.app.dj.isLoadingTrack && !playing));
    applyCoverAura(this.el.btnCoverInfo, song, playing);

    // Speed
    this.el.btnSpeedReset.textContent = formatSpeed(this.app.engine.playbackRate);
    this.el.speedControl.classList.toggle(
      "is-modified",
      Math.abs(this.app.engine.playbackRate - 1.0) > 0.001
    );

    // Metronome
    const hasFixedTempo = Boolean(song?.metronome && song.metronome.bpm > 0);
    this.el.btnMetronome.classList.toggle("hidden", !hasFixedTempo);
    const metroAct = hasFixedTempo && this.app.engine.metronomeEnabled;
    this.el.btnMetronome.setAttribute("aria-pressed", metroAct ? "true" : "false");
    if (this.el.metroVolWrap) {
      this.el.metroVolWrap.classList.toggle("hidden", !metroAct);
      const mPct = Math.round((this.app.engine.metronomeVolume || 1.15) * 100);
      if (this.el.metroVolSlider) {
        this.el.metroVolSlider.value = String(mPct);
        const pctTrack = Math.max(0, Math.min(100, ((mPct - 50) / 100) * 100));
        this.el.metroVolSlider.style.setProperty("--val", `${pctTrack.toFixed(0)}%`);
      }
      if (this.el.metroVolVal) this.el.metroVolVal.textContent = `${mPct}%`;
    }

    // Quality buttons
    const canHifi = Boolean(song?.hasHifi);
    const isHifi = canHifi && this.app.engine.audioQuality === "hifi";
    this.el.btnQualityMp3.classList.toggle("active", !isHifi);
    this.el.btnQualityMp3.setAttribute("aria-pressed", !isHifi ? "true" : "false");
    this.el.btnQualityHifi.classList.toggle("active", isHifi);
    this.el.btnQualityHifi.classList.toggle("is-unavailable", !canHifi);
    this.el.btnQualityHifi.disabled = !canHifi;
    this.el.btnQualityHifi.setAttribute("aria-pressed", isHifi ? "true" : "false");

    // Continuous + Mixes toggles
    this.el.btnPracCont.classList.toggle("active", this.app.dj.continuous);
    this.el.btnPracCont.setAttribute("aria-pressed", this.app.dj.continuous ? "true" : "false");
    this.el.btnPracMix.classList.toggle("active", this.app.dj.mixes);
    this.el.btnPracMix.setAttribute("aria-pressed", this.app.dj.mixes ? "true" : "false");

    this.updatePlaylistActiveIndicators();
  }

  renderLoop() {
    const dur = this.app.currentDuration();
    const hasA = this.loopA !== null;
    const hasB = this.loopB !== null;
    this.el.btnLoopA.textContent = hasA ? `A ${fmtTime(this.loopA)}` : "A";
    this.el.btnLoopB.textContent = hasB ? `B ${fmtTime(this.loopB)}` : "B";
    this.el.btnLoopA.classList.toggle("active", hasA);
    this.el.btnLoopB.classList.toggle("active", hasB);
    this.el.btnLoopClear.classList.toggle("hidden", !hasA && !hasB);

    if (hasA && hasB && dur > 0) {
      const left = (this.loopA / dur) * 100;
      const width = ((this.loopB - this.loopA) / dur) * 100;
      this.el.seekLoopRange.style.left = `${left}%`;
      this.el.seekLoopRange.style.width = `${width}%`;
      this.el.seekLoopRange.classList.remove("hidden");
      this.el.loopStatus.textContent = `A–B ${fmtTime(this.loopA)}–${fmtTime(this.loopB)}`;
      this.el.loopStatus.classList.remove("hidden");
    } else {
      this.el.seekLoopRange.classList.add("hidden");
      this.el.loopStatus.classList.add("hidden");
    }
  }

  renderTimeline(pos) {
    const dur = this.app.currentDuration();
    const pctTenth = dur > 0 ? Math.max(0, Math.min(1000, Math.round((pos / dur) * 1000))) : 0;
    const pct = pctTenth / 10;
    const pctInt = Math.round(pct);
    const curTxt = fmtTime(pos);
    const totTxt = fmtTime(dur);
    const tc = this._tlCache;
    if (tc.curTxt !== curTxt) {
      tc.curTxt = curTxt;
      this.el.timeCurrent.textContent = curTxt;
    }
    if (tc.totTxt !== totTxt) {
      tc.totTxt = totTxt;
      this.el.timeTotal.textContent = totTxt;
    }
    if (tc.pctTenth !== pctTenth) {
      tc.pctTenth = pctTenth;
      const pctStr = `${pct}%`;
      this.el.seekFill.style.width = pctStr;
      this.el.seekThumb.style.left = pctStr;
    }
    if (tc.pctInt !== pctInt) {
      tc.pctInt = pctInt;
      this.el.seekTrack.setAttribute("aria-valuenow", String(pctInt));
    }
  }

  renderPlaylist(preserveScroll = false) {
    const cat = this.app.catalog;
    if (!cat) return;

    const curId = this.app.dj.currentTrack?.id || "";
    const isPlaying = Boolean(this.app.engine.activeDeck?.isPlaying);
    const foldSig = Array.from(this.expandedBlocks).sort().join(",");
    const sig = `${this.filteredBlock}|${this.searchQuery}|${foldSig}|${curId}`;

    if (sig === this.lastPlaylistSig) {
      this.updatePlaylistActiveIndicators();
      return;
    }
    this.lastPlaylistSig = sig;

    const prevScroll = preserveScroll ? this.el.playlistContainer.scrollTop : 0;
    const { visibleCount } = renderStructuredProgram(this.el.playlistContainer, {
      catalog: cat,
      filterBlock: this.filteredBlock,
      searchQuery: this.searchQuery,
      expandedBlocks: this.expandedBlocks,
      selectedTrackId: curId,
      playingTrackId: curId,
      isPlaying,
      variant: "practice",
      onSelectTrack: (t) => {
        this.app.engine.ensureContext(true);
        this.loopA = null;
        this.loopB = null;
        this.app.markAudioSession("practice");
        this.app.dj.selectTrack(t, { autoPlay: navigator.onLine, fromGesture: true, resetQueue: true });
        if (window.innerWidth <= 900) this.switchMobileTab("player");
      },
      onToggleFold: (foldKey) => {
        if (this.expandedBlocks.has(foldKey)) this.expandedBlocks.delete(foldKey);
        else this.expandedBlocks.add(foldKey);
        this.lastPlaylistSig = "";
        this.renderPlaylist(true);
      },
    });
    if (preserveScroll) this.el.playlistContainer.scrollTop = prevScroll;
    this.el.trackCountBadge.textContent = `${visibleCount} ${visibleCount === 1 ? "tema" : "temas"}`;
  }

  updatePlaylistActiveIndicators() {
    const curId = this.app.dj.currentTrack?.id;
    const isPlaying = Boolean(this.app.engine.activeDeck?.isPlaying);
    this.el.playlistContainer.querySelectorAll(".track-row").forEach((row) => {
      const isCurrent = row.dataset.tid === curId;
      row.classList.toggle("active", isCurrent);
      const line = row.querySelector(".track-title-line");
      if (!line) return;
      const eq = line.querySelector(".eq-bars");
      if (isCurrent && isPlaying) {
        if (!eq) {
          const span = document.createElement("span");
          span.className = "eq-bars";
          span.setAttribute("aria-hidden", "true");
          span.innerHTML = "<span></span><span></span><span></span>";
          line.appendChild(span);
        }
      } else if (eq) {
        eq.remove();
      }
    });
  }

  applyVocalPreset(presetKey) {
    const song = this.app.dj.currentTrack;
    if (!song) return;
    this.app.engine.ensureContext(true);
    const singleMixOnly = song.stems.length === 1 && song.stems[0].key === "mix";
    if (presetKey === "all" || singleMixOnly) {
      this.app.engine.resetGlobalStemMix();
      this.app.engine.setBackNormalize(false);
      this.renderMixer(song);
      this.app.showToast("Pistas al 100%");
      return;
    }
    const cur = this.app.engine.getSongMix(song);
    if (presetKey === "karaoke") {
      if (cur.inst) {
        cur.inst.enabled = true;
        cur.inst.gainPct = 100;
      }
      if (cur.back) {
        cur.back.enabled = true;
        cur.back.gainPct = 100;
      }
      if (cur.lead) {
        cur.lead.enabled = false;
        cur.lead.gainPct = 0;
      }
      this.app.engine.saveSongMix(song, cur);
      this.app.engine.activeDeck?.applyStemGains();
      this.app.engine.setBackNormalize(Boolean(cur.back));
      this.renderMixer(song);
      this.app.showToast("Cantar encima (sin voz principal)");
    } else if (presetKey === "vocal") {
      if (cur.inst) {
        cur.inst.enabled = true;
        cur.inst.gainPct = 35;
      }
      if (cur.back) {
        cur.back.enabled = true;
        cur.back.gainPct = 25;
      }
      if (cur.lead) {
        cur.lead.enabled = true;
        cur.lead.gainPct = 100;
      }
      this.app.engine.saveSongMix(song, cur);
      this.app.engine.activeDeck?.applyStemGains();
      this.app.engine.setBackNormalize(false);
      this.renderMixer(song);
      this.app.showToast("Solo voz guía");
    }
  }

  renderMixer(song) {
    if (!song) return;
    this.el.panelPlayer.dataset.backNorm = this.app.engine.backNormalize ? "1" : "0";
    const mix = this.app.engine.getSongMix(song);
    const singleMixOnly = song.stems.length === 1 && song.stems[0].key === "mix";

    if (this.el.vocalQuickPresets) {
      this.el.vocalQuickPresets.classList.toggle("hidden", singleMixOnly);
      if (!singleMixOnly) {
        const instOn = !mix.inst || (mix.inst.enabled && mix.inst.gainPct === 100);
        const backFull = !mix.back || (mix.back.enabled && mix.back.gainPct === 100);
        const leadOff = mix.lead && (!mix.lead.enabled || mix.lead.gainPct === 0);
        const leadFull = mix.lead && mix.lead.enabled && mix.lead.gainPct === 100;
        const isAll = instOn && backFull && leadFull;
        const isKaraoke = instOn && backFull && Boolean(leadOff);
        const isVocal = Boolean(mix.inst?.gainPct <= 40 && leadFull);
        this.el.vpresetBtns?.forEach((b) => {
          const vp = b.dataset.vpreset;
          const act = (vp === "all" && isAll) || (vp === "karaoke" && isKaraoke) || (vp === "vocal" && isVocal);
          b.classList.toggle("active", act);
          b.setAttribute("aria-pressed", act ? "true" : "false");
        });
      }
    }

    this.el.presetChips.innerHTML = "";
    this.el.presetChips.classList.toggle("hidden", singleMixOnly);

    if (!singleMixOnly) {
      song.stems.forEach((st) => {
        const m = mix[st.key];
        const isOn = m.enabled && m.gainPct > 0;
        const shortName = STEM_SHORT_LABEL[st.key] || st.label;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.stem = st.key;
        btn.className = `stem-toggle-btn ${st.key} ${isOn ? "is-on" : "is-off"}`;
        btn.setAttribute("aria-pressed", isOn ? "true" : "false");
        btn.title = st.label;
        btn.innerHTML = `<span class="stem-dot ${escapeHtml(st.key)}"></span><span>${escapeHtml(shortName)}</span>`;
        btn.addEventListener("click", () => this.toggleStem(song, st.key));
        this.el.presetChips.appendChild(btn);
      });
    }

    const soloSuggest = Boolean(
      this.app.engine.isBackSoloed(song) && !this.app.engine.backNormalize
    );
    this.el.stemChannels.innerHTML = "";

    song.stems.forEach((st) => {
      const m = mix[st.key];
      const isOn = m.enabled && m.gainPct > 0;
      const shortName = singleMixOnly ? "Volumen" : STEM_SHORT_LABEL[st.key] || st.label;
      const isBack = st.key === "back";
      const row = document.createElement("div");
      row.className = `stem-row${isBack ? " stem-row-back" : ""}${isOn ? "" : " is-off"}`;
      const localOv = this.app.engine.getLocalStemOverride?.(song.id, st.key);
      row.innerHTML = `
        <button class="stem-label-wrap${singleMixOnly ? " is-single" : " stem-mute-btn"}" type="button" ${singleMixOnly ? "disabled" : `aria-pressed="${isOn ? "true" : "false"}" title="Activar o silenciar ${escapeHtml(shortName)}"`}>
          <span class="stem-dot ${escapeHtml(st.key)}"></span>
          <span class="stem-name">${escapeHtml(shortName)}</span>
        </button>
        <input class="stem-slider" type="range" min="0" max="100" step="1" value="${m.gainPct}" aria-label="${escapeHtml(shortName)}" />
        <span class="stem-pct">${m.gainPct}%</span>
        <button class="stem-upload-btn${localOv ? " is-local" : ""}" type="button" title="${localOv ? `Archivo local: ${escapeHtml(localOv.fileName)}` : "Probar audio local en esta pista"}" aria-label="Cargar audio local para ${escapeHtml(shortName)}">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
        </button>
        <input class="stem-hidden-input" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" aria-label="Archivo para ${escapeHtml(shortName)}" />
        ${
          isBack
            ? `<div class="stem-norm-row">
                <button id="btn-norm-back" class="tool-chip norm-btn${soloSuggest ? " is-suggested" : ""}" type="button" aria-pressed="${this.app.engine.backNormalize ? "true" : "false"}" title="Nivela automáticamente las voces de fondo sin saturar las partes fuertes">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                    <path d="M4 14v4M9 9v9M14 5v13M19 11v7" />
                  </svg>
                  <span class="norm-led" aria-hidden="true"></span>
                  <span>Normalizar fondo</span>
                </button>
              </div>`
            : ""
        }
      `;

      const rowToggleBtn = row.querySelector(".stem-mute-btn");
      rowToggleBtn?.addEventListener("click", () => {
        this.app.engine.ensureContext(true);
        this.toggleStem(song, st.key);
      });

      const uploadBtn = row.querySelector(".stem-upload-btn");
      const fileInput = row.querySelector(".stem-hidden-input");
      uploadBtn?.addEventListener("click", () => fileInput?.click());
      fileInput?.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (!file) return;
        try {
          const wasPlaying = Boolean(this.app.engine.activeDeck?.isPlaying);
          const curPos = this.app.currentPosition();
          this.app.showToast(`Cargando ${shortName}...`);
          await this.app.engine.loadLocalStemFile(song, st.key, file);
          const reloaded = await this.app.engine.loadDeck(song, { forceReload: true, fromGesture: true, emitProgress: true });
          if (reloaded && this.app.dj.currentTrack?.id === song.id) {
            this.app.engine.activeDeck = reloaded;
            reloaded.pausedOffset = Math.min(curPos, reloaded.effectiveDuration());
            if (wasPlaying) {
              this.app.engine.playDeck(reloaded, reloaded.pausedOffset, this.app.engine.playbackRate, 0, null);
            }
          }
          this.renderMixer(song);
          this.app.showToast(`${shortName}: ${file.name}`);
        } catch {
          this.app.showToast("No se pudo abrir ese archivo de audio");
        }
      });

      const pctLabel = row.querySelector(".stem-pct");
      const slider = row.querySelector(".stem-slider");
      slider.style.setProperty("--val", `${m.gainPct}%`);
      const toggleBtn = this.el.presetChips.querySelector(`.stem-toggle-btn[data-stem="${st.key}"]`);

      if (isBack) {
        const normBtn = row.querySelector("#btn-norm-back");
        normBtn?.addEventListener("click", () => {
          this.app.engine.ensureContext(true);
          const next = !this.app.engine.backNormalize;
          if (next) {
            const curMix = this.app.engine.getSongMix(song);
            if (!curMix.back.enabled || curMix.back.gainPct === 0) {
              curMix.back.enabled = true;
              if (curMix.back.gainPct === 0) curMix.back.gainPct = 100;
              this.app.engine.saveSongMix(song, curMix);
              this.app.engine.activeDeck?.applyStemGains();
            }
          }
          this.app.engine.setBackNormalize(next);
          this.el.panelPlayer.dataset.backNorm = next ? "1" : "0";
          this.renderMixer(song);
          this.app.showToast(next ? "Voces de fondo normalizadas" : "Volumen original en fondo");
        });
      }

      slider.addEventListener("input", () => {
        const val = parseInt(slider.value, 10);
        slider.style.setProperty("--val", `${val}%`);
        const cur = this.app.engine.getSongMix(song);
        cur[st.key].gainPct = val;
        cur[st.key].enabled = singleMixOnly ? true : val > 0;
        this.app.engine.saveSongMix(song, cur);

        const activeNow = cur[st.key].enabled && val > 0;
        pctLabel.textContent = `${val}%`;
        row.classList.toggle("is-off", !activeNow);
        if (rowToggleBtn) rowToggleBtn.setAttribute("aria-pressed", activeNow ? "true" : "false");
        if (toggleBtn) {
          toggleBtn.classList.toggle("is-on", activeNow);
          toggleBtn.classList.toggle("is-off", !activeNow);
          toggleBtn.setAttribute("aria-pressed", activeNow ? "true" : "false");
        }
        this.app.engine.activeDeck?.applyStemGains();
        this.syncBackNormUI(song);
        if (this.app.fullscreenUI?.isOpen) {
          this.app.fullscreenUI.drawWaveform(this.app.currentPosition(), performance.now(), true);
        }
      });

      this.el.stemChannels.appendChild(row);
    });

    this.renderMidiGuide(song);
  }

  renderMidiGuide(song) {
    const drawerSub = this.el.toolsDrawer?.querySelector(".pts-sub");
    if (drawerSub) {
      const hasActiveMidi = Boolean(song?.midi && !song.midi.maintenance && song.midi.voices?.length);
      drawerSub.textContent = hasActiveMidi ? "MIDI activo · Velocidad · Bucle" : "Velocidad · Bucle · MIDI · Ficha";
      drawerSub.classList.toggle("is-midi-ready", hasActiveMidi);
    }
    const box = this.el.midiGuideBox;
    if (!box) return;
    if (!song?.midi) {
      box.classList.add("hidden");
      box.classList.remove("is-maintenance", "is-active");
      this.el.midiRollWrap?.classList.add("hidden");
      this.midiRoll?.setData(null);
      this._lastMidiSig = "";
      return;
    }

    const mg = this.app.midiGuide;
    if (song.midi.maintenance || !song.midi.voices?.length) {
      box.classList.remove("hidden", "is-active");
      box.classList.add("is-maintenance");
      if (mg.enabled) mg.setEnabled(false);
      if (this.el.btnMidiToggle) {
        this.el.btnMidiToggle.setAttribute("aria-pressed", "false");
        this.el.btnMidiToggle.title = "Guía MIDI temporalmente en mantenimiento";
      }
      if (this.el.midiActiveSummary) {
        this.el.midiActiveSummary.textContent = "En mantenimiento";
        this.el.midiActiveSummary.classList.remove("is-singing");
        this.el.midiActiveSummary.classList.add("is-maint-badge");
      }
      this.el.midiMaintNote?.classList.remove("hidden");
      this.el.midiRollWrap?.classList.add("hidden");
      this.midiRoll?.setData(null);
      this.el.midiVoicesPanel?.classList.add("hidden");
      if (this.el.midiVoicesPanel) this.el.midiVoicesPanel.innerHTML = "";
      this._lastMidiSig = `${song.id}|maint`;
      this._lastMidiNotesSig = "";
      return;
    }

    box.classList.remove("hidden", "is-maintenance");
    this.el.midiMaintNote?.classList.add("hidden");
    this.el.midiActiveSummary?.classList.remove("is-maint-badge");
    if (this.el.btnMidiToggle) {
      this.el.btnMidiToggle.title = "Activar o apagar la guía MIDI de voces y armonías";
    }
    if (this.el.toolsDrawer && this._lastAutoDrawerSongId !== song.id) {
      this._lastAutoDrawerSongId = song.id;
      this.el.toolsDrawer.open = true;
    }
    mg.loadForTrack(song);

    if (this.el.btnMidiVis) {
      this.el.btnMidiVis.setAttribute("aria-pressed", this.midiVisVisible ? "true" : "false");
    }
    this.el.midiRollWrap?.classList.toggle("hidden", !this.midiVisVisible);
    const drawReadyMidi = () => {
      if (!this.midiVisVisible || !this.midiRoll?.data) return;
      this.midiRoll.ensureSize();
      this.midiRoll.forceRedraw();
      this.midiRoll.render(
        this.app.currentPosition(),
        performance.now(),
        Boolean(this.app.engine.activeDeck?.isPlaying)
      );
    };
    if (mg.currentData && mg.currentData.id === song.id) {
      this.midiRoll?.setData(mg.currentData);
      if (this.midiVisVisible) {
        drawReadyMidi();
        requestAnimationFrame(drawReadyMidi);
      }
    } else {
      this.midiRoll?.setData(null);
    }

    const enabled = Boolean(mg.enabled);
    box.classList.toggle("is-active", enabled);
    if (this.el.btnMidiToggle) {
      this.el.btnMidiToggle.setAttribute("aria-pressed", enabled ? "true" : "false");
    }
    if (this.el.btnMidiDownload && song.midi.mid) {
      this.el.btnMidiDownload.href = `./${song.midi.mid}`;
      this.el.btnMidiDownload.setAttribute("download", `${song.id}-voces.mid`);
    }
    if (this.el.midiMasterSlider) {
      this.el.midiMasterSlider.value = String(mg.masterGainPct);
      this.el.midiMasterSlider.style.setProperty(
        "--val",
        `${Math.min(100, (mg.masterGainPct / 150) * 100).toFixed(0)}%`
      );
    }
    if (this.el.midiMasterPct) {
      this.el.midiMasterPct.textContent = `${mg.masterGainPct}%`;
    }
    if (this.el.btnMidiFold) {
      this.el.btnMidiFold.setAttribute("aria-expanded", this.midiVoicesExpanded ? "true" : "false");
    }
    if (!this.el.midiVoicesPanel) return;
    this.el.midiVoicesPanel.classList.toggle("hidden", !this.midiVoicesExpanded);

    const vState = mg.getSongVoiceState(song);
    const soloKey = mg.getSoloVoice(song.id) || "";
    const sig = `${song.id}|${this.midiVoicesExpanded ? 1 : 0}|${soloKey}|${song.midi.voices
      .map((v) => `${v.key}:${vState[v.key]?.enabled ? 1 : 0}`)
      .join(",")}`;

    if (sig !== this._lastMidiSig) {
      this._lastMidiSig = sig;
      this.el.midiVoicesPanel.innerHTML = "";
      song.midi.voices.forEach((v, idx) => {
        const st = vState[v.key] || { enabled: true, gainPct: 100 };
        const isSolo = soloKey === v.key;
        const effectiveOn = soloKey ? isSolo : st.enabled && st.gainPct > 0;
        const dotColor = getVoiceDotColor(v, idx);
        const leadDotCls = isLeadVoice(v, idx) ? " is-lead-white" : "";

        const row = document.createElement("div");
        row.className = `midi-voice-row${effectiveOn ? "" : " is-off"}`;
        row.dataset.vkey = v.key;
        const pctBar = Math.min(100, (st.gainPct / 150) * 100).toFixed(0);
        row.innerHTML = `
          <button class="midi-voice-toggle" type="button" aria-pressed="${st.enabled ? "true" : "false"}" title="Activar o silenciar ${escapeHtml(v.label)}">
            <span class="midi-voice-dot${leadDotCls}" style="background:${escapeHtml(dotColor)}"></span>
            <span class="midi-voice-name">${escapeHtml(v.label)}</span>
          </button>
          <button class="midi-voice-solo" type="button" aria-pressed="${isSolo ? "true" : "false"}" title="Escuchar solo ${escapeHtml(v.label)}">Solo</button>
          <span class="midi-voice-note" data-vnote="${escapeHtml(v.key)}">—</span>
          <input class="midi-voice-slider" type="range" min="0" max="150" step="1" value="${st.gainPct}" style="--val:${pctBar}%" aria-label="Volumen de ${escapeHtml(v.label)}" />
          <span class="midi-voice-pct">${st.gainPct}%</span>
        `;

        const toggleBtn = row.querySelector(".midi-voice-toggle");
        const soloBtn = row.querySelector(".midi-voice-solo");
        const slider = row.querySelector(".midi-voice-slider");
        const pctEl = row.querySelector(".midi-voice-pct");

        toggleBtn?.addEventListener("click", () => {
          this.app.engine.ensureContext(true);
          mg.toggleVoiceEnabled(song, v.key);
          this._lastMidiSig = "";
          this.renderMidiGuide(song);
          if (this.app.fullscreenUI?.isOpen) this.app.fullscreenUI.renderMidiBar(song);
        });

        soloBtn?.addEventListener("click", () => {
          this.app.engine.ensureContext(true);
          mg.toggleVoiceSolo(song, v.key);
          this._lastMidiSig = "";
          this.renderMidiGuide(song);
          if (this.app.fullscreenUI?.isOpen) this.app.fullscreenUI.renderMidiBar(song);
        });

        slider?.addEventListener("input", () => {
          const val = parseInt(slider.value, 10);
          mg.setVoiceGainPct(song, v.key, val);
          slider.style.setProperty("--val", `${Math.min(100, (val / 150) * 100).toFixed(0)}%`);
          if (pctEl) pctEl.textContent = `${val}%`;
          const curSolo = mg.getSoloVoice(song.id);
          const onNow = curSolo ? curSolo === v.key : val > 0;
          row.classList.toggle("is-off", !onNow);
          if (toggleBtn) toggleBtn.setAttribute("aria-pressed", val > 0 ? "true" : "false");
          if (this.app.fullscreenUI?.isOpen) this.app.fullscreenUI.renderMidiBar(song);
        });

        this.el.midiVoicesPanel.appendChild(row);
      });
    }

    this.updateMidiLiveNotes(this.app.currentPosition());
  }

  updateMidiLiveNotes(posSec) {
    const song = this.app.dj.currentTrack;
    if (
      !song?.midi ||
      song.midi.maintenance ||
      !this.el.midiGuideBox ||
      this.el.midiGuideBox.classList.contains("hidden")
    ) {
      return;
    }
    const mg = this.app.midiGuide;
    const isCurrentLoaded = mg.currentData && mg.currentData.id === song.id;
    const info = isCurrentLoaded ? mg.getActiveNotesAt(posSec) : { byVoice: {}, summary: "—" };
    const sig = `${song.id}|${info.summary}|${Object.values(info.byVoice).join(",")}`;
    if (sig === this._lastMidiNotesSig) return;
    this._lastMidiNotesSig = sig;

    if (this.el.midiActiveSummary) {
      this.el.midiActiveSummary.textContent = info.summary;
      this.el.midiActiveSummary.classList.toggle("is-singing", info.summary !== "—");
    }
    this.el.midiVoicesPanel?.querySelectorAll("[data-vnote]").forEach((el) => {
      const k = el.dataset.vnote;
      const n = info.byVoice[k] || "—";
      el.textContent = n;
      el.classList.toggle("is-singing", n !== "—");
    });
  }

  toggleStem(song, stemKey) {
    const cur = this.app.engine.getSongMix(song);
    const nextEnabled = !cur[stemKey].enabled;
    cur[stemKey].enabled = nextEnabled;
    if (nextEnabled && cur[stemKey].gainPct === 0) {
      cur[stemKey].gainPct = 100;
    }
    this.app.engine.saveSongMix(song, cur);
    this.app.engine.activeDeck?.applyStemGains();
    this.renderMixer(song);
    this.syncBackNormUI(song);
    if (this.app.fullscreenUI?.isOpen) {
      this.app.fullscreenUI.drawWaveform(this.app.currentPosition(), performance.now(), true);
    }
  }

  syncBackNormUI(song) {
    const btn = this.el.stemChannels.querySelector("#btn-norm-back");
    if (btn) {
      const pressed = this.app.engine.backNormalize;
      btn.setAttribute("aria-pressed", pressed ? "true" : "false");
      btn.classList.toggle("is-suggested", Boolean(song && this.app.engine.isBackSoloed(song) && !pressed));
    }
    const deck = this.app.engine.activeDeck;
    if (deck?.isPlaying && this.app.engine.backNormalize && deck.track.id === song.id) {
      const soloNow = this.app.engine.isBackSoloed(song);
      if (soloNow !== deck.lastBackSoloState) {
        deck.startBackNormScheduler(deck.currentSongTime(), this.app.engine.ctx.currentTime, true);
      }
    }
  }

  async ensureLyricsLoaded(song) {
    if (!song) return;
    const offset = this.app.offsetBySong[song.id] || 0;
    this.el.lrcOffsetVal.textContent = `${offset >= 0 ? "+" : ""}${offset.toFixed(1)}s`;
    const hasPhon = Boolean(song.hasPhonetics || (this.app.phonetics && this.app.phonetics[song.id]));
    this.el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

    if (this.lyricsTrackId === song.id && (this.lyrics.length > 0 || !song.lrc)) {
      this.updateLyricHighlight(this.app.currentPosition(), false);
      return;
    }

    this.lyricsTrackId = song.id;
    this.lyrics = [];
    this.activeLyricIdx = -1;
    this.manualScrollUntil = 0;
    this.updatePauseCountdown(null);
    this.el.btnSyncFollow.classList.add("hidden");

    if (!song.lrc) {
      this.el.lyricsSub.textContent = song.kind === "interlude" ? "Intermedio" : "Instrumental";
      this.el.lyricsSub.classList.remove("hidden");
      this.el.lyricsContainer.classList.add("reading-mode");
      this.el.lyricsContainer.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(song.title)}</strong></p>
          <p>${escapeHtml(song.role)} — sin letra vocal.</p>
        </div>`;
      return;
    }

    this.el.lyricsSub.classList.add("hidden");
    this.el.lyricsContainer.innerHTML = `<div class="lyrics-empty">...</div>`;

    try {
      const resp = await fetch(`./${song.lrc}?v=44`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      if (this.app.dj.currentTrack?.id !== song.id) return;
      this.lyrics = parseLrc(text);
      this.renderLyricsList(true);
    } catch {
      this.el.lyricsContainer.innerHTML = `<div class="lyrics-empty">No se pudo cargar la letra.</div>`;
    }
  }

  renderLyricsList(forceScroll = false) {
    if (!this.lyrics.length) {
      this.el.lyricsContainer.innerHTML = `<div class="lyrics-empty">Sin versos disponibles.</div>`;
      return;
    }
    const song = this.app.dj.currentTrack;
    const phonMap = song && this.app.showPhonetics ? this.app.phonetics?.[song.id] || null : null;
    const frag = buildLyricsFragment(this.lyrics, {
      phoneticsMap: phonMap,
      onSeekLine: (item) => {
        this.app.engine.ensureContext(true);
        const offset = song ? this.app.offsetBySong[song.id] || 0 : 0;
        const target = Math.max(0, item.time - offset);
        this.manualScrollUntil = 0;
        this.el.btnSyncFollow.classList.add("hidden");
        const deck = this.app.engine.activeDeck;
        if (deck && deck.track.id === song?.id && deck.isLoaded()) {
          this.app.dj.seekActive(target);
          if (!deck.isPlaying) this.app.dj.playOrResume();
        } else if (deck) {
          deck.pausedOffset = target;
          this.renderTimeline(target);
          this.updateLyricHighlight(target, true);
        }
      },
    });
    this.el.lyricsContainer.innerHTML = "";
    this.el.lyricsContainer.appendChild(frag);
    this.el.lyricsContainer.scrollTop = 0;
    this.activeLyricIdx = -1;
    this.updateLyricHighlight(this.app.currentPosition(), forceScroll);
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

  updateLyricHighlight(posSec, forceScroll = false) {
    if (!this.lyrics.length) return;
    const song = this.app.dj.currentTrack;
    const offset = song ? this.app.offsetBySong[song.id] || 0 : 0;
    const adj = posSec + offset;
    this.activeLyricIdx = updateLyricsView(this.el.lyricsContainer, this.lyrics, adj, {
      isPlaying: Boolean(this.app.engine.activeDeck?.isPlaying),
      forceScroll,
      manualScrollUntil: this.manualScrollUntil,
      prevActiveIdx: this.activeLyricIdx,
    });
  }

  tick(posSec, nowMs = performance.now()) {
    if (!this.isScrubbing) {
      const deck = this.app.engine.activeDeck;
      if (
        deck?.isPlaying &&
        this.app.dj.mode === "practice" &&
        this.loopA !== null &&
        this.loopB !== null &&
        this.loopB > this.loopA + 0.25 &&
        posSec >= this.loopB
      ) {
        this.app.dj.seekActive(this.loopA);
        return;
      }
      this.renderTimeline(posSec);
      this.updateLyricHighlight(posSec);
    }
    const showPos = this.isScrubbing ? this.scrubOffset : posSec;
    const song = this.app.dj.currentTrack;
    const isPlaying = Boolean(this.app.engine.activeDeck?.isPlaying);
    if (
      song &&
      song.lrc &&
      this.lyricsTrackId === song.id &&
      this.lyrics.length &&
      (isPlaying || showPos > 0)
    ) {
      const adj = showPos + (this.app.offsetBySong[song.id] || 0);
      this.updatePauseCountdown(computePauseCountdown(this.lyrics, adj, song));
    } else {
      this.updatePauseCountdown(null);
    }
    this.updateMidiLiveNotes(showPos);
    if (
      this.midiVisVisible &&
      this.el.midiRollWrap &&
      !this.el.midiRollWrap.classList.contains("hidden") &&
      this.midiRoll?.data
    ) {
      this.midiRoll.render(
        showPos,
        nowMs,
        Boolean(this.app.engine.activeDeck?.isPlaying)
      );
    }
  }
}
