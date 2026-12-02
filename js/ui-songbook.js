import { buildLyricsFragment, parseLrc, updateLyricsView } from "./lyrics.js?v=13";
import { escapeHtml } from "./ui-practice.js?v=13";

export class SongbookUI {
  constructor(app) {
    this.app = app;
    this.filterBlock = "all";
    this.searchQuery = "";
    this.selectedTrack = null;
    this.lyrics = [];
    this.activeIdx = -1;

    this.el = {
      root: document.getElementById("view-songbook"),
      searchInput: document.getElementById("songbook-search"),
      blockFilters: document.getElementById("sb-block-filters"),
      list: document.getElementById("sb-list"),
      title: document.getElementById("sb-title"),
      artist: document.getElementById("sb-artist"),
      role: document.getElementById("sb-role"),
      btnPhonetics: document.getElementById("sb-btn-phonetics"),
      btnPlayHere: document.getElementById("sb-btn-play"),
      btnFullscreen: document.getElementById("sb-btn-fullscreen"),
      reader: document.getElementById("sb-lyrics-scroll"),
    };

    this.wire();
  }

  wire() {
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
        .forEach((c) => c.classList.toggle("active", c === chip));
      this.renderList();
    });

    this.el.btnPhonetics.addEventListener("click", () => {
      this.app.togglePhonetics();
      this.renderReaderContent();
    });

    this.el.btnPlayHere.addEventListener("click", () => {
      if (!this.selectedTrack) return;
      this.app.engine.ensureContext(true);
      this.app.dj.selectTrack(this.selectedTrack, { autoPlay: true, fromGesture: true, resetQueue: true });
    });

    this.el.btnFullscreen.addEventListener("click", () => {
      if (this.selectedTrack && this.selectedTrack.id !== this.app.dj.currentTrack?.id) {
        this.app.fullscreenUI.open(this.selectedTrack, this.lyrics);
      } else {
        this.app.fullscreenUI.open();
      }
    });
  }

  ensureInitialSelection() {
    if (!this.selectedTrack && this.app.catalog) {
      this.openTrack(this.app.dj.currentTrack || this.app.catalog.tracks[0]);
    } else {
      this.renderList();
    }
  }

  renderList() {
    const cat = this.app.catalog;
    if (!cat) return;
    const all = [...cat.tracks, ...(cat.interludes || [])];
    const q = this.searchQuery;

    const filtered = all.filter((t) => {
      if (this.filterBlock !== "all") {
        if (this.filterBlock === "int" && t.kind !== "interlude") return false;
        if (this.filterBlock !== "int" && String(t.block) !== this.filterBlock) return false;
      }
      if (q) {
        const hay = `${t.title} ${t.artist} ${t.role} ${t.blockTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const frag = document.createDocumentFragment();
    if (!filtered.length) {
      this.el.list.innerHTML = `<div class="queue-empty">Sin coincidencias</div>`;
      return;
    }

    for (const t of filtered) {
      const isAct = this.selectedTrack?.id === t.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sb-item${isAct ? " active" : ""}`;
      btn.dataset.tid = t.id;
      btn.innerHTML = `
        <img src="./${escapeHtml(t.cover)}" alt="" loading="lazy" />
        <div class="sb-item-text">
          <strong>${escapeHtml(t.title)}</strong>
          <span>${t.kind === "interlude" ? "Intermedio" : `B${t.block}`} · ${escapeHtml(t.artist)}</span>
        </div>
      `;
      btn.addEventListener("click", () => this.openTrack(t));
      frag.appendChild(btn);
    }

    this.el.list.innerHTML = "";
    this.el.list.appendChild(frag);
  }

  async openTrack(track) {
    this.selectedTrack = track;
    this.renderList();

    this.el.title.textContent = track.title;
    this.el.artist.textContent = track.artist || "—";
    this.el.role.textContent = `${track.blockTitle} · ${track.role}`;

    const hasPhon = Boolean(track.hasPhonetics || this.app.phonetics?.[track.id]);
    this.el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    this.el.btnPhonetics.setAttribute("aria-pressed", this.app.showPhonetics ? "true" : "false");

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
      const resp = await fetch(`./${track.lrc}?v=13`);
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
    if (!this.lyrics.length) return;

    const phonMap =
      this.app.showPhonetics ? this.app.phonetics?.[this.selectedTrack.id] || null : null;
    const frag = buildLyricsFragment(this.lyrics, {
      phoneticsMap: phonMap,
      lineClass: "lyric-line",
      onSeekLine: (item) => {
        if (this.app.dj.currentTrack?.id === this.selectedTrack?.id && this.app.engine.activeDeck?.isLoaded()) {
          this.app.engine.ensureContext(true);
          this.app.dj.seekActive(item.time);
        }
      },
    });
    this.el.reader.innerHTML = "";
    this.el.reader.classList.add("reading-mode");
    this.el.reader.appendChild(frag);
    this.activeIdx = -1;
    this.tick(this.app.currentPosition());
  }

  tick(posSec) {
    if (!this.selectedTrack || !this.lyrics.length) return;
    const sameTrackPlaying =
      this.app.dj.currentTrack?.id === this.selectedTrack.id &&
      Boolean(this.app.engine.activeDeck?.isPlaying);

    if (!sameTrackPlaying) {
      this.el.reader.classList.add("reading-mode");
      return;
    }

    const offset = this.app.offsetBySong[this.selectedTrack.id] || 0;
    this.activeIdx = updateLyricsView(this.el.reader, this.lyrics, posSec + offset, {
      isPlaying: true,
      prevActiveIdx: this.activeIdx,
      centerRatio: 0.38,
    });
  }
}
