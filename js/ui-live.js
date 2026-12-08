import { compatLabel, compatibilityScore } from "./dj.js?v=44";
import { parseLrc } from "./lyrics.js?v=44";
import { applyCoverAura, escapeHtml, fmtTime } from "./ui-practice.js?v=44";

export const FX_MODE_ORDER = ["auto", "club", "echo", "smooth"];
export const FX_SHORT_LABELS = {
  auto: "FX: Auto",
  club: "FX: Club",
  echo: "FX: Eco",
  smooth: "FX: Suave",
};
export const FX_LONG_LABELS = {
  auto: "FX: Automático por bloque",
  club: "FX: Club al ritmo",
  echo: "FX: Eco al ritmo y filtro",
  smooth: "FX: Sala de concierto",
};

export class LiveUI {
  constructor(app) {
    this.app = app;
    this.lastQueueSignature = "";
    this.isScrubbing = false;
    this.scrubOffset = 0;
    this.mobileTab = "deck";
    this.queueSearch = "";
    this.queueExpanded = false;
    this.liveLyricsTrackId = null;
    this.liveLyrics = [];
    this.liveLyricIdx = -2;
    this._tlCache = {};
    this._zoneCache = {};
    this._lastCoverSrc = "";
    this._coverSwapTimer = null;

    this.el = {
      root: document.getElementById("view-live"),
      blockStrip: document.getElementById("live-block-strip"),
      liveTabBtns: Array.from(document.querySelectorAll(".live-tab-btn")),
      tabQueueCount: document.getElementById("live-tab-queue-count"),
      interludeCard: document.getElementById("live-interlude-card"),
      interludeSubtitle: document.getElementById("live-interlude-subtitle"),
      interludeSelect: document.getElementById("live-interlude-select"),
      interludeFileInput: document.getElementById("live-interlude-file"),
      btnUploadInterlude: document.getElementById("btn-live-upload-interlude"),
      btnSkipInterlude: document.getElementById("btn-live-skip-interlude"),
      btnPlayInterlude: document.getElementById("btn-live-play-interlude"),
      finishedCard: document.getElementById("live-finished-card"),
      btnRestartB1: document.getElementById("btn-live-restart-b1"),
      btnRestartB6: document.getElementById("btn-live-restart-b6"),
      hero: document.querySelector("#view-live .live-hero"),
      vinylStage: document.getElementById("live-vinyl-stage"),
      coverWrap: document.getElementById("live-cover-wrap"),
      cover: document.getElementById("live-cover"),
      blockPill: document.getElementById("live-block-pill"),
      feelBadge: document.getElementById("live-feel-badge"),
      title: document.getElementById("live-title"),
      artist: document.getElementById("live-artist"),
      role: document.getElementById("live-role"),
      mixBanner: document.getElementById("live-mix-banner"),
      mixOutCover: document.getElementById("live-mix-out-cover"),
      mixInCover: document.getElementById("live-mix-in-cover"),
      mixPair: document.getElementById("live-mix-pair"),
      mixFx: document.getElementById("live-mix-fx"),
      mixBeatLed: document.getElementById("live-mix-beat-led"),
      mixPct: document.getElementById("live-mix-pct"),
      mixFill: document.getElementById("live-mix-fill"),
      seekTrack: document.getElementById("live-seek-track"),
      seekMixZone: document.getElementById("live-mix-zone"),
      seekFill: document.getElementById("live-seek-fill"),
      seekThumb: document.getElementById("live-seek-thumb"),
      timeCur: document.getElementById("live-time-cur"),
      countdownMix: document.getElementById("live-mix-countdown"),
      timeEnd: document.getElementById("live-time-end"),
      btnPrev: document.getElementById("btn-live-prev"),
      btnPlay: document.getElementById("btn-live-play"),
      iconPlay: document.getElementById("live-icon-play"),
      iconPause: document.getElementById("live-icon-pause"),
      btnMixNow: document.getElementById("btn-live-mix-now"),
      btnNext: document.getElementById("btn-live-next"),
      mobileNextStrip: document.getElementById("live-mobile-next-strip"),
      mobileNextName: document.getElementById("live-mobile-next-name"),
      lyricsPreview: document.getElementById("live-lyrics-preview"),
      lyricPrev: document.getElementById("live-lyric-prev"),
      lyricCur: document.getElementById("live-lyric-cur"),
      lyricNext: document.getElementById("live-lyric-next"),
      btnFsInline: document.getElementById("btn-live-fs-inline"),
      btnCont: document.getElementById("btn-live-cont"),
      btnMixes: document.getElementById("btn-live-mixes"),
      btnInterludes: document.getElementById("btn-live-interludes"),
      btnFx: document.getElementById("btn-live-fx"),
      btnLevel: document.getElementById("btn-live-level"),
      btnQMp3: document.getElementById("btn-live-q-mp3"),
      btnQHifi: document.getElementById("btn-live-q-hifi"),
      btnFullscreen: document.getElementById("btn-live-fullscreen"),
      b4Bar: document.getElementById("live-b4-bar"),
      b4ModeBtns: Array.from(document.querySelectorAll(".b4-mode-btn")),
      b4LenBtns: Array.from(document.querySelectorAll(".b4-len-btn")),
      btnOpenVote: document.getElementById("btn-live-open-vote"),
      nextCard: document.getElementById("live-next-card"),
      nextCoverWrap: document.getElementById("live-next-cover-wrap"),
      nextCover: document.getElementById("live-next-cover"),
      nextTitle: document.getElementById("live-next-title"),
      nextArtist: document.getElementById("live-next-artist"),
      nextCompat: document.getElementById("live-next-compat"),
      nextCountdown: document.getElementById("live-next-countdown"),
      queueTitle: document.getElementById("live-queue-title"),
      queueSearch: document.getElementById("live-queue-search"),
      queueList: document.getElementById("live-queue-list"),
      btnQueueMore: document.getElementById("btn-live-queue-more"),
    };

    this.wire();
  }

  setMobileTab(tabName) {
    this.mobileTab = tabName === "queue" ? "queue" : "deck";
    if (this.el.root) this.el.root.dataset.liveMobile = this.mobileTab;
    this.el.liveTabBtns.forEach((b) => {
      const act = b.dataset.livetab === this.mobileTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    this.app.updateGlobalMiniPlayer?.(this.app.currentPosition());
  }

  wire() {
    this.el.liveTabBtns.forEach((b) =>
      b.addEventListener("click", () => this.setMobileTab(b.dataset.livetab))
    );
    this.el.mobileNextStrip?.addEventListener("click", () => this.setMobileTab("queue"));
    this.el.btnFsInline?.addEventListener("click", () => this.app.fullscreenUI.open());
    this.el.queueSearch?.addEventListener("input", (e) => {
      this.queueSearch = e.target.value.trim().toLowerCase();
      this.lastQueueSignature = "";
      if (this.app.dj?.currentTrack) this.renderQueue(this.app.dj.currentTrack);
    });
    this.el.btnQueueMore?.addEventListener("click", () => {
      this.queueExpanded = !this.queueExpanded;
      this.lastQueueSignature = "";
      if (this.app.dj?.currentTrack) this.renderQueue(this.app.dj.currentTrack);
    });
    this.el.btnPlay.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.playOrResume();
    });
    this.el.btnMixNow.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.mixNow({ phraseAligned: true });
    });
    this.el.btnNext.addEventListener("click", () => {
      this.app.skipNext();
    });
    this.el.btnPrev.addEventListener("click", () => {
      this.app.skipPrev();
    });

    this.el.btnPlayInterlude.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.playInterludeNow();
    });
    this.el.btnSkipInterlude?.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.skipReadyInterlude();
    });
    this.el.btnUploadInterlude?.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.el.interludeFileInput?.click();
    });
    this.el.interludeFileInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const added = await this.app.dj.loadLocalInterludeFile(file);
        if (added) this.app.showToast(`MP3 cargado: ${added.title}`);
      } catch (err) {
        this.app.showToast(err?.message || "No se pudo abrir el MP3");
      }
    });
    this.el.interludeSelect?.addEventListener("change", (e) => {
      this.app.engine.ensureContext(true);
      this.app.dj.setReadyInterlude(e.target.value);
    });
    this.el.btnRestartB1.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.selectBlockStart(1, true);
    });
    this.el.btnRestartB6.addEventListener("click", () => {
      this.app.engine.ensureContext(true);
      this.app.dj.selectBlockStart(this.app.dj.getLastBlockId(), true);
    });

    this.el.btnCont.addEventListener("click", () => {
      this.app.dj.setContinuous(!this.app.dj.continuous);
      this.render();
    });
    this.el.btnMixes.addEventListener("click", () => {
      this.app.dj.setMixes(!this.app.dj.mixes);
      this.render();
    });
    this.el.btnInterludes?.addEventListener("click", async () => {
      await this.app.dj.setInterludesEnabled(!this.app.dj.interludesEnabled);
      this.render();
      this.app.showToast(
        this.app.dj.interludesEnabled
          ? "Intermedios opcionales activados"
          : "Sin intermedios entre bloques"
      );
    });
    this.el.btnFx.addEventListener("click", () => {
      const idx = FX_MODE_ORDER.indexOf(this.app.dj.fxMode);
      const next = FX_MODE_ORDER[(idx + 1) % FX_MODE_ORDER.length];
      this.app.dj.setFxMode(next);
      this.render();
      this.app.showToast(FX_LONG_LABELS[next]);
    });
    this.el.btnLevel.addEventListener("click", () => {
      this.app.engine.setLevelVolume(!this.app.engine.levelVolume);
      this.render();
    });
    this.el.btnQMp3.addEventListener("click", () => this.app.setAudioQuality("mp3"));
    this.el.btnQHifi.addEventListener("click", () => {
      const track = this.app.dj.currentTrack;
      if (!track?.hasHifi) {
        this.app.showToast("Este tema solo está disponible en 320k");
        return;
      }
      this.app.setAudioQuality("hifi");
    });
    this.el.btnFullscreen.addEventListener("click", () => {
      this.app.fullscreenUI.open();
    });

    this.el.b4ModeBtns.forEach((b) =>
      b.addEventListener("click", () => {
        this.app.dj.setB4Mode(b.dataset.b4mode);
        this.render();
      })
    );
    this.el.b4LenBtns.forEach((b) =>
      b.addEventListener("click", () => {
        this.app.dj.setB4Length(b.dataset.b4len);
        this.render();
      })
    );
    this.el.btnOpenVote.addEventListener("click", () => {
      this.app.dj.openVote();
    });

    this.setupScrubber();
  }

  setupScrubber() {
    const calcFromEvent = (e) => {
      const rect = this.el.seekTrack.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const ratio = rect.width > 0 ? x / rect.width : 0;
      const track = this.app.dj.currentTrack;
      const start = this.segmentStart(track);
      const end = this.segmentEnd(track);
      return start + ratio * Math.max(1, end - start);
    };

    this.el.seekTrack.addEventListener("pointerdown", (e) => {
      if (!this.app.dj.currentTrack) return;
      this.app.engine.ensureContext(true);
      this.el.seekTrack.setPointerCapture(e.pointerId);
      this.isScrubbing = true;
      this.scrubOffset = calcFromEvent(e);
      this.renderTimeline(this.scrubOffset);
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
      this.app.dj.seekActive(this.scrubOffset);
    };
    this.el.seekTrack.addEventListener("pointerup", finish);
    this.el.seekTrack.addEventListener("pointercancel", finish);
  }

  segmentStart(track) {
    const dj = this.app.dj;
    const cfg = dj.getActiveTransitionConfig();
    if (track?.kind === "interlude" || dj.activeInterludeTargetBlockId != null) {
      return track?.analysis?.cueIn || 0;
    }
    if (dj.isMixAllowedForTrack(track) && dj.getEffectiveSegment(track, cfg) === "quick") {
      return track?.analysis?.cueIn || 0;
    }
    return 0;
  }

  segmentEnd(track) {
    const dj = this.app.dj;
    const cfg = dj.getActiveTransitionConfig();
    return dj.getSegmentEnd(track, cfg);
  }

  renderBlockStrip() {
    const dj = this.app.dj;
    const cat = this.app.catalog;
    if (!cat) return;

    const parts = [];
    cat.blocks.forEach((blk, idx) => {
      const isCur = dj.currentBlockId === blk.id && dj.currentTrack?.kind !== "interlude";
      parts.push(`
        <button class="live-blk-btn${isCur ? " active" : ""}" data-blkid="${blk.id}" type="button">
          <span class="blk-num">B${blk.id}</span>
          <span class="blk-lbl">${escapeHtml(blk.title.split(",")[0])}</span>
        </button>
      `);
      if (idx < cat.blocks.length - 1) {
        const plan = (cat.interludePlan || []).find((p) => p.afterBlock === blk.id);
        const customId = dj.customInterludeByAfterBlock?.get(blk.id);
        const intActive =
          (dj.interludeReady && dj.interludeReady.nextBlockId === blk.id + 1) ||
          dj.activeInterludeTargetBlockId === blk.id + 1;
        if (plan || customId || intActive) {
          const intTrack = dj.trackById.get(customId || plan?.interludeId || "");
          const titleTip = intTrack
            ? `Intermedio ${blk.id} (entre Bloque ${blk.id} y ${blk.id === 5 ? "Bloque 6" : blk.id === 6 ? "Cierre Final" : `Bloque ${blk.id + 1}`}): ${intTrack.title}`
            : `Intermedio antes del Bloque ${blk.id + 1}`;
          parts.push(`
            <button class="live-int-chip${intActive ? " active" : ""}" data-intafter="${blk.id}" type="button" title="${escapeHtml(titleTip)}">
              <span>Int. ${blk.id}</span>
            </button>
          `);
        }
      }
    });

    this.el.blockStrip.innerHTML = parts.join("");
    this.el.blockStrip.querySelectorAll(".live-blk-btn").forEach((b) =>
      b.addEventListener("click", () => {
        const id = parseInt(b.dataset.blkid, 10);
        this.app.engine.ensureContext(true);
        this.app.dj.selectBlockStart(id, false);
      })
    );
    this.el.blockStrip.querySelectorAll(".live-int-chip").forEach((b) =>
      b.addEventListener("click", () => {
        const afterBlk = parseInt(b.dataset.intafter, 10);
        this.app.engine.ensureContext(true);
        this.app.dj.prepareInterludeOrNextBlock(afterBlk, { forcePrompt: true });
      })
    );

    const activeChip = this.el.blockStrip.querySelector(".live-int-chip.active, .live-blk-btn.active");
    if (activeChip && this.el.blockStrip.scrollWidth > this.el.blockStrip.clientWidth) {
      const targetLeft =
        activeChip.offsetLeft -
        this.el.blockStrip.clientWidth * 0.5 +
        activeChip.offsetWidth * 0.5;
      this.el.blockStrip.scrollLeft = Math.max(0, targetLeft);
    }
  }

  render() {
    const dj = this.app.dj;
    const track = dj.currentTrack;
    if (!track) return;

    this.renderBlockStrip();

    // Interlude ready / Finished cards
    this.el.interludeCard.classList.toggle("hidden", !dj.interludeReady);
    if (dj.interludeReady) {
      const targetBlk = dj.getBlock(dj.interludeReady.nextBlockId);
      const nextLabel = targetBlk ? `Bloque ${targetBlk.id} · ${targetBlk.title}` : `Bloque ${dj.interludeReady.nextBlockId}`;
      this.el.interludeSubtitle.textContent = `Opcional antes de ${nextLabel} · ${dj.interludeReady.interlude.title} (${dj.interludeReady.interlude.artist})`;
      if (this.el.btnSkipInterlude) {
        this.el.btnSkipInterlude.textContent = `Sin intermedio → B${dj.interludeReady.nextBlockId}`;
      }
      const allInt = this.app.catalog?.interludes || [];
      const allTracks = this.app.catalog?.tracks || [];
      if (this.el.interludeSelect) {
        if (allInt.length + allTracks.length > 0) {
          const sig = `${allInt.map((it) => it.id).join(",")}|${allTracks.length}`;
          if (this.el.interludeSelect.dataset.sig !== sig) {
            this.el.interludeSelect.dataset.sig = sig;
            const orderedInts = [
              ...allInt.filter((it) => it.isLocalCustom).reverse(),
              ...allInt.filter((it) => !it.isLocalCustom),
            ];
            const intOpts = orderedInts
              .map((it) => `<option value="${escapeHtml(it.id)}">${escapeHtml(it.title)}${it.isLocalCustom ? " (MP3)" : ""}</option>`)
              .join("");
            const songOpts = allTracks
              .map((t) => `<option value="${escapeHtml(t.id)}">[B${t.block}] ${escapeHtml(t.title)} — ${escapeHtml(t.artist)}</option>`)
              .join("");
            this.el.interludeSelect.innerHTML =
              `<optgroup label="Intermedios (MP3 / Hi-Fi)">${intOpts}</optgroup>` +
              `<optgroup label="Canciones del programa">${songOpts}</optgroup>`;
          }
          this.el.interludeSelect.value = dj.interludeReady.interlude.id;
          this.el.interludeSelect.classList.remove("hidden");
        } else {
          this.el.interludeSelect.classList.add("hidden");
        }
      }
    }
    this.el.finishedCard.classList.toggle("hidden", !dj.eventFinished);

    // Current track card + Spinning Vinyl showcase
    const playing = Boolean(this.app.engine.activeDeck?.isPlaying);
    const canMix = dj.isMixAllowedForTrack(track);
    const nextCover = `./${track.cover}`;
    if (this._lastCoverSrc !== nextCover) {
      if (this._lastCoverSrc && this.el.cover) {
        this.el.cover.classList.add("is-swapping");
        clearTimeout(this._coverSwapTimer);
        this._coverSwapTimer = setTimeout(() => {
          this.el.cover?.classList.remove("is-swapping");
        }, 320);
      }
      this._lastCoverSrc = nextCover;
      this.el.cover.src = nextCover;
    }
    const isDanceShowcase = (track.block === 4 || track.block === 6) && track.kind !== "interlude";
    this.el.hero?.classList.toggle("is-dance-showcase", isDanceShowcase);
    this.el.hero?.classList.toggle("is-spinning", playing);
    this.el.vinylStage?.classList.toggle("is-spinning", playing);
    this.el.coverWrap?.classList.toggle("is-spinning", playing);
    if (track.kind === "interlude" || dj.activeInterludeTargetBlockId != null) {
      this.el.blockPill.textContent = `Intermedio · Sigue Bloque ${dj.activeInterludeTargetBlockId || ""}`;
    } else if (track.playToEnd) {
      this.el.blockPill.textContent = `Bloque ${track.block} · Cierre completo`;
    } else {
      const blkObj = dj.getBlock(track.block);
      const posIdx = blkObj.trackIds.indexOf(track.id);
      const posTxt = posIdx >= 0 ? ` · Tema ${posIdx + 1} de ${blkObj.trackIds.length}` : "";
      this.el.blockPill.textContent = `Bloque ${track.block}${posTxt}`;
    }
    const styleMap = { none: "Sin mezcla", smooth: "Transición suave", dj: "Mezcla DJ", megamix: "Cierre continuo" };
    const cfg = dj.getActiveTransitionConfig();
    this.el.feelBadge.textContent = dj.isLoadingTrack
      ? "Cargando audio..."
      : track.kind === "interlude" || dj.activeInterludeTargetBlockId != null
      ? canMix
        ? "Intermedio · Entra con mezcla"
        : "Intermedio · Sin mezcla"
      : !dj.isBlockMixAllowed(track.block)
      ? "Bloque vocal · Sin mezcla"
      : canMix
      ? track.analysis?.beatSync
        ? `${styleMap[cfg.style] || "En vivo"} · Ritmo sincronizado`
        : styleMap[cfg.style] || "En vivo"
      : "Reproducción directa";

    this.el.title.textContent = track.title;
    this.el.artist.textContent = track.artist || "—";
    this.el.role.textContent = track.role || "";

    this.el.iconPlay.classList.toggle("hidden", playing);
    this.el.iconPause.classList.toggle("hidden", !playing);
    this.el.btnPlay.classList.toggle("is-playing", playing);
    this.el.btnPlay.classList.toggle("is-loading", Boolean(dj.isLoadingTrack && !playing));

    this.el.btnCont.setAttribute("aria-pressed", dj.continuous ? "true" : "false");
    this.el.btnCont.classList.toggle("active", dj.continuous);
    this.el.btnMixes.setAttribute("aria-pressed", dj.mixes ? "true" : "false");
    this.el.btnMixes.classList.toggle("active", dj.mixes);
    if (this.el.btnInterludes) {
      this.el.btnInterludes.setAttribute("aria-pressed", dj.interludesEnabled ? "true" : "false");
      this.el.btnInterludes.classList.toggle("active", dj.interludesEnabled);
    }
    this.el.btnFx.textContent = FX_SHORT_LABELS[dj.fxMode] || "FX: Auto";
    this.el.btnFx.setAttribute("aria-pressed", dj.fxMode !== "auto" ? "true" : "false");
    this.el.btnFx.classList.toggle("active", dj.fxMode !== "auto");
    this.el.btnLevel.setAttribute("aria-pressed", this.app.engine.levelVolume ? "true" : "false");
    this.el.btnLevel.classList.toggle("active", this.app.engine.levelVolume);

    const canHifi = Boolean(track?.hasHifi);
    const isHifi = canHifi && this.app.engine.audioQuality === "hifi";
    this.el.btnQMp3.classList.toggle("active", !isHifi);
    this.el.btnQMp3.setAttribute("aria-pressed", !isHifi ? "true" : "false");
    this.el.btnQHifi.classList.toggle("active", isHifi);
    this.el.btnQHifi.classList.toggle("is-unavailable", !canHifi);
    this.el.btnQHifi.disabled = !canHifi;
    this.el.btnQHifi.setAttribute("aria-pressed", isHifi ? "true" : "false");

    // B4 Smart bar
    const inB4 = dj.currentBlockId === 4 && track.kind !== "interlude";
    this.el.b4Bar.classList.toggle("hidden", !inB4);
    if (inB4) {
      this.el.b4ModeBtns.forEach((b) => {
        const act = b.dataset.b4mode === dj.b4Mode;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      this.el.b4LenBtns.forEach((b) => {
        const act = b.dataset.b4len === dj.b4Length;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", act ? "true" : "false");
      });
      this.el.btnOpenVote.classList.toggle("hidden", dj.b4Mode !== "vote" || dj.voteOpen);
    }

    // Next up card & mobile strip
    const nextTrack = dj.getUpNextTrack();
    this.el.nextCard.classList.toggle("hidden", !nextTrack);
    if (this.el.tabQueueCount) {
      this.el.tabQueueCount.textContent = dj.queue.length ? `(${dj.queue.length})` : "";
    }
    if (this.el.mobileNextStrip) {
      this.el.mobileNextStrip.classList.toggle("hidden", !nextTrack);
      if (this.el.mobileNextName && nextTrack) {
        this.el.mobileNextName.textContent = nextTrack.title;
      }
    }
    if (nextTrack) {
      this.el.nextCover.src = `./${nextTrack.cover}`;
      applyCoverAura(this.el.nextCoverWrap, nextTrack, false);
      this.el.nextTitle.textContent = nextTrack.title;
      this.el.nextArtist.textContent = nextTrack.artist || "—";
      const score = compatibilityScore(track, nextTrack);
      this.el.nextCompat.textContent =
        track.kind === "interlude" || nextTrack.kind === "interlude"
          ? "Entrada suave"
          : compatLabel(score);
    }

    const deck = this.app.engine.activeDeck;
    const isTrackReady = !dj.isLoadingTrack && Boolean(deck && !deck.disposed && deck.track?.id === track.id && deck.isLoaded());
    const trProg = this.app.engine.getTransitionProgress();
    const activeMix = Boolean(trProg && trProg.phase === "mixing");
    if (dj.interludeReady) {
      this.el.btnMixNow.textContent = "Iniciar intermedio";
      this.el.btnMixNow.disabled = false;
      this.el.btnMixNow.classList.remove("is-mixing");
    } else if (dj.isMixingNow) {
      this.el.btnMixNow.textContent = "Preparando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.add("is-mixing");
    } else if (activeMix) {
      this.el.btnMixNow.textContent = "Mezclando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.add("is-mixing");
    } else if (!isTrackReady) {
      this.el.btnMixNow.textContent = "Cargando...";
      this.el.btnMixNow.disabled = true;
      this.el.btnMixNow.classList.remove("is-mixing");
    } else {
      this.el.btnMixNow.textContent = canMix ? "Mezclar ahora" : "Siguiente tema";
      this.el.btnMixNow.disabled = !nextTrack;
      this.el.btnMixNow.classList.remove("is-mixing");
    }

    this.ensureLiveLyrics(track);
    this.renderQueue(track);
    this.renderTimeline(this.app.currentPosition());
    this.renderMixBanner();
  }

  async ensureLiveLyrics(track) {
    if (!this.el.lyricsPreview) return;
    if (!track || !track.lrc) {
      this.liveLyricsTrackId = track?.id || null;
      this.liveLyrics = [];
      this.liveLyricIdx = -2;
      this.el.lyricsPreview.classList.add("hidden");
      return;
    }
    if (this.liveLyricsTrackId === track.id) {
      this.el.lyricsPreview.classList.toggle("hidden", !this.liveLyrics.length);
      this.updateLiveLyricsPreview(this.app.currentPosition(), true);
      return;
    }
    this.liveLyricsTrackId = track.id;
    this.liveLyrics = [];
    this.liveLyricIdx = -2;
    if (this.el.lyricPrev) this.el.lyricPrev.textContent = "";
    if (this.el.lyricCur) this.el.lyricCur.textContent = "...";
    if (this.el.lyricNext) this.el.lyricNext.textContent = "";
    this.el.lyricsPreview.classList.remove("hidden");
    try {
      const resp = await fetch(`./${track.lrc}?v=44`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const raw = await resp.text();
      if (this.liveLyricsTrackId !== track.id) return;
      this.liveLyrics = parseLrc(raw).filter((it) => Boolean(it.text));
      this.el.lyricsPreview.classList.toggle("hidden", !this.liveLyrics.length);
      this.updateLiveLyricsPreview(this.app.currentPosition(), true);
    } catch {
      if (this.liveLyricsTrackId === track.id) {
        this.liveLyrics = [];
        this.el.lyricsPreview.classList.add("hidden");
      }
    }
  }

  updateLiveLyricsPreview(posSec, force = false) {
    if (!this.el.lyricsPreview || !this.liveLyrics.length) return;
    const song = this.app.dj?.currentTrack;
    const offset = song ? this.app.offsetBySong[song.id] || 0 : 0;
    const adj = posSec + offset;
    let idx = -1;
    for (let i = 0; i < this.liveLyrics.length; i++) {
      if (this.liveLyrics[i].time <= adj + 0.2) idx = i;
      else break;
    }
    if (!force && idx === this.liveLyricIdx) return;
    this.liveLyricIdx = idx;

    if (idx < 0) {
      if (this.el.lyricPrev) this.el.lyricPrev.textContent = "";
      if (this.el.lyricCur) this.el.lyricCur.textContent = this.liveLyrics[0]?.text || "";
      if (this.el.lyricNext) this.el.lyricNext.textContent = this.liveLyrics[1]?.text || "";
      return;
    }
    if (this.el.lyricPrev) this.el.lyricPrev.textContent = idx > 0 ? this.liveLyrics[idx - 1].text : "";
    if (this.el.lyricCur) this.el.lyricCur.textContent = this.liveLyrics[idx]?.text || "";
    if (this.el.lyricNext) this.el.lyricNext.textContent = this.liveLyrics[idx + 1]?.text || "";
  }

  renderMixBanner() {
    const dj = this.app.dj;
    const tr = this.app.engine.getTransitionProgress();
    const show = Boolean(dj.isMixingNow || (tr && tr.phase === "mixing"));
    const tl = this._tlCache;
    if (tl.mixShow !== show) {
      tl.mixShow = show;
      this.el.mixBanner.classList.toggle("hidden", !show);
    }
    if (!show) return;

    if (dj.isMixingNow && (!tr || tr.phase !== "mixing")) {
      const next = dj.getUpNextTrack();
      const outSrc = dj.currentTrack?.cover ? `./${dj.currentTrack.cover}` : "";
      const inSrc = next?.cover ? `./${next.cover}` : "";
      const pairTxt = `${dj.currentTrack?.title || "Actual"} → ${next?.title || "Siguiente"}`;
      if (outSrc && tl.mixOutSrc !== outSrc) { tl.mixOutSrc = outSrc; this.el.mixOutCover.src = outSrc; }
      if (inSrc && tl.mixInSrc !== inSrc) { tl.mixInSrc = inSrc; this.el.mixInCover.src = inSrc; }
      if (tl.mixPair !== pairTxt) { tl.mixPair = pairTxt; this.el.mixPair.textContent = pairTxt; }
      if (tl.mixFx !== "Cargando audio para mezclar...") { tl.mixFx = "Cargando audio para mezclar..."; this.el.mixFx.textContent = tl.mixFx; }
      if (tl.mixPct !== "...") { tl.mixPct = "..."; this.el.mixPct.textContent = "..."; }
      if (tl.mixFill !== "14%") { tl.mixFill = "14%"; this.el.mixFill.style.width = "14%"; }
      if (tl.mixPulse !== false) { tl.mixPulse = false; this.el.mixBeatLed.classList.remove("pulse"); }
      return;
    }

    const outSrc = tr.outTrack?.cover ? `./${tr.outTrack.cover}` : "";
    const inSrc = tr.inTrack?.cover ? `./${tr.inTrack.cover}` : "";
    const pairTxt = `${tr.outTrack?.title || "Saliente"} → ${tr.inTrack?.title || "Entrante"}`;
    const barTag = tr.barIndex > 0 ? `Compás ${tr.barIndex} de ${tr.bars} · ` : "";
    const fxTxt = `${barTag}${tr.fxLabel}`;
    const pct = Math.round(tr.progress * 100);
    const pctTxt = `${pct}%`;
    const pulse = tr.beatPhase < 0.35;
    if (outSrc && tl.mixOutSrc !== outSrc) { tl.mixOutSrc = outSrc; this.el.mixOutCover.src = outSrc; }
    if (inSrc && tl.mixInSrc !== inSrc) { tl.mixInSrc = inSrc; this.el.mixInCover.src = inSrc; }
    if (tl.mixPair !== pairTxt) { tl.mixPair = pairTxt; this.el.mixPair.textContent = pairTxt; }
    if (tl.mixFx !== fxTxt) { tl.mixFx = fxTxt; this.el.mixFx.textContent = fxTxt; }
    if (tl.mixPct !== pctTxt) { tl.mixPct = pctTxt; this.el.mixPct.textContent = pctTxt; }
    if (tl.mixFill !== pctTxt) { tl.mixFill = pctTxt; this.el.mixFill.style.width = pctTxt; }
    if (tl.mixPulse !== pulse) { tl.mixPulse = pulse; this.el.mixBeatLed.classList.toggle("pulse", pulse); }
  }

  renderQueue(curTrack) {
    const dj = this.app.dj;
    const allEntries = dj.queue
      .map((id, origIdx) => ({ t: dj.trackById.get(id), origIdx }))
      .filter((x) => Boolean(x.t));
    const q = this.queueSearch;
    const filtered = q
      ? allEntries.filter(({ t }) => `${t.title} ${t.artist} ${t.role}`.toLowerCase().includes(q))
      : allEntries;

    const sig = `${dj.currentBlockId}|${curTrack.id}|${q}|${this.queueExpanded ? 1 : 0}|${allEntries.map((x) => x.t.id).join(",")}`;
    if (sig === this.lastQueueSignature) return;
    this.lastQueueSignature = sig;

    const blk = dj.getBlock(dj.currentBlockId);
    this.el.queueTitle.textContent = `Cola · Bloque ${blk.id} (${allEntries.length})`;
    if (this.el.tabQueueCount) {
      this.el.tabQueueCount.textContent = allEntries.length ? `(${allEntries.length})` : "";
    }

    if (!allEntries.length) {
      const nextB =
        dj.currentBlockId < dj.getLastBlockId()
          ? dj.interludesEnabled
            ? `Intermedio opcional o Bloque ${dj.currentBlockId + 1}`
            : `Bloque ${dj.currentBlockId + 1}`
          : "Final del evento";
      this.el.queueList.innerHTML = `<div class="queue-empty">Último tema del bloque. Sigue: <strong>${escapeHtml(nextB)}</strong>.</div>`;
      this.el.btnQueueMore?.classList.add("hidden");
      return;
    }

    if (!filtered.length) {
      this.el.queueList.innerHTML = `<div class="queue-empty">Sin coincidencias en la cola</div>`;
      this.el.btnQueueMore?.classList.add("hidden");
      return;
    }

    const showLimit = !q && !this.queueExpanded && filtered.length > 10;
    const visible = showLimit ? filtered.slice(0, 10) : filtered;
    if (this.el.btnQueueMore) {
      const showBtn = !q && filtered.length > 10;
      this.el.btnQueueMore.classList.toggle("hidden", !showBtn);
      if (showBtn) {
        this.el.btnQueueMore.textContent = this.queueExpanded
          ? "Mostrar primeros 10"
          : `Ver los ${filtered.length} temas de la cola`;
      }
    }

    const frag = document.createDocumentFragment();
    visible.forEach(({ t, origIdx }) => {
      const score = compatibilityScore(curTrack, t);
      const row = document.createElement("div");
      row.className = `queue-row${origIdx === 0 ? " is-up-next" : ""}`;
      row.innerHTML = `
        <button class="queue-main" type="button" title="Tocar ahora">
          <img src="./${escapeHtml(t.cover)}" alt="" width="38" height="38" loading="lazy" decoding="async" />
          <div class="queue-text">
            <strong>${escapeHtml(t.title)}</strong>
            <span>${escapeHtml(t.artist)} · ${escapeHtml(compatLabel(score))}</span>
          </div>
        </button>
        <div class="queue-actions">
          ${origIdx > 0 ? `<button class="q-act-btn q-first" type="button" title="Poner siguiente">Siguiente</button>` : `<span class="up-next-pill">Sigue</span>`}
          <button class="q-act-btn q-up" type="button" aria-label="Subir en la cola" ${origIdx === 0 ? "disabled" : ""}>↑</button>
          <button class="q-act-btn q-down" type="button" aria-label="Bajar en la cola" ${origIdx === allEntries.length - 1 ? "disabled" : ""}>↓</button>
        </div>
      `;
      row.querySelector(".queue-main").addEventListener("click", () => {
        this.app.engine.ensureContext(true);
        // Advance queue cleanly so linear blocks and final tracks do not fall back to skipped songs
        if (t.playToEnd) {
          dj.queue = [];
        } else if (dj.currentBlockId !== 4) {
          dj.queue = dj.queue.slice(origIdx + 1);
        } else {
          dj.queue = dj.queue.filter((x) => x !== t.id);
        }
        dj.selectTrack(t, { autoPlay: true, fromGesture: true, resetQueue: false });
      });
      row.querySelector(".q-first")?.addEventListener("click", () => dj.promoteToNext(t.id));
      row.querySelector(".q-up").addEventListener("click", () => dj.moveQueueItem(origIdx, -1));
      row.querySelector(".q-down").addEventListener("click", () => dj.moveQueueItem(origIdx, 1));
      frag.appendChild(row);
    });
    this.el.queueList.innerHTML = "";
    this.el.queueList.appendChild(frag);
  }

  renderTimeline(pos) {
    const dj = this.app.dj;
    const track = dj.currentTrack;
    if (!track) return;
    const start = this.segmentStart(track);
    const end = this.segmentEnd(track);
    const span = Math.max(1, end - start);
    const pct = Math.max(0, Math.min(100, ((pos - start) / span) * 100));

    const tl = this._tlCache;
    const curTxt = fmtTime(Math.max(0, pos - start));
    const endTxt = fmtTime(span);
    const pctTenth = Math.round(pct * 10);
    if (tl.curTxt !== curTxt) {
      tl.curTxt = curTxt;
      this.el.timeCur.textContent = curTxt;
    }
    if (tl.endTxt !== endTxt) {
      tl.endTxt = endTxt;
      this.el.timeEnd.textContent = endTxt;
    }
    if (tl.pctTenth !== pctTenth) {
      tl.pctTenth = pctTenth;
      const pctCss = `${(pctTenth / 10).toFixed(1)}%`;
      this.el.seekFill.style.width = pctCss;
      this.el.seekThumb.style.left = pctCss;
    }

    const nextTrack = dj.getUpNextTrack();
    const canMix = dj.isMixAllowedForTrack(track);
    let cTxt;
    let nTxt;
    if (canMix && nextTrack && dj.continuous) {
      const decDur = Math.round((this.app.engine.decks.get(track.id)?.decodedDuration || 0) * 10);
      const zoneKey = `${track.id}|${nextTrack.id}|${dj.fxMode}|${dj.b4Length}|${start}|${end}|${decDur}|${dj.activeInterludeTargetBlockId ?? ""}`;
      let zc = this._zoneCache;
      if (zc.key !== zoneKey) {
        const cfg = dj.getActiveTransitionConfig();
        const ts = dj.getTransitionStartTime(track, cfg, nextTrack);
        const zoneLeft = Math.max(0, Math.min(100, ((ts - start) / span) * 100));
        zc = {
          key: zoneKey,
          ts,
          left: `${zoneLeft.toFixed(2)}%`,
          width: `${Math.max(0, 100 - zoneLeft).toFixed(2)}%`,
        };
        this._zoneCache = zc;
        this.el.seekMixZone.style.left = zc.left;
        this.el.seekMixZone.style.width = zc.width;
      }
      if (tl.zoneShown !== true) {
        tl.zoneShown = true;
        this.el.seekMixZone.classList.remove("hidden");
      }

      const trProg = this.app.engine.getTransitionProgress();
      const leftToMix = Math.max(0, zc.ts - pos);
      cTxt = "Mezclando...";
      nTxt = "Entrando...";
      if (leftToMix > 0.5) {
        cTxt = trProg?.phase === "pending" && trProg.rampProgress > 0 ? `Igualando pulso · ${fmtTime(leftToMix)}` : `Mezcla en ${fmtTime(leftToMix)}`;
        nTxt = trProg?.phase === "pending" && trProg.rampProgress > 0 ? `Igualando pulso · ${fmtTime(leftToMix)}` : `Entra en ${fmtTime(leftToMix)}`;
      }
    } else {
      if (tl.zoneShown !== false) {
        tl.zoneShown = false;
        this.el.seekMixZone.classList.add("hidden");
      }
      const rem = Math.max(0, end - pos);
      cTxt = dj.continuous ? `Restan ${fmtTime(rem)}` : "Se pausa al terminar";
      nTxt = dj.continuous ? `Sigue en ${fmtTime(rem)}` : "En espera";
    }
    if (tl.cTxt !== cTxt) {
      tl.cTxt = cTxt;
      this.el.countdownMix.textContent = cTxt;
    }
    if (tl.nTxt !== nTxt) {
      tl.nTxt = nTxt;
      this.el.nextCountdown.textContent = nTxt;
    }
  }

  tick(posSec) {
    if (!this.isScrubbing) {
      this.renderTimeline(posSec);
    }
    this.renderMixBanner();
    this.updateLiveLyricsPreview(posSec);
  }
}
