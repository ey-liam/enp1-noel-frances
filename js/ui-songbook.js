import { loadSimpleStorage, saveSimpleStorage } from "./engine.js?v=36";
import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js?v=36";
import { buildInterludePlanMap, getInterludeKicker, renderStructuredProgram } from "./program-view.js?v=36";
import { applyCoverAura, escapeHtml } from "./ui-practice.js?v=36";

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
      reader: document.getElementById("sb-lyrics-scroll"),
    };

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
  }

  setMobileTab(tab) {
    this.mobileTab = tab === "reader" ? "reader" : "list";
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
    if (fromUserClick && window.innerWidth <= 900) {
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
    this.syncReaderButtons();

    const hasPhon = Boolean(track.hasPhonetics || this.app.phonetics?.[track.id]);
    this.el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

    const hasTrans = Boolean(this.app.translations?.[track.id]);
    this.el.btnTranslate?.classList.toggle("hidden", !hasTrans);
    this.el.btnTranslate?.setAttribute("aria-pressed", this.showTranslation ? "true" : "false");
    this.el.btnAdaptation?.classList.toggle("hidden", !hasTrans);
    this.el.btnAdaptation?.setAttribute("aria-pressed", this.showAdaptation ? "true" : "false");

    this.lyrics = [];
    this.activeIdx = -1;

    if (!track.lrc) {
      this.el.reader.classList.add("reading-mode");
      this.el.reader.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(track.title)}</strong></p>
          <p>${track.kind === "interlude" ? "Intermedio musical entre bloques." : "Pieza instrumental sin letra."}</p>
        </div>`;
      return;
    }

    this.el.reader.innerHTML = `<div class="lyrics-empty">...</div>`;
    try {
      const resp = await fetch(`./${track.lrc}?v=36`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const raw = await resp.text();
      if (this.selectedTrack?.id !== track.id) return;
      this.lyrics = parseLrc(raw);
      this.renderReaderContent();
    } catch {
      this.el.reader.innerHTML = `<div class="lyrics-empty">No se pudo cargar la letra.</div>`;
    }
  }

  renderReaderContent() {
    if (!this.selectedTrack) return;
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

    if (transEntry?.adaptation && this.showAdaptation) {
      const ad = transEntry.adaptation;
      const card = document.createElement("section");
      card.className = "sb-adaptation-card";
      card.setAttribute("aria-label", "Adaptación famosa en español");
      card.innerHTML = `
        <div class="sb-adaptation-head">
          <div>
            <span class="sb-adaptation-kicker">Adaptación famosa en español</span>
            <h3>${escapeHtml(ad.title || transEntry.titleEs || this.selectedTrack.title)}</h3>
            ${ad.subtitle ? `<p class="sb-adaptation-sub">${escapeHtml(ad.subtitle)}</p>` : ""}
          </div>
          <button type="button" class="tool-chip sb-adaptation-close">Ocultar</button>
        </div>
        ${ad.note ? `<p class="sb-adaptation-note">${escapeHtml(ad.note)}</p>` : ""}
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
      this.el.reader.appendChild(card);
    }

    this.el.reader.appendChild(frag);
    this.activeIdx = -1;
    const sameTrack = this.app.dj.currentTrack?.id === this.selectedTrack.id;
    this.tick(sameTrack ? this.app.currentPosition() : 0, true);
  }

  tick(posSec, forceScroll = false) {
    if (!this.selectedTrack || !this.lyrics.length) return;
    const sameTrack = this.app.dj.currentTrack?.id === this.selectedTrack.id;
    const isPlaying = Boolean(sameTrack && this.app.engine.activeDeck?.isPlaying);

    if (!sameTrack || (!isPlaying && posSec <= 0)) {
      if (this.activeIdx !== -1) {
        this.activeIdx = -1;
        this.renderReaderContent();
      } else {
        this.el.reader.classList.add("reading-mode");
      }
      return;
    }

    const offset = this.app.offsetBySong[this.selectedTrack.id] || 0;
    this.activeIdx = updateLyricsView(this.el.reader, this.lyrics, posSec + offset, {
      isPlaying,
      forceScroll,
      prevActiveIdx: this.activeIdx,
      centerRatio: 0.38,
    });
  }
}
