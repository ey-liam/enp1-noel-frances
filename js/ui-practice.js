import { SPEED_STEPS } from "./engine.js?v=13";
import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js?v=13";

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

    this.el = {
      studioLayout: document.getElementById("studio-layout"),
      tabBtns: Array.from(document.querySelectorAll(".mobile-tabs .tab-btn")),
      panelPlayer: document.getElementById("panel-player"),
      panelLyrics: document.getElementById("panel-lyrics"),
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
      btnLoopA: document.getElementById("btn-loop-a"),
      btnLoopB: document.getElementById("btn-loop-b"),
      btnLoopClear: document.getElementById("btn-loop-clear"),
      btnQualityMp3: document.getElementById("btn-q-mp3"),
      btnQualityHifi: document.getElementById("btn-q-hifi"),
      btnResetMix: document.getElementById("btn-reset-mix"),
      btnPracCont: document.getElementById("btn-prac-cont"),
      btnPracMix: document.getElementById("btn-prac-mix"),
      presetChips: document.getElementById("preset-chips"),
      stemChannels: document.getElementById("stem-channels"),
      lyricsSub: document.getElementById("lyrics-sub"),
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
      miniPlayer: document.getElementById("mini-player"),
      miniOpenPlayer: document.getElementById("mini-open-player"),
      miniCover: document.getElementById("mini-cover"),
      miniTitle: document.getElementById("mini-title"),
      miniArtist: document.getElementById("mini-artist"),
      miniPlay: document.getElementById("mini-play"),
      miniIconPlay: document.getElementById("mini-icon-play"),
      miniIconPause: document.getElementById("mini-icon-pause"),
      miniNext: document.getElementById("mini-next"),
    };

    this.wire();
  }

  wire() {
    this.el.tabBtns.forEach((b) =>
      b.addEventListener("click", () => this.switchMobileTab(b.dataset.tab))
    );
    this.el.miniOpenPlayer.addEventListener("click", () => this.switchMobileTab("player"));
    this.el.miniPlay.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.miniNext.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.loopA = null;
      this.loopB = null;
      this.app.dj.skipToNext();
    });

    this.el.btnPlay.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.btnPrev.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.loopA = null;
      this.loopB = null;
      this.app.dj.skipToPrev();
    });
    this.el.btnNext.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.loopA = null;
      this.loopB = null;
      this.app.dj.skipToNext();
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
      const song = this.app.dj.currentTrack;
      if (!song) return;
      delete this.app.engine.mixBySong[song.id];
      this.app.engine.saveSongMix(song, this.app.engine.getSongMix(song));
      this.app.engine.activeDeck?.applyStemGains();
      this.app.engine.setBackNormalize(false);
      this.renderMixer(song);
      this.app.showToast("Volumen al 100%");
    });

    this.el.blockFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      this.filteredBlock = chip.dataset.block;
      this.el.blockFilters
        .querySelectorAll(".filter-chip")
        .forEach((c) => c.classList.toggle("active", c === chip));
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
    if (deck?.isPlaying && this.app.dj.mode === "practice") {
      deck.setImmediateRate(clamped);
    }
    this.renderTransport();
    this.app.showToast(clamped === 1.0 ? "Velocidad 1.0x" : `Velocidad ${formatSpeed(clamped)}`);
  }

  switchMobileTab(tabName) {
    this.mobileView = tabName;
    this.el.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    this.el.studioLayout.dataset.mobileView = tabName;
    const showMini = tabName === "playlist" && this.app.dj.mode === "practice";
    this.el.miniPlayer.classList.toggle("visible-on-mobile", showMini);
    this.el.miniPlayer.classList.toggle("hidden", !showMini);
    if (tabName === "playlist" && this.lyricsExpanded) {
      this.lyricsExpanded = false;
      this.el.panelLyrics.classList.remove("expanded");
    } else if (tabName === "player") {
      requestAnimationFrame(() => this.updateLyricHighlight(this.app.currentPosition(), true));
    }
  }

  renderAll() {
    const song = this.app.dj.currentTrack;
    if (!song) return;
    this.renderNowPlaying(song);
    this.renderPlaylist();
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

    this.el.miniCover.src = `./${song.cover}`;
    this.el.miniTitle.textContent = song.title;
    this.el.miniArtist.textContent = song.artist || song.role;

    const wantQ = song.hasHifi ? this.app.engine.audioQuality : "mp3";
    const deck = this.app.engine.activeDeck;
    const ready = Boolean(
      deck && !deck.disposed && deck.track.id === song.id && deck.quality === wantQ && deck.isLoaded()
    );
    this.el.panelPlayer.dataset.audioReady = ready ? "1" : "0";
    this.el.panelPlayer.dataset.audioQuality = ready ? deck.quality : wantQ;
    this.el.panelPlayer.dataset.backNorm = this.app.engine.backNormalize ? "1" : "0";
  }

  renderTransport() {
    const song = this.app.dj.currentTrack;
    const playing = Boolean(this.app.engine.activeDeck?.isPlaying);
    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);
    this.el.miniIconPlay.classList.toggle("hidden", playing);
    this.el.miniIconPause.classList.toggle("hidden", !playing);
    this.el.btnPlay.classList.toggle("is-playing", playing);
    this.el.btnPlay.classList.toggle("is-loading", Boolean(this.app.dj.isLoadingTrack && !playing));
    this.el.btnCoverInfo.classList.toggle("is-playing", playing);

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
    const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
    this.el.timeCurrent.textContent = fmtTime(pos);
    this.el.timeTotal.textContent = fmtTime(dur);
    this.el.seekFill.style.width = `${pct}%`;
    this.el.seekThumb.style.left = `${pct}%`;
    this.el.seekTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
  }

  renderPlaylist() {
    const cat = this.app.catalog;
    if (!cat) return;
    const allItems = [...cat.tracks, ...(cat.interludes || [])];
    const q = this.searchQuery;
    const items = allItems.filter((t) => {
      if (this.filteredBlock === "all" && t.kind === "interlude" && !q) return false;
      if (this.filteredBlock === "int" && t.kind !== "interlude") return false;
      if (this.filteredBlock !== "all" && this.filteredBlock !== "int" && String(t.block) !== this.filteredBlock) return false;
      if (q) {
        const hay = `${t.title} ${t.artist} ${t.role} ${t.blockTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    this.el.trackCountBadge.textContent = `${items.length} ${items.length === 1 ? "tema" : "temas"}`;
    if (!items.length) {
      this.el.playlistContainer.innerHTML = `<div class="queue-empty">Sin coincidencias</div>`;
      return;
    }

    const grouped = new Map();
    for (const t of items) {
      if (!grouped.has(t.blockTitle)) grouped.set(t.blockTitle, []);
      grouped.get(t.blockTitle).push(t);
    }

    const curId = this.app.dj.currentTrack?.id;
    const isPlaying = Boolean(this.app.engine.activeDeck?.isPlaying);
    const frag = document.createDocumentFragment();

    for (const [bTitle, list] of grouped.entries()) {
      const group = document.createElement("div");
      const hdr = document.createElement("div");
      hdr.className = "block-group-title";
      hdr.innerHTML = `<svg class="block-star" viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg><span>${escapeHtml(bTitle)}</span>`;
      group.appendChild(hdr);

      for (const t of list) {
        const isCurrent = t.id === curId;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.tid = t.id;
        btn.className = `track-row${isCurrent ? " active" : ""}`;
        const badgeTxt = t.kind === "interlude" ? "INT" : `#${t.order}`;
        btn.innerHTML = `
          <img class="track-thumb" src="./${escapeHtml(t.cover)}" alt="" loading="lazy" />
          <div class="track-info">
            <div class="track-title-line">
              <span class="track-num">${badgeTxt}</span>
              <span class="track-name">${escapeHtml(t.title)}</span>
              ${
                isCurrent && isPlaying
                  ? '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>'
                  : ""
              }
            </div>
            <div class="track-sub">${escapeHtml(t.artist)} · ${escapeHtml(t.role)}</div>
          </div>
          <span class="track-dur">${fmtTime(t.duration)}</span>
        `;
        btn.addEventListener("click", () => {
          this.app.engine.ensureContext(true);
          this.loopA = null;
          this.loopB = null;
          this.app.dj.selectTrack(t, { autoPlay: navigator.onLine, fromGesture: true, resetQueue: true });
          if (window.innerWidth <= 880) this.switchMobileTab("player");
        });
        group.appendChild(btn);
      }
      frag.appendChild(group);
    }

    this.el.playlistContainer.innerHTML = "";
    this.el.playlistContainer.appendChild(frag);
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

  renderMixer(song) {
    if (!song) return;
    const mix = this.app.engine.getSongMix(song);
    const singleMixOnly = song.stems.length === 1 && song.stems[0].key === "mix";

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
      row.innerHTML = `
        <div class="stem-label-wrap">
          <span class="stem-dot ${escapeHtml(st.key)}"></span>
          <span class="stem-name">${escapeHtml(shortName)}</span>
        </div>
        <input class="stem-slider" type="range" min="0" max="100" step="1" value="${m.gainPct}" aria-label="${escapeHtml(shortName)}" />
        <span class="stem-pct">${m.gainPct}%</span>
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
        if (toggleBtn) {
          toggleBtn.classList.toggle("is-on", activeNow);
          toggleBtn.classList.toggle("is-off", !activeNow);
          toggleBtn.setAttribute("aria-pressed", activeNow ? "true" : "false");
        }
        this.app.engine.activeDeck?.applyStemGains();
        this.syncBackNormUI(song);
      });

      this.el.stemChannels.appendChild(row);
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
      const resp = await fetch(`./${song.lrc}?v=13`);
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
    this.activeLyricIdx = -1;
    this.updateLyricHighlight(this.app.currentPosition(), forceScroll);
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

  tick(posSec) {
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
  }
}
