import { DJController } from "./dj.js?v=13";
import { AudioEngine, loadJsonStorage, loadSimpleStorage, saveJsonStorage, saveSimpleStorage } from "./engine.js?v=13";
import { initSnowCanvas } from "./snow.js?v=13";
import { FullscreenUI } from "./ui-fullscreen.js?v=13";
import { LiveUI } from "./ui-live.js?v=13";
import { escapeHtml, fmtTime, PracticeUI } from "./ui-practice.js?v=13";
import { SongbookUI } from "./ui-songbook.js?v=13";
import { VoteUI } from "./ui-vote.js?v=13";

const STORAGE_OFFSET_KEY = "enp1_noel_lrc_offset_v1";
const STORAGE_PHONETICS_KEY = "enp1_noel_phonetics_v1";
const STORAGE_BANNER_KEY = "enp1_noel_ios_banner_dismissed";
const STORAGE_APP_MODE_KEY = "enp1_noel_app_mode_v1";

const isIOS =
  /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;

class NoelApp {
  constructor() {
    this.catalog = null;
    this.phonetics = {};
    this.engine = new AudioEngine();
    this.dj = null;

    this.offsetBySong = loadJsonStorage(STORAGE_OFFSET_KEY, {});
    this.showPhonetics = loadSimpleStorage(STORAGE_PHONETICS_KEY) === "1";

    this.el = {
      snowCanvas: document.getElementById("snow-canvas"),
      eventSubtitle: document.getElementById("event-subtitle"),
      modeBtns: Array.from(document.querySelectorAll(".top-mode-btn")),
      viewPractice: document.getElementById("view-practice"),
      viewLive: document.getElementById("view-live"),
      viewSongbook: document.getElementById("view-songbook"),
      btnIosTip: document.getElementById("btn-ios-tip"),
      btnForceRefresh: document.getElementById("btn-force-refresh"),
      iosBanner: document.getElementById("ios-install-banner"),
      btnCloseBanner: document.getElementById("btn-close-banner"),
      metaModal: document.getElementById("meta-modal"),
      btnCloseMeta: document.getElementById("btn-close-meta"),
      modalCover: document.getElementById("modal-cover"),
      modalBlock: document.getElementById("modal-block"),
      modalSongTitle: document.getElementById("modal-song-title"),
      modalSongArtist: document.getElementById("modal-song-artist"),
      modalSongRole: document.getElementById("modal-song-role"),
      modalMetaGrid: document.getElementById("modal-meta-grid"),
      modalCreditsWrap: document.getElementById("modal-credits-wrap"),
      modalCreditsGrid: document.getElementById("modal-credits-grid"),
      toast: document.getElementById("toast"),
    };

    this.practiceUI = new PracticeUI(this);
    this.liveUI = new LiveUI(this);
    this.songbookUI = new SongbookUI(this);
    this.fullscreenUI = new FullscreenUI(this);
    this.voteUI = null;
  }

  showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.el.toast.classList.add("hidden"), 2000);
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

  togglePhonetics() {
    this.showPhonetics = !this.showPhonetics;
    saveSimpleStorage(STORAGE_PHONETICS_KEY, this.showPhonetics ? "1" : "0");
    this.showToast(this.showPhonetics ? "Fonética activada" : "Letra original");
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
  }

  async setAudioQuality(nextQuality) {
    const target = nextQuality === "hifi" ? "hifi" : "mp3";
    if (target === this.engine.audioQuality) return;
    this.engine.audioQuality = target;
    saveSimpleStorage("enp1_noel_quality_v1", target);
    this.practiceUI.renderTransport();
    this.liveUI.render();
    this.showToast(target === "hifi" ? "Hi-Fi" : "320k");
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
    this.dj.mode = nextMode;
    saveSimpleStorage(STORAGE_APP_MODE_KEY, nextMode);

    this.el.modeBtns.forEach((b) => {
      const act = b.dataset.mode === nextMode;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });

    this.el.viewPractice.classList.toggle("hidden", nextMode !== "practice");
    this.el.viewLive.classList.toggle("hidden", nextMode !== "live");
    this.el.viewSongbook.classList.toggle("hidden", nextMode !== "songbook");
    this.practiceUI.switchMobileTab(this.practiceUI.mobileView);

    if (nextMode === "live") {
      this.liveUI.render();
      if (this.engine.activeDeck?.isPlaying) this.dj.startMonitor();
    } else if (nextMode === "songbook") {
      this.songbookUI.ensureInitialSelection();
    } else {
      this.practiceUI.renderAll();
    }
  }

  openMetadataModal() {
    const song = this.dj?.currentTrack;
    if (!song) return;
    this.el.modalCover.src = `./${song.cover}`;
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
    this.el.metaModal.classList.remove("hidden");
  }

  closeMetadataModal() {
    this.el.metaModal.classList.add("hidden");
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
        artwork: [{ src: absCover, sizes: "1000x1000", type: "image/jpeg" }],
      });
      navigator.mediaSession.playbackState = this.engine.activeDeck?.isPlaying ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", () => this.dj.playOrResume());
      navigator.mediaSession.setActionHandler("pause", () => this.dj.playOrResume());
      navigator.mediaSession.setActionHandler("previoustrack", () => this.dj.skipToPrev());
      navigator.mediaSession.setActionHandler("nexttrack", () => this.dj.skipToNext());
      navigator.mediaSession.setActionHandler("seekbackward", () =>
        this.dj.seekActive(Math.max(0, this.currentPosition() - 10))
      );
      navigator.mediaSession.setActionHandler("seekforward", () =>
        this.dj.seekActive(this.currentPosition() + 10)
      );
    } catch {}
  }

  wireGlobal() {
    this.el.modeBtns.forEach((b) =>
      b.addEventListener("click", () => this.setAppMode(b.dataset.mode))
    );
    this.el.btnForceRefresh?.addEventListener("click", async () => {
      try {
        document.cookie.split(";").forEach((c) => {
          const name = c.split("=")[0].trim();
          if (!name) return;
          document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
          document.cookie = `${name}=; path=${window.location.pathname}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        });
        document.cookie = "enp1_build=v13; path=/; max-age=31536000; SameSite=Lax";
        localStorage.removeItem("enp1_noel_lrc_offset_v1");
        localStorage.setItem("enp1_app_build", "v13");
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
        }
      } catch {}
      window.location.reload();
    });
    const resumeSuspendedCtx = () => {
      const ctx = this.engine.ctx;
      if (ctx && ctx.state !== "running" && this.engine.activeDeck?.isPlaying) {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", resumeSuspendedCtx, { passive: true });
    window.addEventListener("keydown", resumeSuspendedCtx, { passive: true });
    this.el.btnCloseMeta.addEventListener("click", () => this.closeMetadataModal());
    this.el.metaModal.addEventListener("click", (e) => {
      if (e.target === this.el.metaModal) this.closeMetadataModal();
    });

    if (isIOS && !isStandalone) {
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
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.code === "Escape") {
        if (this.fullscreenUI.isOpen) this.fullscreenUI.close();
        else this.closeMetadataModal();
      } else if (e.code === "Space" && this.dj.mode !== "songbook") {
        e.preventDefault();
        this.engine.ensureContext(true);
        this.dj.playOrResume();
      } else if (e.code === "ArrowLeft" && this.dj.mode !== "songbook") {
        this.dj.seekActive(Math.max(0, this.currentPosition() - 5));
      } else if (e.code === "ArrowRight" && this.dj.mode !== "songbook") {
        this.dj.seekActive(this.currentPosition() + 5);
      }
    });
  }

  setupServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    const hadCtrl = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadCtrl && !sessionStorage.getItem("enp1_reloaded_v13")) {
        sessionStorage.setItem("enp1_reloaded_v13", "1");
        window.location.reload();
      }
    });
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
    const liveMode = this.dj?.mode === "live";
    this.el.modeBtns.forEach((b) => {
      const dot = b.querySelector(".mode-live-dot");
      if (!dot) return;
      const show = playing && ((b.dataset.mode === "live" && liveMode) || (b.dataset.mode === "practice" && !liveMode));
      dot.classList.toggle("hidden", !show);
    });
  }

  tickLoop() {
    this.engine.checkTransitionClock();
    this.updateModeLiveDot();
    const pos = this.currentPosition();
    if (this.dj?.mode === "practice") {
      this.practiceUI.tick(pos);
    } else if (this.dj?.mode === "live") {
      this.liveUI.tick(pos);
    } else if (this.dj?.mode === "songbook") {
      this.songbookUI.tick(pos);
    }
    if (this.fullscreenUI.isOpen) {
      this.fullscreenUI.tick(pos);
    }
    requestAnimationFrame(() => this.tickLoop());
  }

  exposeDebugHook() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("debug") !== "1") return;
    window.__noelDebug = {
      activeTrackId: () => this.dj.currentTrack?.id || null,
      seekActive: (sec) => this.dj.seekActive(Number(sec)),
      mixNow: () => this.dj.mixNow(),
      openVote: () => this.dj.openVote(),
      setVoteSeconds: (n) => {
        this.dj.voteSeconds = Math.max(1, Number(n));
        if (this.dj.voteOpen) this.dj.voteRemaining = this.dj.voteSeconds;
        this.dj.persistSettings();
        this.voteUI?.render();
      },
      deckCount: () => this.engine.decks.size,
      pitchLockActive: () => Boolean(this.engine.workletReady),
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
      state: () => ({
        mode: this.dj.mode,
        activeTrackId: this.dj.currentTrack?.id || null,
        isPlaying: Boolean(this.engine.activeDeck?.isPlaying),
        continuous: this.dj.continuous,
        mixes: this.dj.mixes,
        fxMode: this.dj.fxMode,
        b4Mode: this.dj.b4Mode,
        b4Length: this.dj.b4Length,
        isMixingNow: this.dj.isMixingNow,
        transition: this.engine.getTransitionProgress(),
        currentBlockId: this.dj.currentBlockId,
        interludeReady: this.dj.interludeReady ? this.dj.interludeReady.nextBlockId : null,
        eventFinished: this.dj.eventFinished,
        voteOpen: this.dj.voteOpen,
        voteRemaining: this.dj.voteRemaining,
        nextTrackId: this.dj.getUpNextTrack()?.id || null,
        deckCount: this.engine.decks.size,
        pos: this.currentPosition(),
      }),
    };
  }

  async init() {
    this.wireGlobal();
    initSnowCanvas(this.el.snowCanvas, () => ({
      bpm: this.dj?.currentTrack?.bpm || 95,
      rate: this.engine.activeDeck?.currentRate() || this.engine.playbackRate,
      isPlaying: Boolean(this.engine.activeDeck?.isPlaying),
    }));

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
      const [catResp, phonResp] = await Promise.all([
        fetch("./data/catalog.json?v=13", { cache: "no-cache" }),
        fetch("./data/phonetics.json?v=13", { cache: "no-cache" }).catch(() => null),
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
      if (this.catalog?.localMode && loadSimpleStorage("enp1_noel_quality_v1") == null) {
        this.engine.audioQuality = "hifi";
      }
      if (this.el.eventSubtitle) {
        this.el.eventSubtitle.textContent = this.catalog?.localMode
          ? "Liam Durán 508 · Modo Local"
          : "Liam Durán 508";
      }

      this.dj = new DJController(this.catalog, this.engine);
      this.voteUI = new VoteUI(this);

      this.dj.onStateChange = () => {
        if (this.dj.mode === "practice") this.practiceUI.renderAll();
        else if (this.dj.mode === "live") this.liveUI.render();
        if (this.fullscreenUI.isOpen) this.fullscreenUI.syncWithTrack();
        this.updateMediaSession();
      };
      this.dj.onVoteChange = () => this.voteUI.render();

      const savedMode = loadSimpleStorage(STORAGE_APP_MODE_KEY);
      this.dj.mode = ["practice", "live", "songbook"].includes(savedMode) ? savedMode : "practice";
      this.setAppMode(this.dj.mode);
      this.exposeDebugHook();

      if (navigator.onLine) {
        await this.dj.selectTrack(this.catalog.tracks[0], { autoPlay: false });
      } else {
        this.practiceUI.el.offlineNotice.classList.remove("hidden");
        this.practiceUI.renderAll();
      }
      this.songbookUI.ensureInitialSelection();
      requestAnimationFrame(() => this.tickLoop());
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
