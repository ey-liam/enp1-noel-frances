import { loadSimpleStorage, saveSimpleStorage } from "./engine.js?v=45";
import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js?v=45";
import { buildInterludePlanMap, getInterludeKicker, renderStructuredProgram } from "./program-view.js?v=45";
import { applyCoverAura, escapeHtml, fmtTime } from "./ui-practice.js?v=45";

const STORAGE_SB_TRANSLATE_KEY = "enp1_noel_sb_translate_v1";

export class SongbookUI {
  constructor(app) {
    this.app = app;
    this.filterBlock = "all";
    this.searchQuery = "";
    this.expandedBlocks = new Set();
    this.mobileTab = "list";
    this.selectedTrack = null;
    this.lyrics = [];
    this.activeIdx = -1;
    this.showTranslation = loadSimpleStorage(STORAGE_SB_TRANSLATE_KEY) === "1";
    this.showAdaptation = false;
    this._listSig = "";
    this.manualScrollUntil = 0;
    this._followTrackId = null;
    this._following = false;
    this._lastPageFollowIdx = -1;

    this.el = {
      root: document.getElementById("view-songbook"),
      countBadge: document.getElementById("sb-count-badge"),
      searchInput: document.getElementById("songbook-search"),
      blockFilters: document.getElementById("sb-block-filters"),
      list: document.getElementById("sb-list"),
      mobileTabBtns: Array.from(document.querySelectorAll(".sb-tab-btn")),
      btnBackList: document.getElementById("sb-btn-back-list"),
      coverWrap: document.getElementById("sb-cover-wrap"),
      cover: document.getElementById("sb-cover"),
      blockBadge: document.getElementById("sb-block-badge"),
      title: document.getElementById("sb-title"),
      artist: document.getElementById("sb-artist"),
      role: document.getElementById("sb-role"),
      btnPhonetics: document.getElementById("sb-btn-phonetics"),
      btnTranslate: document.getElementById("sb-btn-translate"),
      btnAdaptation: document.getElementById("sb-btn-adaptation"),
      btnPlayHere: document.getElementById("sb-btn-play"),
      btnPractice: document.getElementById("sb-btn-practice"),
      btnFullscreen: document.getElementById("sb-btn-fullscreen"),
      storyCard: document.getElementById("sb-story-card"),
      storyKicker: document.getElementById("sb-story-kicker"),
      storySummary: document.getElementById("sb-story-summary"),
      btnStoryMore: document.getElementById("sb-btn-story-more"),
      adaptation: document.getElementById("sb-adaptation-wrap"),
      reader: document.getElementById("sb-lyrics-scroll"),
      followBar: document.getElementById("sb-follow-bar"),
      followNext: document.getElementById("sb-follow-next"),
      followProgress: document.querySelector(".sb-follow-progress"),
      followProgressFill: document.getElementById("sb-follow-progress-fill"),
      followCurrent: document.getElementById("sb-follow-current"),
      followDuration: document.getElementById("sb-follow-duration"),
      platformLinks: document.getElementById("sb-platform-links"),
      btnVote: document.getElementById("sb-btn-vote"),
      attribution: document.getElementById("sb-attribution"),
      btnRefollow: document.getElementById("sb-refollow"),
    };

    // El aviso de autoría se ancla al viewport: sacarlo del panel evita que
    // los filtros/transformaciones del lector lo recorten o lo oculten.
    if (this.el.attribution?.parentElement !== document.body) {
      document.body.appendChild(this.el.attribution);
    }

    this.wire();
  }

  wire() {
    this.el.mobileTabBtns.forEach((b) =>
      b.addEventListener("click", () => this.setMobileTab(b.dataset.sbtab))
    );
    this.el.btnBackList?.addEventListener("click", () => this.setMobileTab("list"));

    this.el.searchInput.addEventListener("input", () => {
      this.searchQuery = this.el.searchInput.value.trim().toLowerCase();
      this.renderList();
    });

    this.el.blockFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      this.filterBlock = chip.dataset.block;
      this.el.blockFilters
        .querySelectorAll(".filter-chip")
        .forEach((c) => {
          const act = c === chip;
          c.classList.toggle("active", act);
          c.setAttribute("aria-pressed", act ? "true" : "false");
        });
      this.renderList();
    });

    this.el.btnPhonetics.addEventListener("click", () => {
      this.app.togglePhonetics();
      this.renderReaderContent();
    });

    this.el.btnTranslate?.addEventListener("click", () => {
      this.showTranslation = !this.showTranslation;
      saveSimpleStorage(STORAGE_SB_TRANSLATE_KEY, this.showTranslation ? "1" : "0");
      this.renderReaderContent();
    });

    this.el.btnAdaptation?.addEventListener("click", () => {
      this.showAdaptation = !this.showAdaptation;
      this.renderReaderContent();
      if (this.showAdaptation && this.el.reader) {
        this.el.reader.scrollTop = 0;
      }
    });

    this.el.btnPlayHere.addEventListener("click", () => {
      if (this.app.sync?.role === "audience") return;
      if (!this.selectedTrack) return;
      this.app.engine.ensureContext(true);
      const dj = this.app.dj;
      const deck = this.app.engine.activeDeck;
      if (dj.currentTrack?.id === this.selectedTrack.id && deck && !deck.disposed && deck.isLoaded()) {
        dj.playOrResume();
        return;
      }
      this.app.markAudioSession("practice");
      dj.selectTrack(this.selectedTrack, { autoPlay: true, fromGesture: true, resetQueue: true });
    });

    this.el.btnPractice?.addEventListener("click", async () => {
      if (this.app.sync?.role === "audience") return;
      if (!this.selectedTrack) return;
      this.app.engine.ensureContext(true);
      const song = this.selectedTrack;
      if (this.app.dj.currentTrack?.id !== song.id || !this.app.engine.activeDeck) {
        await this.app.dj.selectTrack(song, { autoPlay: false, resetQueue: true });
      }
      this.app.setAppMode("practice");
      this.app.practiceUI.switchMobileTab("player");
    });

    this.el.btnFullscreen.addEventListener("click", () => {
      const preLyrics = Array.isArray(this.lyrics) && this.lyrics.length ? this.lyrics : null;
      if (this.selectedTrack && this.selectedTrack.id !== this.app.dj.currentTrack?.id) {
        this.app.fullscreenUI.open(this.selectedTrack, preLyrics);
      } else {
        this.app.fullscreenUI.open(null, preLyrics);
      }
    });
    this.el.btnStoryMore?.addEventListener("click", () => {
      if (this.selectedTrack) {
        this.app.openStoryModal?.(this.selectedTrack);
      }
    });

    this.el.btnVote?.addEventListener("click", () => {
      this.app.voteUI?.show?.();
    });

    const markManual = () => {
      this.manualScrollUntil = Date.now() + 4500;
      this.el.btnRefollow?.classList.remove("hidden");
    };
    this.el.reader?.addEventListener("wheel", markManual, { passive: true });
    this.el.reader?.addEventListener("touchmove", markManual, { passive: true });
    this.el.btnRefollow?.addEventListener("click", () => {
      this.manualScrollUntil = 0;
      this.el.btnRefollow?.classList.add("hidden");
      this._lastPageFollowIdx = -1;
      this.tick(this.app.currentPosition(), true);
    });
  }

  setMobileTab(tab) {
    this.mobileTab = this.app.sync?.role === "audience" || tab === "reader" ? "reader" : "list";
    if (this.el.root) this.el.root.dataset.sbMobile = this.mobileTab;
    this.el.mobileTabBtns.forEach((b) => {
      const act = b.dataset.sbtab === this.mobileTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-pressed", act ? "true" : "false");
    });
    if (this.mobileTab === "reader") {
      requestAnimationFrame(() => this.tick(this.app.currentPosition()));
    }
  }

  ensureInitialSelection() {
    const cat = this.app.catalog;
    if (!cat) return;
    if (this.el.countBadge) {
      const nT = cat.tracks?.length || 0;
      const nI = cat.interludes?.length || 0;
      this.el.countBadge.textContent = `${nT} temas · ${nI} interm.`;
    }
    if (!this.selectedTrack) {
      const initial =
        cat.tracks.find((t) => t.id === "03-enfant-tambour") ||
        cat.tracks.find((t) => Boolean(t.lrc)) ||
        cat.tracks[0];
      this.openTrack(initial, { fromUserClick: false });
    } else {
      this.renderList();
      this.syncReaderButtons();
    }
  }

  syncReaderButtons() {
    if (!this.selectedTrack || !this.el.btnPlayHere) return;
    const isSamePlaying =
      this.app.dj?.currentTrack?.id === this.selectedTrack.id &&
      Boolean(this.app.engine?.activeDeck?.isPlaying);
    this.el.btnPlayHere.textContent = isSamePlaying ? "Pausar" : "Escuchar";
    this.el.btnPlayHere.classList.toggle("active", isSamePlaying);
    this.el.btnPlayHere.setAttribute("aria-pressed", isSamePlaying ? "true" : "false");
    applyCoverAura(this.el.coverWrap, this.selectedTrack, isSamePlaying);
    this.renderList();
  }

  renderList(preserveScroll = false) {
    const cat = this.app.catalog;
    if (!cat) return;

    const playingId = this.app.dj?.currentTrack?.id || "";
    const isPlaying = Boolean(this.app.engine?.activeDeck?.isPlaying);
    const foldSig = Array.from(this.expandedBlocks).sort().join(",");
    const sig = `${this.filterBlock}|${this.searchQuery}|${foldSig}|${this.selectedTrack?.id || ""}|${playingId}|${isPlaying ? 1 : 0}`;
    if (sig === this._listSig) return;
    this._listSig = sig;

    const prevScroll = preserveScroll ? this.el.list.scrollTop : 0;
    renderStructuredProgram(this.el.list, {
      catalog: cat,
      filterBlock: this.filterBlock,
      searchQuery: this.searchQuery,
      expandedBlocks: this.expandedBlocks,
      selectedTrackId: this.selectedTrack?.id || "",
      playingTrackId: playingId,
      isPlaying,
      variant: "songbook",
      onSelectTrack: (t) => this.openTrack(t, { fromUserClick: true }),
      onToggleFold: (foldKey) => {
        if (this.expandedBlocks.has(foldKey)) this.expandedBlocks.delete(foldKey);
        else this.expandedBlocks.add(foldKey);
        this._listSig = "";
        this.renderList(true);
      },
    });
    if (preserveScroll) this.el.list.scrollTop = prevScroll;
  }

  async openTrack(track, { fromUserClick = false } = {}) {
    if (!track) return;
    this.selectedTrack = track;
    this.el.adaptation?.classList.add("hidden");
    this.el.adaptation?.replaceChildren();
    this.manualScrollUntil = 0;
    this._followTrackId = null;
    this._lastPageFollowIdx = -1;
    this.el.btnRefollow?.classList.add("hidden");
    if (this.app.sync?.role === "audience") {
      this.setMobileTab("reader");
    } else if (fromUserClick && window.innerWidth <= 900) {
      this.setMobileTab("reader");
    }
    this._listSig = "";
    this.renderList(true);

    if (this.el.cover && track.cover) {
      this.el.cover.src = `./${track.cover}`;
    }
    applyCoverAura(
      this.el.coverWrap,
      track,
      this.app.dj?.currentTrack?.id === track.id && Boolean(this.app.engine?.activeDeck?.isPlaying)
    );
    if (this.el.blockBadge) {
      if (track.kind === "interlude") {
        const { byId } = buildInterludePlanMap(this.app.catalog);
        const afterBlks = byId.get(track.id);
        this.el.blockBadge.textContent = afterBlks?.length ? getInterludeKicker(afterBlks) : "Intermedio";
      } else {
        this.el.blockBadge.textContent =
          track.block === 4 || track.block === 6
            ? `Bloque ${track.block} · Baile`
            : `Bloque ${track.block}`;
      }
    }
    this.el.title.textContent = track.title;
    this.el.artist.textContent = track.artist || "—";
    this.el.role.textContent = `${track.blockTitle} · ${track.role}`;
    this.renderPlatformLinks(track);
    this.syncReaderButtons();

    const hasPhon = Boolean(track.hasPhonetics || this.app.phonetics?.[track.id]);
    this.el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

    const hasTrans = Boolean(this.app.translations?.[track.id]);
    this.el.btnTranslate?.classList.toggle("hidden", !hasTrans);
    this.el.btnTranslate?.setAttribute("aria-pressed", this.showTranslation ? "true" : "false");
    this.el.btnAdaptation?.classList.toggle("hidden", !hasTrans);
    this.el.btnAdaptation?.setAttribute("aria-pressed", this.showAdaptation ? "true" : "false");

    this.renderStoryCard(track);

    this.lyrics = [];
    this.activeIdx = -1;

    if (!track.lrc) {
      this.el.reader.classList.add("reading-mode");
      this.el.reader.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(track.title)}</strong></p>
          <p>${track.kind === "interlude" ? "Intermedio musical entre bloques." : "Pieza instrumental sin letra."}</p>
        </div>`;
      this.focusLyricsOnMobile();
      return;
    }

    this.el.reader.innerHTML = `<div class="lyrics-empty">...</div>`;
    this.focusLyricsOnMobile();
    try {
      const resp = await fetch(`./${track.lrc}?v=45`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const raw = await resp.text();
      if (this.selectedTrack?.id !== track.id) return;
      this.lyrics = parseLrc(raw);
      this.renderReaderContent();
      this.focusLyricsOnMobile();
    } catch {
      this.el.reader.innerHTML = `<div class="lyrics-empty">No se pudo cargar la letra.</div>`;
    }
  }

  focusLyricsOnMobile() {
    if (window.innerWidth > 900 || this.app.sync?.role === "audience") return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = this.el.reader;
        if (!el || !el.offsetParent) return;
        const top = window.scrollY + el.getBoundingClientRect().top - 8;
        if (Math.abs(window.scrollY - top) > 16) {
          window.scrollTo({ top, behavior: "auto" });
        }
      });
    });
  }

  renderReaderContent() {
    if (!this.selectedTrack) return;
    this.el.adaptation?.classList.add("hidden");
    this.el.adaptation?.replaceChildren();
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");
    const transEntry = this.app.translations?.[this.selectedTrack.id] || null;
    const hasTrans = Boolean(transEntry);
    this.el.btnTranslate?.classList.toggle("hidden", !hasTrans);
    this.el.btnTranslate?.setAttribute("aria-pressed", this.showTranslation ? "true" : "false");
    this.el.btnAdaptation?.classList.toggle("hidden", !hasTrans);
    this.el.btnAdaptation?.setAttribute("aria-pressed", this.showAdaptation ? "true" : "false");
    if (!this.lyrics.length) return;

    const phonMap =
      this.app.showPhonetics ? this.app.phonetics?.[this.selectedTrack.id] || null : null;
    const transMap =
      transEntry && this.showTranslation ? transEntry.lines || null : null;
    const frag = buildLyricsFragment(this.lyrics, {
      phoneticsMap: phonMap,
      translationsMap: transMap,
      lineClass: "lyric-line",
      onSeekLine: (item) => {
        if (this.app.sync?.role === "audience") return;
        const target = this.selectedTrack;
        if (!target) return;
        this.app.engine.ensureContext(true);
        const offset = this.app.offsetBySong[target.id] || 0;
        const seekTo = Math.max(0, item.time - offset);
        if (this.app.dj.currentTrack?.id === target.id && this.app.engine.activeDeck?.isLoaded()) {
          this.app.dj.seekActive(seekTo);
          if (!this.app.engine.activeDeck.isPlaying) this.app.dj.playOrResume();
        } else {
          this.app.markAudioSession("practice");
          this.app.dj.selectTrack(target, {
            autoPlay: true,
            startAtSec: seekTo,
            fromGesture: true,
            resetQueue: true,
          });
        }
      },
    });
    this.el.reader.innerHTML = "";
    this.el.reader.classList.add("reading-mode");
    this.el.reader.scrollTop = 0;

    if (transEntry?.adaptation && this.showAdaptation && this.app.sync?.role !== "audience") {
      const ad = transEntry.adaptation;
      const card = document.createElement("section");
      card.className = "sb-adaptation-card";
      card.setAttribute("aria-label", "Versión en español");
      card.innerHTML = `
        <div class="sb-adaptation-head">
          <div>
            <span class="sb-adaptation-kicker">Versión en español</span>
            <h3>${escapeHtml(ad.title || transEntry.titleEs || this.selectedTrack.title)}</h3>
            <p class="sb-adaptation-sub">Se suele usar para interpretaciones en español.</p>
          </div>
          <button type="button" class="tool-chip sb-adaptation-close">Ocultar</button>
        </div>
        <div class="sb-adaptation-body">
          ${(ad.sections || [])
            .map(
              (sec) => `
                <div class="sb-adaptation-sec">
                  ${sec.label ? `<span class="sb-adaptation-sec-lbl">${escapeHtml(sec.label)}</span>` : ""}
                  <p>${(sec.lines || []).map((ln) => escapeHtml(ln)).join("<br>")}</p>
                </div>`
            )
            .join("")}
        </div>
      `;
      card.querySelector(".sb-adaptation-close")?.addEventListener("click", () => {
        this.showAdaptation = false;
        this.renderReaderContent();
      });
      if (this.el.adaptation) {
        this.el.adaptation.appendChild(card);
        this.el.adaptation.classList.remove("hidden");
      }
    }

    this.el.reader.appendChild(frag);
    this.activeIdx = -1;
    const followSync =
      !this.app.engine.activeDeck?.isPlaying &&
      this.app.sync?.isFollowingTrack?.(this.selectedTrack.id);
    const sameTrack = this.app.dj.currentTrack?.id === this.selectedTrack.id;
    const initialPos = followSync
      ? this.app.sync.getInterpolatedPosition()
      : sameTrack
        ? this.app.currentPosition()
        : 0;
    this.tick(initialPos, true);
  }

  renderPlatformLinks(track) {
    if (!this.el.platformLinks) return;
    const query = encodeURIComponent([track?.title, track?.artist].filter(Boolean).join(" "));
    const links = [
      {
        name: "Spotify",
        href: `https://open.spotify.com/search/${query}`,
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M6.5 9.2c3.7-1.1 7.8-.7 11 1.2M7.3 12.2c3-0.8 6.3-.4 8.9 1M8 15c2.3-.5 4.6-.2 6.6.7"/></svg>',
      },
      {
        name: "Apple Music",
        href: `https://music.apple.com/mx/search?term=${query}`,
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4v11.2a3.1 3.1 0 1 1-1.7-2.8V7.1l6-1.3v7.9a3.1 3.1 0 1 1-1.7-2.8V3.3z"/></svg>',
      },
      {
        name: "YouTube",
        href: `https://www.youtube.com/results?search_query=${query}`,
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/></svg>',
      },
    ];
    this.el.platformLinks.innerHTML = links
      .map((item) => `<a href="${item.href}" target="_blank" rel="noopener noreferrer" aria-label="Buscar ${item.name}">${item.icon}<span>${item.name}</span></a>`)
      .join("");
  }

  renderStoryCard(track) {
    if (!this.el.storyCard) return;
    const story = track ? this.app.stories?.[track.id] : null;
    if (!story) {
      this.el.storyCard.classList.add("hidden");
      return;
    }
    if (this.el.storyKicker) {
      this.el.storyKicker.textContent = `${story.author || ""} · ${story.year || ""}`;
    }
    if (this.el.storySummary) {
      this.el.storySummary.textContent = story.summary || "";
    }
    this.el.storyCard.classList.remove("hidden");
  }

  tick(posSec, forceScroll = false) {
    const audience = this.app.sync?.role === "audience";
    const state = audience ? this.app.sync?.remoteState : null;
    this.el.followBar?.classList.toggle("hidden", !state);
    if (state) {
      const duration = Math.max(1, Number(state.duration) || this.selectedTrack?.duration || 1);
      const current = Math.min(duration, this.app.sync.getInterpolatedPosition());
      const pct = Math.max(0, Math.min(100, (current / duration) * 100));
      const next = state.nextTrackId ? this.app.dj?.trackById?.get(state.nextTrackId) : null;
      if (this.el.followNext) this.el.followNext.textContent = next ? `Sigue: ${next.title}` : "Fin del bloque";
      if (this.el.followCurrent) this.el.followCurrent.textContent = fmtTime(current);
      if (this.el.followDuration) this.el.followDuration.textContent = fmtTime(duration);
      if (this.el.followProgressFill) this.el.followProgressFill.style.width = `${pct}%`;
      this.el.followProgress?.setAttribute("aria-valuenow", String(Math.round(pct)));
    }

    this.app.voteUI?.syncLaunchers?.();

    if (!this.selectedTrack || !this.lyrics.length) {
      this.setFollowState(false);
      return;
    }
    const localMatch = this.app.dj.currentTrack?.id === this.selectedTrack.id;
    const localPlaying = Boolean(localMatch && this.app.engine.activeDeck?.isPlaying);
    const followSync = Boolean(
      !localPlaying && this.app.sync?.isFollowingTrack?.(this.selectedTrack.id)
    );
    const isPlaying = localPlaying || Boolean(followSync && this.app.sync.remoteState?.isPlaying);
    const activePos = followSync ? this.app.sync.getInterpolatedPosition() : posSec;
    const sameTrack = localMatch || followSync;

    if (!sameTrack || (!isPlaying && activePos <= 0)) {
      this.setFollowState(false);
      if (this.activeIdx !== -1) {
        this.activeIdx = -1;
        this.renderReaderContent();
      } else {
        this.el.reader.classList.add("reading-mode");
      }
      return;
    }

    if (this._followTrackId !== this.selectedTrack.id) {
      this._followTrackId = this.selectedTrack.id;
      this.manualScrollUntil = 0;
      this._lastPageFollowIdx = -1;
      forceScroll = true;
    }

    const followOn = isPlaying && Date.now() > this.manualScrollUntil;
    this.setFollowState(isPlaying);
    this.el.btnRefollow?.classList.toggle("hidden", !(isPlaying && !followOn));

    const offset = this.app.offsetBySong[this.selectedTrack.id] || 0;
    this.activeIdx = updateLyricsView(this.el.reader, this.lyrics, activePos + offset, {
      isPlaying,
      forceScroll,
      manualScrollUntil: this.manualScrollUntil,
      prevActiveIdx: this.activeIdx,
      centerRatio: 0.38,
    });

    if (followOn) this.followPageScroll(this.activeIdx, forceScroll);
  }

  setFollowState(on) {
    this._following = on;
    document.body.classList.toggle("lyrics-following", on);
    this.el.attribution?.classList.toggle("hidden", !on);
  }

  followPageScroll(idx, force = false) {
    const reader = this.el.reader;
    if (!reader || idx < 0) return;
    // Si el lector tiene su propio scroll interno, updateLyricsView ya lo movió.
    if (reader.scrollHeight - reader.clientHeight > 8) return;
    if (!force && this._lastPageFollowIdx === idx) return;
    const node = reader.children[idx];
    if (!node) return;
    this._lastPageFollowIdx = idx;
    const rect = node.getBoundingClientRect();
    const target = Math.max(
      0,
      window.scrollY + rect.top - window.innerHeight * 0.38 + rect.height * 0.5
    );
    if (Math.abs(window.scrollY - target) > 8) {
      window.scrollTo({ top: target, behavior: "auto" });
    }
  }
}
