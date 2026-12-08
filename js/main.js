import { DJController } from "./dj.js?v=45";
import { AudioEngine, isAndroidDevice, isIOSDevice, loadJsonStorage, loadSimpleStorage, saveJsonStorage, saveSimpleStorage } from "./engine.js?v=45";
import { MidiGuideController } from "./midi-guide.js?v=45";
import { initSnowCanvas } from "./snow.js?v=45";
import { SyncController } from "./sync.js?v=45";
import { FullscreenUI } from "./ui-fullscreen.js?v=45";
import { LiveUI } from "./ui-live.js?v=45";
import { applyCoverAura, escapeHtml, fmtTime, PracticeUI } from "./ui-practice.js?v=45";
import { SongbookUI } from "./ui-songbook.js?v=45";
import { VoteUI } from "./ui-vote.js?v=45";

const STORAGE_OFFSET_KEY = "enp1_noel_lrc_offset_v1";
const STORAGE_PHONETICS_KEY = "enp1_noel_phonetics_v1";
const STORAGE_BANNER_KEY = "enp1_noel_ios_banner_dismissed";
const STORAGE_APP_MODE_KEY = "enp1_noel_app_mode_v1";
const STORAGE_LYRIC_SIZE_KEY = "enp1_noel_lyric_size_v1";
const STORAGE_GUIDE_SEEN_KEY = "enp1_noel_guide_seen_v1";
const SONGBOOK_SHARE_URL = "https://ey-liam.github.io/enp1-noel-frances/?mode=songbook&noguide=1";

const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;

class NoelApp {
  constructor() {
    this.catalog = null;
    this.phonetics = {};
    this.translations = {};
    this.stories = {};
    this.engine = new AudioEngine();
    this.midiGuide = new MidiGuideController(this.engine);
    this.dj = null;

    this.engine.onTransportChange = () => {
      this.midiGuide.onTransportEvent();
      this.sync?.notifyHostChange?.();
      this.wakeTickLoop();
    };
    this.engine.onMixChange = () => {
      this.sync?.notifyHostChange?.();
    };
    this.midiGuide.onChange = () => {
      if (this.dj?.currentTrack) {
        this.practiceUI?.renderMidiGuide?.(this.dj.currentTrack);
      }
      if (this.fullscreenUI?.isOpen) {
        this.fullscreenUI.renderMidiBar?.(this.fullscreenUI.displayedSong());
      }
      this.wakeTickLoop();
    };

    this.offsetBySong = loadJsonStorage(STORAGE_OFFSET_KEY, {});
    this.showPhonetics = loadSimpleStorage(STORAGE_PHONETICS_KEY) === "1";
    const savedLyricPx = Number(loadSimpleStorage(STORAGE_LYRIC_SIZE_KEY) || "16");
    this.lyricFontPx = Number.isFinite(savedLyricPx) ? Math.max(13, Math.min(26, savedLyricPx)) : 16;
    this.applyLyricSize();
    this.initialAudioLoaded = false;
    this._loadingInitialAudio = false;
    this.hasAudioSession = false;
    this.lastPlayOriginMode = "practice";
    this._lastIdleUiMs = 0;
    this._rafId = null;
    this._miniCache = {};
    this.guidePageIdx = 0;

    this.el = {
      snowCanvas: document.getElementById("snow-canvas"),
      ambientVinyl: document.getElementById("app-vinyl"),
      ambientVinylCover: document.getElementById("app-vinyl-cover"),
      eventSubtitle: document.getElementById("event-subtitle"),
      modeBtns: Array.from(document.querySelectorAll(".top-mode-btn")),
      viewSongbook: document.getElementById("view-songbook"),
      viewPractice: document.getElementById("view-practice"),
      viewLive: document.getElementById("view-live"),
      btnOpenQr: document.getElementById("btn-open-qr"),
      btnOpenGuide: document.getElementById("btn-open-guide"),
      btnIosTip: document.getElementById("btn-ios-tip"),
      btnForceRefresh: document.getElementById("btn-force-refresh"),
      iosBanner: document.getElementById("ios-install-banner"),
      btnCloseBanner: document.getElementById("btn-close-banner"),
      miniPlayer: document.getElementById("mini-player"),
      miniProgressFill: document.getElementById("mini-progress-fill"),
      miniOpenPlayer: document.getElementById("mini-open-player"),
      miniCoverWrap: document.getElementById("mini-cover-wrap"),
      miniCover: document.getElementById("mini-cover"),
      miniTitle: document.getElementById("mini-title"),
      miniSub: document.getElementById("mini-sub"),
      miniArtist: document.getElementById("mini-artist"),
      miniPlay: document.getElementById("mini-play"),
      miniIconPlay: document.getElementById("mini-icon-play"),
      miniIconPause: document.getElementById("mini-icon-pause"),
      miniNext: document.getElementById("mini-next"),
      miniFullscreen: document.getElementById("mini-fullscreen"),
      guideModal: document.getElementById("guide-modal"),
      guideSheet: document.getElementById("guide-sheet"),
      guideTitle: document.getElementById("guide-title"),
      guideStepPill: document.getElementById("guide-step-pill"),
      guideProgressFill: document.getElementById("guide-progress-fill"),
      guidePagesWrap: document.getElementById("guide-pages"),
      guidePages: Array.from(document.querySelectorAll("[data-guide-page]")),
      guideDots: Array.from(document.querySelectorAll("[data-guide-dot]")),
      btnCloseGuide: document.getElementById("btn-close-guide"),
      btnGuidePrev: document.getElementById("btn-guide-prev"),
      btnGuideNext: document.getElementById("btn-guide-next"),
      btnGuideStart: document.getElementById("btn-guide-start"),
      btnCopyQrLink: document.getElementById("btn-copy-qr-link"),
      guideModeBtns: Array.from(document.querySelectorAll("[data-guide-mode]")),
      metaModal: document.getElementById("meta-modal"),
      btnCloseMeta: document.getElementById("btn-close-meta"),
      modalCoverWrap: document.getElementById("modal-cover-wrap"),
      modalCover: document.getElementById("modal-cover"),
      modalBlock: document.getElementById("modal-block"),
      modalSongTitle: document.getElementById("modal-song-title"),
      modalSongArtist: document.getElementById("modal-song-artist"),
      modalSongRole: document.getElementById("modal-song-role"),
      modalMetaGrid: document.getElementById("modal-meta-grid"),
      modalStoryWrap: document.getElementById("meta-story-wrap"),
      modalStoryKicker: document.getElementById("meta-story-kicker"),
      modalStorySummary: document.getElementById("meta-story-summary"),
      btnMetaStoryMore: document.getElementById("meta-btn-story-more"),
      modalCreditsWrap: document.getElementById("modal-credits-wrap"),
      modalCreditsGrid: document.getElementById("modal-credits-grid"),
      storyModal: document.getElementById("story-modal"),
      btnCloseStory: document.getElementById("btn-close-story"),
      storyModalTitle: document.getElementById("story-modal-title"),
      storyCover: document.getElementById("story-cover"),
      storyAuthorYear: document.getElementById("story-author-year"),
      storyOrigin: document.getElementById("story-origin"),
      storyParagraphs: document.getElementById("story-paragraphs"),
      storyCompareWrap: document.getElementById("story-compare-wrap"),
      storyCompareText: document.getElementById("story-compare-text"),
      storyVersionsWrap: document.getElementById("story-versions-wrap"),
      storyVersionsList: document.getElementById("story-versions-list"),
      storyFactWrap: document.getElementById("story-fact-wrap"),
      storyFactText: document.getElementById("story-fact-text"),
      toast: document.getElementById("toast"),
    };

    this.el.modeBtns.forEach((b) => {
      const dot = b.querySelector(".mode-live-dot");
      if (dot) {
        this._modeDots = this._modeDots || [];
        this._modeDots.push({ mode: b.dataset.mode, dot });
      }
    });
    this._modeDots = this._modeDots || [];
    this._lastDotSig = "";

    this.practiceUI = new PracticeUI(this);
    this.liveUI = new LiveUI(this);
    this.songbookUI = new SongbookUI(this);
    this.fullscreenUI = new FullscreenUI(this);
    this.sync = new SyncController(this);
    this.voteUI = null;
  }

  showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.el.toast.classList.add("hidden"), 2000);
  }

  skipNext() {
    if (this.sync?.role === "audience") return false;
    this.engine.ensureContext(true);
    this.practiceUI.loopA = null;
    this.practiceUI.loopB = null;
    this.practiceUI.renderLoop?.();
    this.wakeTickLoop();
    return this.dj.skipToNext();
  }

  skipPrev() {
    if (this.sync?.role === "audience") return false;
    this.engine.ensureContext(true);
    this.practiceUI.loopA = null;
    this.practiceUI.loopB = null;
    this.practiceUI.renderLoop?.();
    this.wakeTickLoop();
    return this.dj.skipToPrev();
  }

  volumeTargets() {
    const all = (selector) => Array.from(document.querySelectorAll(selector));
    return {
      mutes: all("[data-volume-mute]"),
      sliders: all("[data-volume-slider]"),
      values: all("[data-volume-value]"),
    };
  }

  wireVolumeControls() {
    this._volTargets = this.volumeTargets();
    for (const mute of this._volTargets.mutes) {
      mute.addEventListener("click", () => {
        this.engine.ensureContext(true);
        this.engine.toggleMasterMute();
        this.refreshVolumeUI();
      });
    }
    for (const slider of this._volTargets.sliders) {
      slider.addEventListener("input", (e) => {
        this.engine.setMasterVolume(e.target.value);
        this.refreshVolumeUI();
      });
    }
    this.refreshVolumeUI();
  }

  refreshVolumeUI() {
    const st = this.engine.getMasterVolumeState();
    const targets = this._volTargets || this.volumeTargets();
    const silent = st.muted || st.volume === 0;
    this._volTargets = targets;

    for (const slider of targets.sliders) {
      slider.value = String(st.volume);
      slider.style.setProperty("--vol-pct", `${st.volume}%`);
      slider.setAttribute("aria-valuetext", st.muted ? "Silenciado" : `${st.volume}%`);
    }
    for (const value of targets.values) value.textContent = `${st.volume}%`;
    for (const mute of targets.mutes) {
      mute.classList.toggle("is-muted", silent);
      mute.setAttribute("aria-pressed", silent ? "true" : "false");
      mute.setAttribute("title", silent ? "Activar sonido (M)" : "Silenciar (M)");
      mute.querySelector(".vol-icon-on")?.classList.toggle("hidden", silent);
      mute.querySelector(".vol-icon-off")?.classList.toggle("hidden", !silent);
    }
    document.body.classList.toggle("master-muted", silent);
  }

  adjustMasterVolume(delta) {
    const st = this.engine.getMasterVolumeState();
    this.engine.setMasterVolume(st.volume + delta);
    this.refreshVolumeUI();
    return this.engine.getMasterVolumeState();
  }

  currentPosition() {
    const deck = this.engine.activeDeck;
    if (!deck) return 0;
    return deck.currentSongTime();
  }

  currentDuration() {
    const deck = this.engine.activeDeck;
    if (deck) return deck.effectiveDuration();
    return this.dj?.currentTrack?.duration || 0;
  }

  markAudioSession(originMode = null) {
    this.hasAudioSession = true;
    this.initialAudioLoaded = true;
    if (originMode === "live" || originMode === "practice") {
      this.lastPlayOriginMode = originMode;
    }
  }

  async ensureInitialAudioLoaded(preferredTrack = null) {
    if (!this.dj || !this.catalog) return;
    if (this.initialAudioLoaded || this.engine.activeDeck || this.dj.isLoadingTrack) {
      this.initialAudioLoaded = true;
      return;
    }
    if (this._loadingInitialAudio || !navigator.onLine) return;
    this._loadingInitialAudio = true;
    try {
      const target = preferredTrack || this.dj.currentTrack || this.catalog.tracks[0];
      await this.dj.selectTrack(target, { autoPlay: false, resetQueue: true });
      this.initialAudioLoaded = true;
    } finally {
      this._loadingInitialAudio = false;
    }
  }

  togglePhonetics() {
    this.showPhonetics = !this.showPhonetics;
    saveSimpleStorage(STORAGE_PHONETICS_KEY, this.showPhonetics ? "1" : "0");
    this.showToast(this.showPhonetics ? "Fonética activada" : "Letra original");
  }

  applyLyricSize() {
    document.documentElement.style.setProperty("--lyric-size", `${this.lyricFontPx}px`);
    document.documentElement.style.setProperty("--fs-lyric-scale", (this.lyricFontPx / 16).toFixed(3));
  }

  changeLyricSize(delta) {
    const next = Math.max(13, Math.min(26, this.lyricFontPx + delta));
    if (next === this.lyricFontPx) return;
    this.lyricFontPx = next;
    this.applyLyricSize();
    saveSimpleStorage(STORAGE_LYRIC_SIZE_KEY, String(next));
    this.showToast(`Letra ${next}px`);
  }

  changeLrcOffset(delta) {
    const song = this.dj?.currentTrack;
    if (!song) return;
    const cur = this.offsetBySong[song.id] || 0;
    const next = Math.round((cur + delta) * 10) / 10;
    this.offsetBySong[song.id] = next;
    saveJsonStorage(STORAGE_OFFSET_KEY, this.offsetBySong);
    this.practiceUI.el.lrcOffsetVal.textContent = `${next >= 0 ? "+" : ""}${next.toFixed(1)}s`;
    this.fullscreenUI?.syncOffsetDisplay?.();
    this.practiceUI.updateLyricHighlight(this.currentPosition(), true);
    if (this.fullscreenUI?.isOpen) {
      this.fullscreenUI.tick(this.currentPosition(), true);
    }
    this.wakeTickLoop();
  }

  async setAudioQuality(nextQuality) {
    const target = nextQuality === "hifi" ? "hifi" : "mp3";
    if (target === this.engine.audioQuality) return;
    this.engine.audioQuality = target;
    saveSimpleStorage("enp1_noel_quality_v1", target);
    this.practiceUI.renderTransport();
    this.liveUI.render();
    this.showToast(target === "hifi" ? "Hi-Fi" : "320k");
    if (!this.dj?.currentTrack || this.dj.interludeReady || this.dj.currentTrack.isLocalCustom) {
      return;
    }
    const wasPlaying = Boolean(this.engine.activeDeck?.isPlaying);
    const pos = this.currentPosition();
    await this.dj.selectTrack(this.dj.currentTrack, {
      autoPlay: wasPlaying,
      startAtSec: pos,
      fromGesture: true,
      resetQueue: false,
      preserveQualitySwitch: true,
    });
  }

  setAppMode(nextMode) {
    if (!["practice", "live", "songbook"].includes(nextMode)) return;
    if (this.sync?.role === "audience" && nextMode !== "songbook") return;
    if (nextMode === "live" && this.midiGuide.enabled) {
      this.midiGuide.setEnabled(false);
    }
    if (nextMode !== "practice" && this.dj) {
      this.dj.practiceBlockPrompt = null;
    }
    this.dj.mode = nextMode;

    if (nextMode !== "songbook") {
      this.songbookUI?.setFollowState?.(false);
      this.songbookUI?.el?.btnRefollow?.classList.add("hidden");
    }

    this.el.modeBtns.forEach((b) => {
      const act = b.dataset.mode === nextMode;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });

    this.el.viewSongbook.classList.toggle("hidden", nextMode !== "songbook");
    this.el.viewPractice.classList.toggle("hidden", nextMode !== "practice");
    this.el.viewLive.classList.toggle("hidden", nextMode !== "live");

    if (nextMode === "live") {
      this.ensureInitialAudioLoaded();
      this.liveUI.render();
      if (this.engine.activeDeck?.isPlaying) this.dj.startMonitor();
    } else if (nextMode === "songbook") {
      this.songbookUI.ensureInitialSelection();
      this.songbookUI.syncReaderButtons();
      if (!this.engine.activeDeck?.isPlaying && this.engine.decks.size > 1) {
        this.engine.enforceMaxDecks([this.engine.activeDeck?.key]);
      }
    } else {
      this.ensureInitialAudioLoaded();
      this.practiceUI.switchMobileTab(this.practiceUI.mobileView);
      this.practiceUI.renderAll();
      requestAnimationFrame(() => {
        if (this.dj?.mode === "practice" && this.practiceUI.midiVisVisible && this.practiceUI.midiRoll?.data) {
          this.practiceUI.midiRoll.ensureSize();
          this.practiceUI.midiRoll.forceRedraw();
          this.practiceUI.midiRoll.render(
            this.currentPosition(),
            performance.now(),
            Boolean(this.engine.activeDeck?.isPlaying)
          );
        }
      });
    }
    this.refreshVolumeUI();
    this.updateGlobalMiniPlayer(this.currentPosition());
    this.updateAmbientVinyl();
    this.wakeTickLoop();
  }

  updateAmbientVinyl() {
    const wrap = this.el.ambientVinyl;
    if (!wrap) return;
    const song = this.dj?.mode === "songbook"
      ? this.songbookUI?.selectedTrack || this.dj?.currentTrack
      : this.dj?.currentTrack || this.songbookUI?.selectedTrack;
    const visible = Boolean(song && this.dj?.mode !== "live" && this.sync?.role !== "audience");
    wrap.classList.toggle("hidden", !visible);
    if (!visible) return;

    const cover = this.el.ambientVinylCover;
    if (cover && cover.dataset.trackId !== song.id) {
      cover.dataset.trackId = song.id;
      cover.src = song.cover ? `./${song.cover}` : "./assets/icons/icon-512.png?v=45";
    }
    const isPlaying = Boolean(this.engine.activeDeck?.track?.id === song.id && this.engine.activeDeck.isPlaying);
    wrap.classList.toggle("is-spinning", isPlaying);
  }

  setGuidePage(index) {
    const pages = this.el.guidePages || [];
    if (!pages.length) return;
    const total = pages.length;
    const clamped = Math.max(0, Math.min(total - 1, Number(index) || 0));
    this.guidePageIdx = clamped;

    pages.forEach((pg, i) => {
      const act = i === clamped;
      pg.classList.toggle("hidden", !act);
      pg.classList.toggle("is-active", act);
    });
    this.el.guideDots?.forEach((dot, i) => {
      const act = i === clamped;
      dot.classList.toggle("active", act);
      dot.setAttribute("aria-selected", act ? "true" : "false");
    });
    const GUIDE_PAGE_TITLES = [
      "Bienvenido a Noël ENP 1",
      "Cancionero y pronunciación",
      "Ensayo multipista y guía MIDI",
      "Cabina en vivo y pantalla completa",
      "Código QR del Cancionero",
    ];
    if (this.el.guideTitle) {
      this.el.guideTitle.textContent = GUIDE_PAGE_TITLES[clamped] || GUIDE_PAGE_TITLES[0];
    }
    if (this.el.guideStepPill) {
      this.el.guideStepPill.textContent = `Paso ${clamped + 1} de ${total}`;
    }
    if (this.el.guideProgressFill) {
      this.el.guideProgressFill.style.width = `${Math.round(((clamped + 1) / total) * 100)}%`;
    }
    const isFirst = clamped === 0;
    const isLast = clamped === total - 1;
    this.el.btnGuidePrev?.classList.toggle("hidden", isFirst);
    this.el.btnGuideNext?.classList.toggle("hidden", isLast);
    this.el.btnGuideStart?.classList.toggle("hidden", !isLast);
  }

  openGuideModal(startPage = 0) {
    this.setGuidePage(startPage);
    this.el.guideModal?.classList.remove("hidden");
  }

  closeGuideModal() {
    this.el.guideModal?.classList.add("hidden");
    saveSimpleStorage(STORAGE_GUIDE_SEEN_KEY, "1");
  }

  openMetadataModal() {
    const song = this.dj?.currentTrack;
    if (!song) return;
    this.el.modalCover.src = `./${song.cover}`;
    applyCoverAura(this.el.modalCoverWrap, song, Boolean(this.engine.activeDeck?.isPlaying));
    this.el.modalBlock.textContent = song.blockTitle;
    this.el.modalSongTitle.textContent = song.title;
    this.el.modalSongArtist.textContent = song.artist || "—";
    this.el.modalSongRole.textContent = `Rol: ${song.role}`;

    const rows = [
      ["Álbum", song.album || "—", false],
      ["Fecha / Año", song.date || song.year || "—", false],
      ["Tempo", song.metronome ? `${song.metronome.bpm} BPM (fijo)` : `${song.bpm} BPM`, false],
      ["Tonalidad", song.key || "—", false],
      ["Duración", fmtTime(song.duration), false],
      ["Sello Discográfico", song.label || "—", true],
      ["Copyright", song.copyright || "—", true],
    ];
    this.el.modalMetaGrid.innerHTML = rows
      .map(
        ([k, v, wide]) => `
        <div class="meta-item${wide ? " wide" : ""}">
          <dt>${escapeHtml(k)}</dt>
          <dd>${escapeHtml(v)}</dd>
        </div>`
      )
      .join("");

    if (song.credits?.length) {
      this.el.modalCreditsWrap.classList.remove("hidden");
      this.el.modalCreditsGrid.innerHTML = song.credits
        .map(
          (c) => `
          <div class="meta-item">
            <dt>${escapeHtml(c.role)}</dt>
            <dd>${escapeHtml(c.name)}</dd>
          </div>`
        )
        .join("");
    } else {
      this.el.modalCreditsWrap.classList.add("hidden");
      this.el.modalCreditsGrid.innerHTML = "";
    }

    const story = this.stories?.[song.id] || null;
    if (this.el.modalStoryWrap) {
      if (story) {
        this.el.modalStoryKicker.textContent = `${story.author || ""} · ${story.year || ""}`;
        this.el.modalStorySummary.textContent = story.summary || "";
        this.el.modalStoryWrap.classList.remove("hidden");
      } else {
        this.el.modalStoryWrap.classList.add("hidden");
      }
    }
    this.el.metaModal.classList.remove("hidden");
  }

  closeMetadataModal() {
    this.el.metaModal.classList.add("hidden");
  }

  openStoryModal(track = null) {
    const song = track || this.dj?.currentTrack;
    if (!song) return;
    const story = this.stories?.[song.id];
    if (!story) return;

    if (this.el.storyModalTitle) this.el.storyModalTitle.textContent = song.title;
    if (this.el.storyCover && song.cover) this.el.storyCover.src = `./${song.cover}`;
    if (this.el.storyAuthorYear) {
      this.el.storyAuthorYear.textContent = `${story.author || "—"} (${story.year || "—"})`;
    }
    if (this.el.storyOrigin) this.el.storyOrigin.textContent = story.origin || "";
    if (this.el.storyParagraphs) {
      this.el.storyParagraphs.innerHTML = (story.fullStory || [])
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("");
    }
    if (this.el.storyCompareWrap) {
      const hasCmp = Boolean(story.frenchVsOriginal);
      this.el.storyCompareWrap.classList.toggle("hidden", !hasCmp);
      if (hasCmp && this.el.storyCompareText) {
        this.el.storyCompareText.textContent = story.frenchVsOriginal;
      }
    }
    if (this.el.storyVersionsWrap) {
      const vers = story.famousVersions || [];
      this.el.storyVersionsWrap.classList.toggle("hidden", !vers.length);
      if (vers.length && this.el.storyVersionsList) {
        this.el.storyVersionsList.innerHTML = vers
          .map((v) => `<li>${escapeHtml(v)}</li>`)
          .join("");
      }
    }
    if (this.el.storyFactWrap) {
      const hasFact = Boolean(story.funFact);
      this.el.storyFactWrap.classList.toggle("hidden", !hasFact);
      if (hasFact && this.el.storyFactText) {
        this.el.storyFactText.textContent = story.funFact;
      }
    }
    this.el.storyModal?.classList.remove("hidden");
  }

  closeStoryModal() {
    this.el.storyModal?.classList.add("hidden");
  }

  updateMediaSession() {
    if (!("mediaSession" in navigator) || !this.dj?.currentTrack) return;
    const song = this.dj.currentTrack;
    try {
      const absCover = new URL(`./${song.cover}`, window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist || "Noël ENP 1",
        album: `${song.album || song.blockTitle} · Noël ENP 1`,
        artwork: [{ src: absCover, sizes: "512x512", type: "image/jpeg" }],
      });
      navigator.mediaSession.playbackState = this.engine.activeDeck?.isPlaying ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", () => this.dj.playOrResume());
      navigator.mediaSession.setActionHandler("pause", () => this.dj.playOrResume());
      navigator.mediaSession.setActionHandler("previoustrack", () => this.skipPrev());
      navigator.mediaSession.setActionHandler("nexttrack", () => this.skipNext());
      navigator.mediaSession.setActionHandler("seekbackward", () =>
        this.dj.seekActive(Math.max(0, this.currentPosition() - 10))
      );
      navigator.mediaSession.setActionHandler("seekforward", () =>
        this.dj.seekActive(this.currentPosition() + 10)
      );
    } catch {}
  }

  updateGlobalMiniPlayer(posSec = 0) {
    const mini = this.el.miniPlayer;
    if (!mini || !this.dj) return;
    const isPlaying = Boolean(this.engine.activeDeck?.isPlaying);
    const activeSession = isPlaying || this.hasAudioSession;
    const mode = this.dj.mode;
    const mobile = window.innerWidth <= 900;

    let show = false;
    if (activeSession && this.dj.currentTrack && !this.fullscreenUI?.isOpen) {
      if (mode === "songbook") show = true;
      else if (mode === "practice" && mobile && this.practiceUI.mobileView !== "player") show = true;
      else if (mode === "live" && mobile && this.liveUI.mobileTab === "queue") show = true;
    }

    const mc = this._miniCache;
    if (mc.show !== show) {
      mc.show = show;
      mini.classList.toggle("hidden", !show);
      document.body.classList.toggle("has-mini-player", show);
    }
    if (!show) return;

    const song = this.dj.currentTrack;
    const dur = this.currentDuration();
    const pctTenth = dur > 0 ? Math.max(0, Math.min(1000, Math.round((posSec / dur) * 1000))) : 0;

    if (mc.trackId !== song.id || mc.isPlaying !== isPlaying || mc.origin !== this.lastPlayOriginMode) {
      mc.trackId = song.id;
      mc.isPlaying = isPlaying;
      mc.origin = this.lastPlayOriginMode;
      if (this.el.miniCover.getAttribute("src") !== `./${song.cover}`) {
        this.el.miniCover.src = `./${song.cover}`;
      }
      applyCoverAura(this.el.miniCoverWrap, song, isPlaying);
      this.el.miniTitle.textContent = song.title;
      const modeTag = this.lastPlayOriginMode === "live" || song.kind === "interlude" ? "En vivo" : "Ensayo";
      const blkTag = song.kind === "interlude" ? "Intermedio" : `Bloque ${song.block}`;
      if (this.el.miniSub) this.el.miniSub.textContent = `${modeTag} · ${blkTag}`;
      this.el.miniArtist.textContent = song.artist || song.role || "—";
      this.el.miniIconPlay.classList.toggle("hidden", isPlaying);
      this.el.miniIconPause.classList.toggle("hidden", !isPlaying);
    }
    if (mc.pctTenth !== pctTenth && this.el.miniProgressFill) {
      mc.pctTenth = pctTenth;
      this.el.miniProgressFill.style.width = `${(pctTenth / 10).toFixed(1)}%`;
    }
  }

  wireGlobal() {
    this.wireVolumeControls();

    this.el.modeBtns.forEach((b) =>
      b.addEventListener("click", () => this.setAppMode(b.dataset.mode))
    );

    this.el.btnOpenGuide?.addEventListener("click", () => this.openGuideModal(0));
    this.el.btnOpenQr?.addEventListener("click", () => this.openGuideModal(4));
    this.el.btnCloseGuide?.addEventListener("click", () => this.closeGuideModal());
    this.el.btnGuideStart?.addEventListener("click", () => this.closeGuideModal());
    this.el.btnGuidePrev?.addEventListener("click", () => this.setGuidePage(this.guidePageIdx - 1));
    this.el.btnGuideNext?.addEventListener("click", () => this.setGuidePage(this.guidePageIdx + 1));
    this.el.guideDots?.forEach((dot) =>
      dot.addEventListener("click", () => this.setGuidePage(Number(dot.dataset.guideDot || 0)))
    );
    this.el.btnCopyQrLink?.addEventListener("click", async () => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(SONGBOOK_SHARE_URL);
        } else {
          const tmp = document.createElement("textarea");
          tmp.value = SONGBOOK_SHARE_URL;
          tmp.setAttribute("readonly", "");
          tmp.style.position = "fixed";
          tmp.style.opacity = "0";
          document.body.appendChild(tmp);
          tmp.select();
          document.execCommand("copy");
          tmp.remove();
        }
        this.showToast("Enlace del Cancionero copiado");
      } catch {
        this.showToast("Comparte: " + SONGBOOK_SHARE_URL);
      }
    });
    if (this.el.guidePagesWrap) {
      let swipeX = null;
      let swipeY = null;
      this.el.guidePagesWrap.addEventListener("touchstart", (ev) => {
        if (ev.touches.length === 1) {
          swipeX = ev.touches[0].clientX;
          swipeY = ev.touches[0].clientY;
        }
      }, { passive: true });
      this.el.guidePagesWrap.addEventListener("touchend", (ev) => {
        if (swipeX === null || !ev.changedTouches.length) return;
        const dx = ev.changedTouches[0].clientX - swipeX;
        const dy = ev.changedTouches[0].clientY - swipeY;
        swipeX = null;
        swipeY = null;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          this.setGuidePage(dx < 0 ? this.guidePageIdx + 1 : this.guidePageIdx - 1);
        }
      }, { passive: true });
    }
    this.el.guideModal?.addEventListener("click", (e) => {
      if (e.target === this.el.guideModal) this.closeGuideModal();
    });
    this.el.guideModeBtns.forEach((btn) =>
      btn.addEventListener("click", () => {
        const targetMode = btn.dataset.guideMode;
        if (targetMode) this.setAppMode(targetMode);
        this.closeGuideModal();
      })
    );

    for (const [id, delta] of [
      ["sb-font-down", -1],
      ["sb-font-up", 1],
      ["prac-font-down", -1],
      ["prac-font-up", 1],
      ["fs-font-down", -1],
      ["fs-font-up", 1],
    ]) {
      document.getElementById(id)?.addEventListener("click", () => this.changeLyricSize(delta));
    }

    this.el.miniOpenPlayer?.addEventListener("click", () => {
      const target = this.lastPlayOriginMode === "live" ? "live" : "practice";
      this.setAppMode(target);
      if (target === "practice") this.practiceUI.switchMobileTab("player");
      else this.liveUI.setMobileTab("deck");
    });
    this.el.miniPlay?.addEventListener("click", async () => {
      this.engine.ensureContext(true);
      await this.ensureInitialAudioLoaded();
      this.markAudioSession(this.dj.mode === "live" ? "live" : this.lastPlayOriginMode);
      this.dj.playOrResume();
    });
    this.el.miniNext?.addEventListener("click", () => {
      this.skipNext();
    });
    this.el.miniFullscreen?.addEventListener("click", () => {
      this.fullscreenUI.open();
    });

    this.el.btnForceRefresh?.addEventListener("click", async () => {
      const button = this.el.btnForceRefresh;
      if (button.disabled) return;
      button.disabled = true;
      this.showToast("Buscando actualización…");
      try {
        if ("serviceWorker" in navigator && this.catalog && !this.catalog.localMode) {
          let reg = await navigator.serviceWorker.getRegistration();
          if (!reg) reg = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 8000);
            reg.update().catch(() => {}).finally(() => {
              clearTimeout(timer);
              resolve();
            });
          });

          let worker = reg.waiting;
          if (!worker && reg.installing) {
            worker = await new Promise((resolve) => {
              const installing = reg.installing;
              let done = false;
              const finish = (value) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                installing.removeEventListener("statechange", checkState);
                resolve(value);
              };
              const checkState = () => {
                if (reg.waiting) finish(reg.waiting);
                else if (installing.state === "installed") finish(installing);
                else if (installing.state === "activated") finish(installing);
                else if (installing.state === "redundant") finish(null);
              };
              const timer = setTimeout(() => finish(null), 30000);
              installing.addEventListener("statechange", checkState);
              checkState();
            });
          }

          if (worker && worker.state !== "activated") {
            const activated = new Promise((resolve) => {
              if (worker.state === "activated") return resolve(true);
              const finish = (value) => {
                clearTimeout(timer);
                worker.removeEventListener("statechange", checkState);
                resolve(value);
              };
              const checkState = () => {
                if (worker.state === "activated") finish(true);
                else if (worker.state === "redundant") finish(false);
              };
              const timer = setTimeout(() => finish(false), 5000);
              worker.addEventListener("statechange", checkState);
              worker.postMessage({ type: "SKIP_WAITING" });
              checkState();
            });
            await activated;
          }
        }
      } catch (err) {
        console.warn("No se pudo comprobar la actualización; se recargará por solicitud manual.", err);
      }
      window.location.reload();
    });

    const resumeSuspendedCtx = () => {
      const ctx = this.engine.ctx;
      if (ctx && ctx.state !== "running" && this.engine.activeDeck?.isPlaying) {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", resumeSuspendedCtx, { passive: true });
    window.addEventListener("touchend", resumeSuspendedCtx, { passive: true });
    window.addEventListener("keydown", resumeSuspendedCtx, { passive: true });

    this.el.btnCloseMeta.addEventListener("click", () => this.closeMetadataModal());
    this.el.metaModal.addEventListener("click", (e) => {
      if (e.target === this.el.metaModal) this.closeMetadataModal();
    });
    this.el.btnMetaStoryMore?.addEventListener("click", () => {
      const song = this.dj?.currentTrack;
      this.closeMetadataModal();
      if (song) this.openStoryModal(song);
    });
    this.el.btnCloseStory?.addEventListener("click", () => this.closeStoryModal());
    this.el.storyModal?.addEventListener("click", (e) => {
      if (e.target === this.el.storyModal) this.closeStoryModal();
    });

    if (isIOSDevice && !isStandalone) {
      this.el.btnIosTip.classList.remove("hidden");
      if (loadSimpleStorage(STORAGE_BANNER_KEY) !== "1") {
        this.el.iosBanner.classList.remove("hidden");
      }
      this.el.btnIosTip.addEventListener("click", () => {
        this.el.iosBanner.classList.toggle("hidden");
      });
    }
    this.el.btnCloseBanner.addEventListener("click", () => {
      this.el.iosBanner.classList.add("hidden");
      saveSimpleStorage(STORAGE_BANNER_KEY, "1");
    });

    document.addEventListener("keydown", (e) => {
      const tag = e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target.isContentEditable) return;
      if (e.repeat) return;
      if (this.sync?.role === "audience" && e.code !== "Escape") return;
      if (
        e.code === "Space" &&
        e.target.closest("button, a, [role='button'], [role='slider'], [role='tab']")
      ) {
        return;
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const searchId =
          this.dj?.mode === "songbook"
            ? "songbook-search"
            : this.dj?.mode === "live"
              ? "live-queue-search"
              : "practice-search";
        const input = document.getElementById(searchId);
        if (input) {
          e.preventDefault();
          input.focus();
          input.select?.();
        }
      } else if (e.code === "Escape") {
        if (this.sync?.el?.remoteModal && !this.sync.el.remoteModal.classList.contains("hidden")) {
          this.sync.closeRemotePanel();
        } else if (this.sync?.el?.modal && !this.sync.el.modal.classList.contains("hidden")) {
          this.sync.closeModal();
        } else if (this.el.storyModal && !this.el.storyModal.classList.contains("hidden")) {
          this.closeStoryModal();
        } else if (this.el.guideModal && !this.el.guideModal.classList.contains("hidden")) {
          this.closeGuideModal();
        } else if (this.fullscreenUI.isOpen) {
          if (
            this.fullscreenUI.el.optionsMenu?.open ||
            this.fullscreenUI.el.volumeMenu?.open ||
            this.fullscreenUI.drawerOpen
          ) {
            this.fullscreenUI.closeAllPopovers();
          } else {
            this.fullscreenUI.close();
          }
        } else {
          this.closeMetadataModal();
        }
      } else if (e.code === "Space" && this.dj?.mode !== "songbook") {
        e.preventDefault();
        this.engine.ensureContext(true);
        this.dj.playOrResume();
      } else if (e.code === "ArrowUp" || e.code === "ArrowDown") {
        e.preventDefault();
        this.adjustMasterVolume(e.code === "ArrowUp" ? 5 : -5);
      } else if (e.code === "KeyM") {
        e.preventDefault();
        this.engine.ensureContext(true);
        const muted = this.engine.toggleMasterMute();
        this.refreshVolumeUI();
        this.showToast(muted ? "Silencio activado" : "Sonido activado");
      } else if (e.shiftKey && e.code === "ArrowLeft") {
        e.preventDefault();
        this.skipPrev();
      } else if (e.shiftKey && e.code === "ArrowRight") {
        e.preventDefault();
        this.skipNext();
      } else if (
        this.el.guideModal &&
        !this.el.guideModal.classList.contains("hidden") &&
        (e.code === "ArrowLeft" || e.code === "ArrowRight")
      ) {
        e.preventDefault();
        this.setGuidePage(this.guidePageIdx + (e.code === "ArrowRight" ? 1 : -1));
      } else if (e.code === "ArrowLeft" && this.dj?.mode !== "songbook") {
        this.dj.seekActive(Math.max(0, this.currentPosition() - 5));
      } else if (e.code === "ArrowRight" && this.dj?.mode !== "songbook") {
        this.dj.seekActive(this.currentPosition() + 5);
      }
    });
  }

  setupServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  }

  updateModeLiveDot() {
    const playing = Boolean(this.engine.activeDeck?.isPlaying);
    const liveOrigin = this.lastPlayOriginMode === "live" || this.dj?.mode === "live";
    const sig = `${playing ? 1 : 0}|${liveOrigin ? 1 : 0}`;
    if (sig === this._lastDotSig) return;
    this._lastDotSig = sig;
    for (let i = 0; i < this._modeDots.length; i++) {
      const item = this._modeDots[i];
      const show = playing && ((item.mode === "live" && liveOrigin) || (item.mode === "practice" && !liveOrigin));
      item.dot.classList.toggle("hidden", !show);
    }
  }

  wakeTickLoop() {
    if (this._rafId !== null || document.hidden) return;
    this._rafId = requestAnimationFrame((t) => this.tickLoop(t));
  }

  tickLoop(now = performance.now()) {
    this._rafId = null;
    if (document.hidden) return;
    this.engine.checkTransitionClock();
    const isPlaying = Boolean(this.engine.activeDeck?.isPlaying);
    const activeMotion =
      isPlaying ||
      Boolean(this.sync?.isFollowingActive?.() && this.sync.remoteState?.isPlaying) ||
      Boolean(this.engine.transition) ||
      this.practiceUI.isScrubbing ||
      this.liveUI.isScrubbing ||
      this.fullscreenUI.isScrubbing ||
      Boolean(this.practiceUI.midiRoll?.hasActiveParticles()) ||
      Boolean(this.fullscreenUI.midiRoll?.hasActiveParticles());

    const idleStepMs = isAndroidDevice ? 200 : 140;
    const motionStepMs = isAndroidDevice ? 50 : isIOSDevice ? 32 : 0;
    const stepMs = activeMotion ? motionStepMs : idleStepMs;
    if (now - this._lastIdleUiMs >= stepMs) {
      this._lastIdleUiMs = now;
      this.updateModeLiveDot();
      this.updateAmbientVinyl();
      const pos = this.currentPosition();
      if (this.dj?.mode === "practice") {
        this.practiceUI.tick(pos, now);
      } else if (this.dj?.mode === "live") {
        this.liveUI.tick(pos);
      } else if (this.dj?.mode === "songbook") {
        this.songbookUI.tick(pos);
      }
      if (this.fullscreenUI.isOpen) {
        this.fullscreenUI.tick(pos, false, now);
      }
      if (this.midiGuide.enabled) {
        this.midiGuide.tick();
      }
      this.updateGlobalMiniPlayer(pos);
    }

    if (activeMotion) {
      this._rafId = requestAnimationFrame((t) => this.tickLoop(t));
    }
  }

  exposeDebugHook() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("debug") !== "1") return;
    window.__noelDebug = {
      activeTrackId: () => this.dj.currentTrack?.id || null,
      seekActive: (sec) => this.dj.seekActive(Number(sec)),
      mixNow: () => this.dj.mixNow(),
      skipNext: () => this.skipNext(),
      skipPrev: () => this.skipPrev(),
      volumeState: () => this.engine.getMasterVolumeState(),
      setVolume: (pct) => {
        this.engine.setMasterVolume(pct);
        this.refreshVolumeUI();
        return this.engine.getMasterVolumeState();
      },
      toggleMute: () => {
        this.engine.toggleMasterMute();
        this.refreshVolumeUI();
        return this.engine.getMasterVolumeState();
      },
      openVote: () => this.dj.openVote(),
      closeGuide: () => this.closeGuideModal(),
      openGuide: (p = 0) => this.openGuideModal(p),
      setGuidePage: (p = 0) => this.setGuidePage(p),
      guidePage: () => this.guidePageIdx,
      guideOpen: () => Boolean(this.el.guideModal && !this.el.guideModal.classList.contains("hidden")),
      globalStemMix: () => this.engine.globalStemMix,
      setVoteSeconds: (n) => {
        this.dj.voteSeconds = Math.max(1, Number(n));
        if (this.dj.voteOpen) this.dj.voteRemaining = this.dj.voteSeconds;
        this.dj.persistSettings();
        this.voteUI?.render();
      },
      isAndroid: isAndroidDevice,
      deckCount: () => this.engine.decks.size,
      pitchLockActive: () => Boolean(this.engine.workletReady),
      perfState: () => ({
        rafActive: this._rafId !== null,
        deckCount: this.engine.decks.size,
        activeDeckBuffersReleased: Boolean(this.engine.activeDeck?.buffersReleased),
        activeDeckRawBufferKeys: Object.keys(this.engine.activeDeck?.buffers || {}).length,
        fxBusesCreated: Boolean(this.engine.reverbConvolver),
      }),
      midiState: () => ({
        enabled: this.midiGuide.enabled,
        maintenance: Boolean(this.dj?.currentTrack?.midi?.maintenance),
        trackId: this.midiGuide.currentTrack?.id || null,
        loadedVoices: this.midiGuide.getLoadedVoiceKeys(),
        activeVoicesCount: this.midiGuide.activeNodesCount(),
        metroVol: Math.round(this.engine.metronomeVolume * 100),
      }),
      midiVisState: () => ({
        practiceVisible: Boolean(
          this.practiceUI.el.midiRollWrap &&
          !this.practiceUI.el.midiRollWrap.classList.contains("hidden")
        ),
        practiceHasData: Boolean(this.practiceUI.midiRoll?.data),
        practiceVoices: (this.practiceUI.midiRoll?.voices || []).map((v) => ({
          key: v.key,
          label: v.label,
          color: v.theme.fill,
        })),
        practiceCue: this.practiceUI.el.midiRollCue?.textContent?.trim() || "",
        practiceLegendCount: this.practiceUI.el.midiRollLegend?.children?.length || 0,
        fsVisible: Boolean(
          this.fullscreenUI.el.midiRollWrap &&
          !this.fullscreenUI.el.midiRollWrap.classList.contains("hidden")
        ),
        fsHasData: Boolean(this.fullscreenUI.midiRoll?.data),
        fsCue: this.fullscreenUI.el.midiRollCue?.textContent?.trim() || "",
      }),
      transitionInfo: () => {
        const t = this.engine.transition;
        return t
          ? {
              method: t.method,
              bpmSync: t.bpmSync,
              rateOutTarget: t.rateOutTarget,
              rateIn: t.rateIn,
              outRate: t.outDeck?.currentRate(),
              inRate: t.inDeck?.currentRate(),
            }
          : null;
      },
      waveformState: () => ({
        visible: Boolean(this.fullscreenUI.waveformVisible),
        scaleMode: this.fullscreenUI.waveformScaleMode || "volume",
        layers: { ...(this.fullscreenUI.waveformLayerVis || {}) },
        lastDrawnStems: [...(this.fullscreenUI._lastDrawnStems || [])],
        lastStemScales: { ...(this.fullscreenUI._lastStemScales || {}) },
        keys: this.fullscreenUI.waveformKeys || [],
        peakCounts: Object.fromEntries(
          Object.entries(this.engine.activeDeck?.waveformPeaks || {}).map(([k, v]) => [k, v?.length || 0])
        ),
      }),
      state: () => ({
        mode: this.dj.mode,
        activeTrackId: this.dj.currentTrack?.id || null,
        isPlaying: Boolean(this.engine.activeDeck?.isPlaying),
        initialAudioLoaded: this.initialAudioLoaded,
        hasAudioSession: this.hasAudioSession,
        continuous: this.dj.continuous,
        mixes: this.dj.mixes,
        fxMode: this.dj.fxMode,
        b4Mode: this.dj.b4Mode,
        b4Length: this.dj.b4Length,
        isMixingNow: this.dj.isMixingNow,
        transition: this.engine.getTransitionProgress(),
        currentBlockId: this.dj.currentBlockId,
        interludeReady: this.dj.interludeReady ? this.dj.interludeReady.nextBlockId : null,
        practiceBlockPrompt: this.dj.practiceBlockPrompt,
        eventFinished: this.dj.eventFinished,
        voteOpen: this.dj.voteOpen,
        voteRemaining: this.dj.voteRemaining,
        nextTrackId: this.dj.getUpNextTrack()?.id || null,
        deckCount: this.engine.decks.size,
        pos: this.currentPosition(),
      }),
      sync: {
        role: () => this.sync.role,
        roomCode: () => this.sync.roomCode,
        adminPin: () => this.sync.adminPin,
        baseUrl: () => this.sync.baseUrl,
        remoteState: () => this.sync.remoteState,
        pos: () => this.sync.getInterpolatedPosition(),
        startHost: (opts) => this.sync.startHostSession(opts),
        joinAudience: (code, opts) => this.sync.joinAudience(code, opts),
        joinAdmin: (code, pin, opts) => this.sync.joinAdmin(code, pin, opts),
        sendCommand: (cmd, payload) => this.sync.sendCommand(cmd, payload),
        pushNow: () => this.sync.pushStateNow(),
        pullNow: () => this.sync.pollCommands(),
        stop: () => this.sync.stopSession(true),
      },
    };
  }

  async init() {
    document.documentElement.classList.toggle("is-android", isAndroidDevice);
    document.documentElement.classList.toggle("is-ios", isIOSDevice);
    this.wireGlobal();
    if (!isAndroidDevice) {
      initSnowCanvas(this.el.snowCanvas, () => ({
        bpm: this.dj?.currentTrack?.bpm || 95,
        rate: this.engine.activeDeck?.currentRate() || this.engine.playbackRate,
        isPlaying: Boolean(this.engine.activeDeck?.isPlaying),
      }));
    }

    this.engine.onMetronomeFlash = (on, isDown) => {
      this.practiceUI.el.btnMetronome.classList.toggle("beat-flash", on);
      this.practiceUI.el.btnMetronome.classList.toggle("beat-down", on && isDown);
    };
    this.engine.onLoadProgress = (pct) => {
      const bar = this.practiceUI.el.audioLoadBar;
      const fill = this.practiceUI.el.audioLoadFill;
      if (pct >= 100) {
        bar.classList.add("hidden");
      } else {
        bar.classList.remove("hidden");
        fill.style.width = `${pct}%`;
      }
    };
    this.engine.onLoadError = (err) => {
      this.practiceUI.el.audioLoadBar.classList.add("hidden");
      if (!navigator.onLine) {
        this.practiceUI.el.offlineNotice.classList.remove("hidden");
      } else {
        console.error(err);
      }
    };

    try {
      const [catResp, phonResp, transResp, storyResp] = await Promise.all([
        fetch("./data/catalog.json?v=45", { cache: "no-cache" }),
        fetch("./data/phonetics.json?v=45", { cache: "no-cache" }).catch(() => null),
        fetch("./data/translations.json?v=45", { cache: "no-cache" }).catch(() => null),
        fetch("./data/stories.json?v=45", { cache: "no-cache" }).catch(() => null),
      ]);
      if (!catResp.ok) throw new Error(`HTTP ${catResp.status}`);
      this.catalog = await catResp.json();
      if (this.catalog?.localMode) {
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
        }
      } else {
        this.setupServiceWorker();
      }
      if (phonResp && phonResp.ok) {
        this.phonetics = await phonResp.json();
      }
      if (transResp && transResp.ok) {
        this.translations = await transResp.json();
      }
      if (storyResp && storyResp.ok) {
        this.stories = await storyResp.json();
        this.songbookUI?.renderStoryCard?.(this.songbookUI.selectedTrack);
      }
      if (this.catalog?.localMode && loadSimpleStorage("enp1_noel_quality_v1") == null) {
        this.engine.audioQuality = "hifi";
      }
      if (this.el.eventSubtitle) {
        this.el.eventSubtitle.textContent = this.catalog?.localMode
          ? "Festival Navideño · ENP 1 · Modo local"
          : "Festival Navideño · ENP 1 · 8 dic";
      }

      this.dj = new DJController(this.catalog, this.engine);
      this.voteUI = new VoteUI(this);

      this.dj.onStateChange = () => {
        if (this.engine.activeDeck?.isPlaying || (this.dj.isLoadingTrack && this.dj.pendingAutoPlay)) {
          this.markAudioSession(this.dj.mode === "live" || this.dj.currentTrack?.kind === "interlude" ? "live" : "practice");
        }
        if (this.dj.mode === "practice") this.practiceUI.renderAll();
        else if (this.dj.mode === "live") this.liveUI.render();
        else if (this.dj.mode === "songbook") this.songbookUI.syncReaderButtons();
        if (this.fullscreenUI.isOpen) this.fullscreenUI.syncWithTrack();
        this.updateGlobalMiniPlayer(this.currentPosition());
        this.updateMediaSession();
        this.sync?.notifyHostChange?.();
        this.wakeTickLoop();
      };
      this.dj.onVoteChange = () => {
        this.voteUI.render();
        this.sync?.notifyHostChange?.();
      };

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          if (!this.engine.activeDeck?.isPlaying && this.engine.decks.size > 1) {
            this.engine.enforceMaxDecks([this.engine.activeDeck?.key]);
          }
        } else {
          this.wakeTickLoop();
        }
      });

      const params = new URLSearchParams(window.location.search);
      const reqMode = params.get("mode");
      const initialMode = ["practice", "live", "songbook"].includes(reqMode) ? reqMode : "songbook";
      this.dj.mode = initialMode;
      this.setAppMode(initialMode);
      this.exposeDebugHook();

      this.songbookUI.ensureInitialSelection();
      if (!navigator.onLine) {
        this.practiceUI.el.offlineNotice.classList.remove("hidden");
      } else if (initialMode !== "songbook") {
        await this.ensureInitialAudioLoaded();
      }

      await this.sync.init();

      // Open interactive tutorial ONLY on the very first visit
      if (params.get("noguide") !== "1" && !params.get("sync") && !this.sync?.autoConnectShown && loadSimpleStorage(STORAGE_GUIDE_SEEN_KEY) !== "1") {
        this.openGuideModal(0);
      }

      this.wakeTickLoop();
    } catch (err) {
      console.error(err);
      this.practiceUI.el.offlineNotice.classList.remove("hidden");
      this.practiceUI.renderPlaylist();
      this.songbookUI?.ensureInitialSelection();
    }
  }
}

const app = new NoelApp();
app.init();
