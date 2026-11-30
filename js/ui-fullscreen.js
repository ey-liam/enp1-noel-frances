import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js";
import { escapeHtml } from "./ui-practice.js";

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
    this.trackId = null;
    this.customSong = null;
    this.lyrics = [];
    this.activeIdx = -1;
    this.manualScrollUntil = 0;
    this.idleTimer = null;
    this.wakeLock = null;

    this.el = {
      modal: document.getElementById("fullscreen-modal"),
      bgCover: document.getElementById("fs-bg-cover"),
      cover: document.getElementById("fs-cover"),
      title: document.getElementById("fs-title"),
      sub: document.getElementById("fs-sub"),
      btnPhonetics: document.getElementById("fs-btn-phonetics"),
      btnClose: document.getElementById("fs-close"),
      lyricsScroll: document.getElementById("fs-lyrics-scroll"),
      controls: document.getElementById("fs-controls"),
      btnPrev: document.getElementById("fs-prev"),
      btnPlay: document.getElementById("fs-play"),
      iconPlay: document.getElementById("fs-icon-play"),
      iconPause: document.getElementById("fs-icon-pause"),
      btnMixNow: document.getElementById("fs-mix-now"),
      btnNext: document.getElementById("fs-next"),
      sliders: document.getElementById("fs-sliders"),
    };

    this.wire();
  }

  wire() {
    this.el.btnClose.addEventListener("click", () => this.close());
    this.el.btnPhonetics.addEventListener("click", () => {
      this.app.togglePhonetics();
      this.renderLyrics(true);
    });
    this.el.btnPlay.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.btnPrev.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.skipToPrev();
    });
    this.el.btnNext.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.skipToNext();
    });
    this.el.btnMixNow.addEventListener("click", () => {
      this.bumpIdle();
      this.app.engine.ensureContext(true);
      this.app.dj.mixNow();
    });

    const markTouch = () => this.bumpIdle();
    this.el.modal.addEventListener("pointerdown", markTouch, { passive: true });
    this.el.modal.addEventListener("pointermove", markTouch, { passive: true });
    this.el.lyricsScroll.addEventListener(
      "wheel",
      () => {
        this.manualScrollUntil = Date.now() + 4000;
        this.bumpIdle();
      },
      { passive: true }
    );
    this.el.lyricsScroll.addEventListener(
      "touchmove",
      () => {
        this.manualScrollUntil = Date.now() + 4000;
        this.bumpIdle();
      },
      { passive: true }
    );
  }

  bumpIdle() {
    this.el.modal.classList.remove("is-idle");
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.app.engine.activeDeck?.isPlaying && this.isOpen) {
      this.idleTimer = setTimeout(() => {
        if (this.isOpen && this.app.engine.activeDeck?.isPlaying) {
          this.el.modal.classList.add("is-idle");
        }
      }, 3000);
    }
  }

  async open(optionalSong = null, preloadedLyrics = null) {
    this.isOpen = true;
    this.customSong = optionalSong;
    this.trackId = null;
    this.el.modal.classList.remove("hidden", "is-idle");
    document.body.classList.add("has-fullscreen");

    await this.syncWithTrack(preloadedLyrics);
    this.bumpIdle();

    if (typeof this.el.modal.requestFullscreen === "function") {
      this.el.modal.requestFullscreen().catch(() => {});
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
  }

  displayedSong() {
    return this.customSong || this.app.dj.currentTrack;
  }

  async syncWithTrack(preloadedLyrics = null) {
    if (!this.isOpen) return;
    const song = this.displayedSong();
    if (!song) return;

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
    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);
    this.el.btnMixNow.classList.toggle("hidden", !this.app.dj.getUpNextTrack());

    this.renderSliders(song);

    if (this.trackId !== song.id) {
      this.trackId = song.id;
      this.activeIdx = -1;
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
          const resp = await fetch(`./${song.lrc}`);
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
      range.addEventListener("input", () => {
        this.bumpIdle();
        const val = parseInt(range.value, 10);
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
  }

  tick(posSec, forceScroll = false) {
    if (!this.isOpen || !this.lyrics.length) return;
    const song = this.displayedSong();
    const sameTrack = song && this.app.dj.currentTrack?.id === song.id;
    const isPlaying = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);
    const adj = sameTrack ? posSec + (this.app.offsetBySong[song.id] || 0) : 0;

    this.activeIdx = updateLyricsView(this.el.lyricsScroll, this.lyrics, isPlaying || posSec > 0 ? adj : -1, {
      isPlaying,
      forceScroll,
      manualScrollUntil: this.manualScrollUntil,
      prevActiveIdx: this.activeIdx,
      centerRatio: 0.42,
      lineClass: "fs-line",
    });
  }
}
