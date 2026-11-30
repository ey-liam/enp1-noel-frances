(() => {
  "use strict";

  const STORAGE_MIX_KEY = "enp1_noel_mix_v1";
  const STORAGE_OFFSET_KEY = "enp1_noel_lrc_offset_v1";
  const STORAGE_BANNER_KEY = "enp1_noel_ios_banner_dismissed";

  const state = {
    catalog: null,
    filteredBlock: "all",
    currentIndex: 0,
    audioCtx: null,
    masterGain: null,
    unlocked: false,
    buffers: {},
    gainNodes: {},
    activeSources: [],
    isPlaying: false,
    isLoading: false,
    playGen: 0,
    loadAbort: null,
    loadGen: 0,
    playStartCtxTime: 0,
    playStartOffset: 0,
    pausedOffset: 0,
    isScrubbing: false,
    scrubOffset: 0,
    loopA: null,
    loopB: null,
    lyrics: [],
    activeLyricIdx: -1,
    manualScrollUntil: 0,
    mixBySong: loadJsonStorage(STORAGE_MIX_KEY, {}),
    offsetBySong: loadJsonStorage(STORAGE_OFFSET_KEY, {}),
  };

  // DOM refs
  const el = {
    ambientBg: document.querySelector(".ambient-bg"),
    eventSubtitle: document.getElementById("event-subtitle"),
    iosBanner: document.getElementById("ios-install-banner"),
    btnIosTip: document.getElementById("btn-ios-tip"),
    btnCloseBanner: document.getElementById("btn-close-banner"),
    btnMeta: document.getElementById("btn-meta"),
    btnMetaInline: document.getElementById("btn-meta-inline"),
    tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
    panels: {
      player: document.getElementById("panel-player"),
      lyrics: document.getElementById("panel-lyrics"),
      playlist: document.getElementById("panel-playlist"),
    },
    blockFilters: document.getElementById("block-filters"),
    trackCountBadge: document.getElementById("track-count-badge"),
    playlistContainer: document.getElementById("playlist-container"),
    npCover: document.getElementById("np-cover"),
    npOrderBadge: document.getElementById("np-order-badge"),
    npBlockPill: document.getElementById("np-block-pill"),
    npRolePill: document.getElementById("np-role-pill"),
    npTitle: document.getElementById("np-title"),
    npArtist: document.getElementById("np-artist"),
    npAlbumLine: document.getElementById("np-album-line"),
    npBpm: document.getElementById("np-bpm"),
    npKey: document.getElementById("np-key"),
    audioStatusText: document.getElementById("audio-status-text"),
    audioLoadBar: document.getElementById("audio-load-bar"),
    audioLoadFill: document.getElementById("audio-load-fill"),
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
    btnLoopA: document.getElementById("btn-loop-a"),
    btnLoopB: document.getElementById("btn-loop-b"),
    btnLoopClear: document.getElementById("btn-loop-clear"),
    btnResetMix: document.getElementById("btn-reset-mix"),
    presetChips: document.getElementById("preset-chips"),
    stemChannels: document.getElementById("stem-channels"),
    lyricsSub: document.getElementById("lyrics-sub"),
    lyricsContainer: document.getElementById("lyrics-container"),
    btnLrcMinus: document.getElementById("btn-lrc-minus"),
    btnLrcPlus: document.getElementById("btn-lrc-plus"),
    lrcOffsetVal: document.getElementById("lrc-offset-val"),
    btnSyncFollow: document.getElementById("btn-sync-follow"),
    miniPlayer: document.getElementById("mini-player"),
    miniOpenPlayer: document.getElementById("mini-open-player"),
    miniCover: document.getElementById("mini-cover"),
    miniTitle: document.getElementById("mini-title"),
    miniArtist: document.getElementById("mini-artist"),
    miniPlay: document.getElementById("mini-play"),
    miniIconPlay: document.getElementById("mini-icon-play"),
    miniIconPause: document.getElementById("mini-icon-pause"),
    miniNext: document.getElementById("mini-next"),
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

  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.toast.classList.add("hidden"), 2400);
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function hexToRgb(hex) {
    const clean = (hex || "#ecc162").replace("#", "");
    if (clean.length !== 6) return "236, 193, 98";
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }

  function boostContrastHex(hex) {
    const clean = (hex || "#ecc162").replace("#", "");
    if (clean.length !== 6) return "#ecc162";
    let r = parseInt(clean.slice(0, 2), 16);
    let g = parseInt(clean.slice(2, 4), 16);
    let b = parseInt(clean.slice(4, 6), 16);
    // Perceived luminance (0..255); lift dark reds/blues so text & buttons stay crisp on dark glass
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < 145) {
      const mix = Math.min(0.65, (155 - lum) / 155);
      r = Math.round(r + (255 - r) * mix);
      g = Math.round(g + (255 - g) * mix);
      b = Math.round(b + (255 - b) * mix);
    }
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }

  function currentSong() {
    return state.catalog?.tracks?.[state.currentIndex] || null;
  }

  function getSongMix(song) {
    const saved = state.mixBySong[song.id] || {};
    const mix = {};
    for (const st of song.stems) {
      const def = song.defaultPreset?.[st.key] ?? st.defaultGain ?? 100;
      const cur = saved[st.key];
      mix[st.key] = {
        gainPct: Number.isFinite(cur?.gainPct) ? cur.gainPct : def,
        muted: Boolean(cur?.muted),
        solo: Boolean(cur?.solo),
      };
    }
    return mix;
  }

  function saveSongMix(song, mix) {
    state.mixBySong[song.id] = mix;
    saveJsonStorage(STORAGE_MIX_KEY, state.mixBySong);
  }

  function getEffectiveGain(song, stemKey) {
    const mix = getSongMix(song);
    const anySolo = Object.values(mix).some((m) => m.solo);
    const st = mix[stemKey];
    if (!st) return 1.0;
    if (anySolo) {
      return st.solo ? st.gainPct / 100 : 0;
    }
    return st.muted ? 0 : st.gainPct / 100;
  }

  function ensureAudioContext(fromUserGesture = false) {
    if (fromUserGesture) {
      try {
        if (navigator.audioSession) {
          navigator.audioSession.type = "playback";
        }
      } catch {}
    }

    if (!state.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new Ctx({ sampleRate: 44100 });
      state.masterGain = state.audioCtx.createGain();
      state.masterGain.gain.value = 1.0;
      state.masterGain.connect(state.audioCtx.destination);
    }

    if (fromUserGesture && state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }

    if (fromUserGesture && !state.unlocked) {
      try {
        const buf = state.audioCtx.createBuffer(1, 1, 44100);
        const src = state.audioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(state.audioCtx.destination);
        src.start(0);
        state.unlocked = true;
      } catch {}
    }
    return state.audioCtx;
  }

  function currentPlaybackPosition() {
    const song = currentSong();
    const dur = getSongDuration(song);
    if (state.isScrubbing) return state.scrubOffset;
    if (!state.isPlaying || !state.audioCtx) {
      return Math.min(state.pausedOffset, dur);
    }
    const elapsed = Math.max(0, state.audioCtx.currentTime - state.playStartCtxTime);
    return Math.min(state.playStartOffset + elapsed, dur);
  }

  function getSongDuration(song) {
    if (!song) return 0;
    const bufs = Object.values(state.buffers);
    if (bufs.length > 0) {
      return Math.min(...bufs.map((b) => b.duration));
    }
    return song.duration || 0;
  }

  function stopSourcesOnly() {
    state.playGen += 1;
    for (const src of state.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    state.activeSources = [];
  }

  function startPlayback(fromOffset) {
    const song = currentSong();
    if (!song) return;
    const ctx = ensureAudioContext(true);
    const readyCount = song.stems.filter((s) => state.buffers[s.key]).length;
    if (readyCount !== song.stems.length) return;

    stopSourcesOnly();
    const gen = state.playGen;
    const dur = getSongDuration(song);
    const offset = Math.max(0, Math.min(fromOffset, Math.max(0, dur - 0.05)));
    const when = ctx.currentTime + 0.05;

    state.playStartCtxTime = when;
    state.playStartOffset = offset;
    state.pausedOffset = offset;
    state.isPlaying = true;

    song.stems.forEach((st, idx) => {
      const buf = state.buffers[st.key];
      let gNode = state.gainNodes[st.key];
      if (!gNode) {
        gNode = ctx.createGain();
        gNode.connect(state.masterGain);
        state.gainNodes[st.key] = gNode;
      }
      gNode.gain.setValueAtTime(getEffectiveGain(song, st.key), ctx.currentTime);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gNode);
      if (idx === 0) {
        src.onended = () => {
          if (gen !== state.playGen || !state.isPlaying) return;
          if (state.loopA !== null && state.loopB !== null) {
            startPlayback(state.loopA);
            return;
          }
          if (state.currentIndex < state.catalog.tracks.length - 1) {
            selectSong(state.currentIndex + 1, true);
          } else {
            state.isPlaying = false;
            state.pausedOffset = 0;
            updatePlayIcons();
            updateMediaSessionState();
          }
        };
      }
      src.start(when, offset);
      state.activeSources.push(src);
    });

    updatePlayIcons();
    updateMediaSessionState();
  }

  function pausePlayback() {
    if (!state.isPlaying) return;
    const pos = currentPlaybackPosition();
    stopSourcesOnly();
    state.isPlaying = false;
    state.pausedOffset = pos;
    updatePlayIcons();
    updateMediaSessionState();
  }

  function seekTo(sec, autoPlayIfPaused = false) {
    const song = currentSong();
    if (!song) return;
    const dur = getSongDuration(song);
    const target = Math.max(0, Math.min(sec, Math.max(0, dur - 0.05)));
    state.pausedOffset = target;
    if (state.isPlaying || autoPlayIfPaused) {
      if (Object.keys(state.buffers).length === song.stems.length) {
        startPlayback(target);
      }
    }
    renderTimeline(target);
    updateActiveLyric(target);
  }

  async function selectSong(index, autoPlay = false) {
    if (!state.catalog?.tracks?.length) return;
    index = Math.max(0, Math.min(index, state.catalog.tracks.length - 1));
    state.currentIndex = index;
    const song = currentSong();

    // Abort previous load & clear previous AudioBuffers to free iOS Safari RAM
    if (state.loadAbort) state.loadAbort.abort();
    state.loadAbort = new AbortController();
    const myLoadGen = ++state.loadGen;
    const signal = state.loadAbort.signal;

    stopSourcesOnly();
    state.isPlaying = false;
    state.pausedOffset = 0;
    state.loopA = null;
    state.loopB = null;
    state.buffers = {};
    for (const g of Object.values(state.gainNodes)) {
      try { g.disconnect(); } catch {}
    }
    state.gainNodes = {};

    updatePlayIcons();
    renderNowPlaying(song);
    renderPlaylist();
    renderMixer(song);
    updateLoopUI();
    loadLyricsForSong(song);

    // Prepare audio loading
    state.isLoading = true;
    el.audioLoadBar.classList.remove("hidden");
    el.audioLoadFill.style.width = "4%";
    el.audioStatusText.textContent = `Cargando ${song.stems.length} ${song.stems.length === 1 ? "pista" : "pistas"} sincronizadas...`;

    const ctx = ensureAudioContext(autoPlay);
    let completed = 0;

    try {
      const decodedPairs = await Promise.all(
        song.stems.map(async (st) => {
          const resp = await fetch(`./${st.src}`, { signal });
          if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar ${st.src}`);
          const arrBuf = await resp.arrayBuffer();
          if (signal.aborted || myLoadGen !== state.loadGen) return null;
          const audioBuf = await decodeAudioCompat(ctx, arrBuf);
          completed += 1;
          if (myLoadGen === state.loadGen) {
            const pct = Math.round((completed / song.stems.length) * 100);
            el.audioLoadFill.style.width = `${pct}%`;
          }
          return [st.key, audioBuf];
        })
      );

      if (signal.aborted || myLoadGen !== state.loadGen) return;

      for (const pair of decodedPairs) {
        if (pair) state.buffers[pair[0]] = pair[1];
      }
      state.isLoading = false;
      el.audioLoadBar.classList.add("hidden");
      const dur = getSongDuration(song);
      el.timeTotal.textContent = fmtTime(dur);
      el.audioStatusText.textContent = `${song.stems.length} ${song.stems.length === 1 ? "pista lista" : "pistas sincronizadas"} · 0 ms desfase`;

      updateMediaSessionMetadata(song);
      if (autoPlay) {
        startPlayback(0);
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      state.isLoading = false;
      el.audioLoadBar.classList.add("hidden");
      el.audioStatusText.textContent = "Error al cargar el audio. Toca Play para reintentar.";
      console.error(err);
    }
  }

  function decodeAudioCompat(ctx, arrayBuffer) {
    return new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (p && typeof p.then === "function") {
        p.then(resolve).catch(reject);
      }
    });
  }

  async function loadLyricsForSong(song) {
    state.lyrics = [];
    state.activeLyricIdx = -1;
    const offset = state.offsetBySong[song.id] || 0;
    el.lrcOffsetVal.textContent = `${offset >= 0 ? "+" : ""}${offset.toFixed(1)}s`;

    if (!song.lrc) {
      el.lyricsSub.textContent = "Sin letra vocal";
      el.lyricsContainer.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(song.title)}</strong></p>
          <p>${escapeHtml(song.role)} — sin letra vocal sincronizada. Puedes controlar el instrumental desde el mezclador.</p>
        </div>`;
      return;
    }

    el.lyricsSub.textContent = "Toca cualquier verso para saltar";
    el.lyricsContainer.innerHTML = `<div class="lyrics-empty">Cargando letra sincronizada...</div>`;

    try {
      const resp = await fetch(`./${song.lrc}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      if (currentSong()?.id !== song.id) return;
      state.lyrics = parseLrc(text);
      renderLyricsList();
    } catch (err) {
      console.error(err);
      el.lyricsContainer.innerHTML = `<div class="lyrics-empty">No se pudo cargar la letra (${escapeHtml(song.lrc)}).</div>`;
    }
  }

  function parseLrc(raw) {
    const out = [];
    const tagRe = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const line of raw.split(/\r?\n/)) {
      const matches = [...line.matchAll(tagRe)];
      if (!matches.length) continue;
      const text = line.replace(tagRe, "").trim();
      for (const m of matches) {
        const mins = parseInt(m[1], 10);
        const secs = parseInt(m[2], 10);
        const fracRaw = m[3] || "0";
        const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
        out.push({ time: mins * 60 + secs + frac, text });
      }
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  function renderLyricsList() {
    if (!state.lyrics.length) {
      el.lyricsContainer.innerHTML = `<div class="lyrics-empty">No hay líneas sincronizadas disponibles.</div>`;
      return;
    }
    const frag = document.createDocumentFragment();
    state.lyrics.forEach((item, idx) => {
      if (!item.text) {
        const div = document.createElement("div");
        div.className = "lyric-pause";
        div.dataset.idx = String(idx);
        div.textContent = "· · ·";
        frag.appendChild(div);
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "lyric-line";
        btn.dataset.idx = String(idx);
        btn.textContent = item.text;
        btn.addEventListener("click", () => {
          ensureAudioContext(true);
          const song = currentSong();
          const offset = song ? (state.offsetBySong[song.id] || 0) : 0;
          const target = Math.max(0, item.time - offset);
          seekTo(target, true);
        });
        frag.appendChild(btn);
      }
    });
    el.lyricsContainer.innerHTML = "";
    el.lyricsContainer.appendChild(frag);
    updateActiveLyric(currentPlaybackPosition(), true);
  }

  function updateActiveLyric(posSec, forceScroll = false) {
    if (!state.lyrics.length) return;
    const song = currentSong();
    const offset = song ? (state.offsetBySong[song.id] || 0) : 0;
    const adj = posSec + offset;

    let idx = -1;
    for (let i = 0; i < state.lyrics.length; i++) {
      if (state.lyrics[i].time <= adj + 0.08) idx = i;
      else break;
    }
    if (idx === state.activeLyricIdx && !forceScroll) return;

    state.activeLyricIdx = idx;
    const nodes = el.lyricsContainer.children;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isLine = node.classList.contains("lyric-line");
      if (!isLine) continue;
      node.classList.toggle("active", i === idx);
      node.classList.toggle("past", i < idx);
    }

    if (idx >= 0 && nodes[idx] && (forceScroll || Date.now() > state.manualScrollUntil)) {
      const targetNode = nodes[idx];
      const container = el.lyricsContainer;
      const top = targetNode.offsetTop - container.clientHeight * 0.36;
      container.scrollTo({ top: Math.max(0, top), behavior: forceScroll ? "auto" : "smooth" });
    }
  }

  function renderNowPlaying(song) {
    const brightAccent = boostContrastHex(song.accent);
    const rgb = hexToRgb(brightAccent);
    document.documentElement.style.setProperty("--accent", brightAccent);
    document.documentElement.style.setProperty("--accent-rgb", rgb);

    el.npCover.src = `./${song.cover}`;
    el.npOrderBadge.textContent = `#${song.order}`;
    el.npBlockPill.textContent = `Bloque ${song.block}`;
    el.npRolePill.textContent = song.role;
    el.npTitle.textContent = song.title;
    el.npArtist.textContent = song.artist || "—";
    el.npAlbumLine.textContent = [song.album, song.year].filter(Boolean).join(" · ");
    el.npBpm.textContent = `${song.bpm} BPM`;
    el.npKey.textContent = song.key;
    el.timeCurrent.textContent = "0:00";
    el.timeTotal.textContent = fmtTime(song.duration);
    el.seekFill.style.width = "0%";
    el.seekThumb.style.left = "0%";

    el.miniCover.src = `./${song.cover}`;
    el.miniTitle.textContent = song.title;
    el.miniArtist.textContent = song.artist || song.role;
  }

  function renderPlaylist() {
    if (!state.catalog) return;
    const tracks = state.catalog.tracks.filter(
      (t) => state.filteredBlock === "all" || String(t.block) === state.filteredBlock
    );
    el.trackCountBadge.textContent = `${tracks.length} ${tracks.length === 1 ? "tema" : "temas"}`;

    const grouped = new Map();
    for (const t of tracks) {
      if (!grouped.has(t.blockTitle)) grouped.set(t.blockTitle, []);
      grouped.get(t.blockTitle).push(t);
    }

    const frag = document.createDocumentFragment();
    for (const [bTitle, items] of grouped.entries()) {
      const group = document.createElement("div");
      const hdr = document.createElement("div");
      hdr.className = "block-group-title";
      hdr.textContent = bTitle;
      group.appendChild(hdr);

      for (const t of items) {
        const globalIdx = state.catalog.tracks.findIndex((x) => x.id === t.id);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `track-row${globalIdx === state.currentIndex ? " active" : ""}`;
        btn.innerHTML = `
          <img class="track-thumb" src="./${escapeHtml(t.cover)}" alt="" loading="lazy" />
          <div class="track-info">
            <div class="track-title-line">
              <span class="track-num">#${t.order}</span>
              <span class="track-name">${escapeHtml(t.title)}</span>
            </div>
            <div class="track-sub">${escapeHtml(t.artist)} · ${escapeHtml(t.role)}</div>
          </div>
          <div class="track-right">
            <span class="track-dur">${fmtTime(t.duration)}</span>
            <span class="stem-dots">${t.stems.length} ${t.stems.length === 1 ? "pista" : "pistas"}</span>
          </div>
        `;
        btn.addEventListener("click", () => {
          ensureAudioContext(true);
          selectSong(globalIdx, true);
          if (window.innerWidth <= 880) switchTab("player");
        });
        group.appendChild(btn);
      }
      frag.appendChild(group);
    }
    el.playlistContainer.innerHTML = "";
    el.playlistContainer.appendChild(frag);
  }

  function getPresetsForSong(song) {
    const keys = song.stems.map((s) => s.key);
    const hasBack = keys.includes("back");
    const hasLead = keys.includes("lead");

    if (keys.length === 1) {
      return [
        { id: "ensayo", label: "Orquesta 100%", gains: { inst: 100 } },
        { id: "boost", label: "Refuerzo 125%", gains: { inst: 125 } },
      ];
    }

    const presets = [{ id: "ensayo", label: "Ensayo (Rec.)", gains: { ...song.defaultPreset } }];
    if (hasBack && hasLead) {
      presets.push({ id: "inst", label: "Solo INST", gains: { inst: 100, back: 0, lead: 0 } });
      presets.push({ id: "nobacklead", label: "INST + Back", gains: { inst: 100, back: 75, lead: 0 } });
      presets.push({ id: "vocals", label: "Back + Lead", gains: { inst: 0, back: 75, lead: 100 } });
      presets.push({ id: "onlyback", label: "Solo Back", gains: { inst: 0, back: 100, lead: 0 } });
      presets.push({ id: "orig", label: "Original 100%", gains: { inst: 100, back: 100, lead: 100 } });
    } else {
      presets.push({ id: "inst", label: "Solo INST", gains: { inst: 100, lead: 0 } });
      presets.push({ id: "vocals", label: "Solo Voz", gains: { inst: 0, lead: 100 } });
      presets.push({ id: "orig", label: "Original 100%", gains: { inst: 100, lead: 100 } });
    }
    return presets;
  }

  function renderMixer(song) {
    const mix = getSongMix(song);
    const presets = getPresetsForSong(song);

    // Preset chips
    el.presetChips.innerHTML = "";
    presets.forEach((pr) => {
      const isMatch = song.stems.every(
        (st) => !mix[st.key].muted && !mix[st.key].solo && mix[st.key].gainPct === (pr.gains[st.key] ?? 100)
      );
      const b = document.createElement("button");
      b.type = "button";
      b.className = `preset-btn${isMatch ? " active" : ""}`;
      b.textContent = pr.label;
      b.addEventListener("click", () => {
        const nextMix = {};
        for (const st of song.stems) {
          nextMix[st.key] = {
            gainPct: pr.gains[st.key] ?? 100,
            muted: false,
            solo: false,
          };
        }
        saveSongMix(song, nextMix);
        applyAllStemGains(song);
        renderMixer(song);
        showToast(`Mezcla: ${pr.label}`);
      });
      el.presetChips.appendChild(b);
    });

    // Stem channels
    el.stemChannels.innerHTML = "";
    song.stems.forEach((st) => {
      const m = mix[st.key];
      const card = document.createElement("div");
      card.className = "stem-card";
      card.innerHTML = `
        <div class="stem-top">
          <div class="stem-label-wrap">
            <span class="stem-dot ${escapeHtml(st.key)}"></span>
            <span class="stem-name">${escapeHtml(st.label)}</span>
          </div>
          <div class="stem-controls">
            <span class="stem-pct">${m.gainPct}%</span>
            <button type="button" class="ms-btn mute${m.muted ? " on" : ""}" title="Silenciar pista" aria-label="Silenciar ${escapeHtml(st.label)}">M</button>
            <button type="button" class="ms-btn solo${m.solo ? " on" : ""}" title="Escuchar solo esta pista" aria-label="Solo ${escapeHtml(st.label)}">S</button>
          </div>
        </div>
        <input class="stem-slider" type="range" min="0" max="150" step="1" value="${m.gainPct}" aria-label="Volumen ${escapeHtml(st.label)}" />
      `;

      const pctLabel = card.querySelector(".stem-pct");
      const btnM = card.querySelector(".ms-btn.mute");
      const btnS = card.querySelector(".ms-btn.solo");
      const slider = card.querySelector(".stem-slider");

      slider.addEventListener("input", () => {
        const cur = getSongMix(song);
        cur[st.key].gainPct = parseInt(slider.value, 10);
        if (cur[st.key].gainPct > 0 && cur[st.key].muted) cur[st.key].muted = false;
        saveSongMix(song, cur);
        pctLabel.textContent = `${slider.value}%`;
        btnM.classList.toggle("on", cur[st.key].muted);
        applyAllStemGains(song);
        refreshPresetHighlights(song);
      });

      btnM.addEventListener("click", () => {
        const cur = getSongMix(song);
        cur[st.key].muted = !cur[st.key].muted;
        if (cur[st.key].muted) cur[st.key].solo = false;
        saveSongMix(song, cur);
        applyAllStemGains(song);
        renderMixer(song);
      });

      btnS.addEventListener("click", () => {
        const cur = getSongMix(song);
        cur[st.key].solo = !cur[st.key].solo;
        if (cur[st.key].solo) cur[st.key].muted = false;
        saveSongMix(song, cur);
        applyAllStemGains(song);
        renderMixer(song);
      });

      el.stemChannels.appendChild(card);
    });
  }

  function refreshPresetHighlights(song) {
    const mix = getSongMix(song);
    const presets = getPresetsForSong(song);
    const btns = el.presetChips.querySelectorAll(".preset-btn");
    presets.forEach((pr, idx) => {
      const match = song.stems.every(
        (st) => !mix[st.key].muted && !mix[st.key].solo && mix[st.key].gainPct === (pr.gains[st.key] ?? 100)
      );
      if (btns[idx]) btns[idx].classList.toggle("active", match);
    });
  }

  function applyAllStemGains(song) {
    if (!state.audioCtx) return;
    const now = state.audioCtx.currentTime;
    for (const st of song.stems) {
      const node = state.gainNodes[st.key];
      if (node) {
        node.gain.setTargetAtTime(getEffectiveGain(song, st.key), now, 0.015);
      }
    }
  }

  function updatePlayIcons() {
    el.iconPlay.classList.toggle("hidden", state.isPlaying);
    el.iconPause.classList.toggle("hidden", !state.isPlaying);
    el.miniIconPlay.classList.toggle("hidden", state.isPlaying);
    el.miniIconPause.classList.toggle("hidden", !state.isPlaying);
  }

  function renderTimeline(pos) {
    const dur = getSongDuration(currentSong());
    const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
    el.timeCurrent.textContent = fmtTime(pos);
    el.seekFill.style.width = `${pct}%`;
    el.seekThumb.style.left = `${pct}%`;
    el.seekTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
  }

  function updateLoopUI() {
    const dur = getSongDuration(currentSong());
    const hasA = state.loopA !== null;
    const hasB = state.loopB !== null;
    el.btnLoopA.textContent = hasA ? `A: ${fmtTime(state.loopA)}` : "Marcar A";
    el.btnLoopB.textContent = hasB ? `B: ${fmtTime(state.loopB)}` : "Marcar B";
    el.btnLoopA.classList.toggle("active", hasA);
    el.btnLoopB.classList.toggle("active", hasB);
    el.btnLoopClear.classList.toggle("hidden", !hasA && !hasB);

    if (hasA && hasB && dur > 0) {
      const left = (state.loopA / dur) * 100;
      const width = ((state.loopB - state.loopA) / dur) * 100;
      el.seekLoopRange.style.left = `${left}%`;
      el.seekLoopRange.style.width = `${width}%`;
      el.seekLoopRange.classList.remove("hidden");
      el.loopStatus.textContent = `Bucle ${fmtTime(state.loopA)}–${fmtTime(state.loopB)}`;
      el.loopStatus.classList.remove("hidden");
    } else {
      el.seekLoopRange.classList.add("hidden");
      el.loopStatus.classList.add("hidden");
    }
  }

  function openMetadataModal() {
    const song = currentSong();
    if (!song) return;

    el.modalCover.src = `./${song.cover}`;
    el.modalBlock.textContent = song.blockTitle;
    el.modalSongTitle.textContent = song.title;
    el.modalSongArtist.textContent = song.artist || "—";
    el.modalSongRole.textContent = `Rol en el evento: ${song.role}`;

    const rows = [
      ["Álbum", song.album || "—", false],
      ["Fecha / Año", song.date || song.year || "—", false],
      ["Tempo", `${song.bpm} BPM`, false],
      ["Tonalidad", song.key || "—", false],
      ["Duración", fmtTime(song.duration), false],
      ["Fuente Original", song.sourceFormat || "FLAC Lossless", false],
      ["Sello Discográfico", song.label || "—", true],
      ["Copyright", song.copyright || "—", true],
    ];

    el.modalMetaGrid.innerHTML = rows
      .map(
        ([k, v, wide]) => `
        <div class="meta-item${wide ? " wide" : ""}">
          <dt>${escapeHtml(k)}</dt>
          <dd>${escapeHtml(v)}</dd>
        </div>`
      )
      .join("");

    if (song.credits && song.credits.length > 0) {
      el.modalCreditsWrap.classList.remove("hidden");
      el.modalCreditsGrid.innerHTML = song.credits
        .map(
          (c) => `
          <div class="meta-item">
            <dt>${escapeHtml(c.role)}</dt>
            <dd>${escapeHtml(c.name)}</dd>
          </div>`
        )
        .join("");
    } else {
      el.modalCreditsWrap.classList.add("hidden");
      el.modalCreditsGrid.innerHTML = "";
    }

    el.metaModal.classList.remove("hidden");
  }

  function closeMetadataModal() {
    el.metaModal.classList.add("hidden");
  }

  function switchTab(tabName) {
    el.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    Object.entries(el.panels).forEach(([k, p]) => p.classList.toggle("active-tab", k === tabName));
    const showMini = tabName !== "player";
    el.miniPlayer.classList.toggle("visible-on-mobile", showMini);
    el.miniPlayer.classList.toggle("hidden", !showMini);
  }

  function updateMediaSessionMetadata(song) {
    if (!("mediaSession" in navigator) || !song) return;
    try {
      const absCover = new URL(`./${song.cover}`, window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: `${song.album} · Noël ENP 1`,
        artwork: [{ src: absCover, sizes: "600x600", type: "image/jpeg" }],
      });
      navigator.mediaSession.setActionHandler("play", () => handlePlayToggle());
      navigator.mediaSession.setActionHandler("pause", () => pausePlayback());
      navigator.mediaSession.setActionHandler("previoustrack", () => goPrev());
      navigator.mediaSession.setActionHandler("nexttrack", () => goNext());
      navigator.mediaSession.setActionHandler("seekbackward", () => seekTo(currentPlaybackPosition() - 10));
      navigator.mediaSession.setActionHandler("seekforward", () => seekTo(currentPlaybackPosition() + 10));
    } catch {}
  }

  function updateMediaSessionState() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
    } catch {}
  }

  function handlePlayToggle() {
    const song = currentSong();
    if (!song) return;
    ensureAudioContext(true);
    if (state.isLoading) {
      showToast("Terminando de cargar las pistas...");
      return;
    }
    if (Object.keys(state.buffers).length !== song.stems.length) {
      selectSong(state.currentIndex, true);
      return;
    }
    if (state.isPlaying) {
      pausePlayback();
    } else {
      startPlayback(state.pausedOffset);
    }
  }

  function goPrev() {
    ensureAudioContext(true);
    if (currentPlaybackPosition() > 4) {
      seekTo(0, state.isPlaying);
      return;
    }
    const nextIdx = (state.currentIndex - 1 + state.catalog.tracks.length) % state.catalog.tracks.length;
    selectSong(nextIdx, state.isPlaying);
  }

  function goNext() {
    ensureAudioContext(true);
    const nextIdx = (state.currentIndex + 1) % state.catalog.tracks.length;
    selectSong(nextIdx, state.isPlaying);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setupScrubber() {
    const calcFromEvent = (e) => {
      const rect = el.seekTrack.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const ratio = rect.width > 0 ? x / rect.width : 0;
      return ratio * getSongDuration(currentSong());
    };

    el.seekTrack.addEventListener("pointerdown", (e) => {
      if (!currentSong()) return;
      ensureAudioContext(true);
      el.seekTrack.setPointerCapture(e.pointerId);
      state.isScrubbing = true;
      state.scrubOffset = calcFromEvent(e);
      renderTimeline(state.scrubOffset);
      updateActiveLyric(state.scrubOffset);
    });

    el.seekTrack.addEventListener("pointermove", (e) => {
      if (!state.isScrubbing) return;
      state.scrubOffset = calcFromEvent(e);
      renderTimeline(state.scrubOffset);
      updateActiveLyric(state.scrubOffset);
    });

    const finishScrub = (e) => {
      if (!state.isScrubbing) return;
      state.isScrubbing = false;
      try { el.seekTrack.releasePointerCapture(e.pointerId); } catch {}
      seekTo(state.scrubOffset, false);
    };
    el.seekTrack.addEventListener("pointerup", finishScrub);
    el.seekTrack.addEventListener("pointercancel", finishScrub);
  }

  function tickLoop() {
    if (state.isPlaying && !state.isScrubbing) {
      const pos = currentPlaybackPosition();
      if (state.loopA !== null && state.loopB !== null && state.loopB > state.loopA + 0.25 && pos >= state.loopB) {
        seekTo(state.loopA, true);
      } else {
        renderTimeline(pos);
        updateActiveLyric(pos);
      }
    }
    requestAnimationFrame(tickLoop);
  }

  function wireEvents() {
    el.tabBtns.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    el.miniOpenPlayer.addEventListener("click", () => switchTab("player"));
    el.miniPlay.addEventListener("click", handlePlayToggle);
    el.miniNext.addEventListener("click", goNext);

    el.btnPlay.addEventListener("click", handlePlayToggle);
    el.btnPrev.addEventListener("click", goPrev);
    el.btnNext.addEventListener("click", goNext);
    el.btnBack10.addEventListener("click", () => {
      ensureAudioContext(true);
      seekTo(currentPlaybackPosition() - 10, false);
    });
    el.btnFwd10.addEventListener("click", () => {
      ensureAudioContext(true);
      seekTo(currentPlaybackPosition() + 10, false);
    });

    el.btnLoopA.addEventListener("click", () => {
      const pos = currentPlaybackPosition();
      state.loopA = pos;
      if (state.loopB !== null && state.loopB <= state.loopA + 0.3) state.loopB = null;
      updateLoopUI();
      showToast(`Punto A marcado en ${fmtTime(pos)}`);
    });

    el.btnLoopB.addEventListener("click", () => {
      const pos = currentPlaybackPosition();
      if (state.loopA === null) {
        state.loopA = Math.max(0, pos - 6);
      }
      if (pos <= state.loopA + 0.3) {
        showToast("El punto B debe ir después del punto A");
        return;
      }
      state.loopB = pos;
      updateLoopUI();
      showToast(`Bucle activo: ${fmtTime(state.loopA)} – ${fmtTime(state.loopB)}`);
    });

    el.btnLoopClear.addEventListener("click", () => {
      state.loopA = null;
      state.loopB = null;
      updateLoopUI();
      showToast("Bucle desactivado");
    });

    el.btnResetMix.addEventListener("click", () => {
      const song = currentSong();
      if (!song) return;
      delete state.mixBySong[song.id];
      saveJsonStorage(STORAGE_MIX_KEY, state.mixBySong);
      applyAllStemGains(song);
      renderMixer(song);
      showToast("Mezcla restablecida al preset de ensayo");
    });

    el.blockFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      state.filteredBlock = chip.dataset.block;
      el.blockFilters.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderPlaylist();
    });

    el.lyricsContainer.addEventListener("scroll", () => {
      state.manualScrollUntil = Date.now() + 4000;
      el.btnSyncFollow.classList.remove("hidden");
    }, { passive: true });

    el.btnSyncFollow.addEventListener("click", () => {
      state.manualScrollUntil = 0;
      el.btnSyncFollow.classList.add("hidden");
      updateActiveLyric(currentPlaybackPosition(), true);
    });

    const changeLrcOffset = (delta) => {
      const song = currentSong();
      if (!song) return;
      const cur = state.offsetBySong[song.id] || 0;
      const next = Math.round((cur + delta) * 10) / 10;
      state.offsetBySong[song.id] = next;
      saveJsonStorage(STORAGE_OFFSET_KEY, state.offsetBySong);
      el.lrcOffsetVal.textContent = `${next >= 0 ? "+" : ""}${next.toFixed(1)}s`;
      updateActiveLyric(currentPlaybackPosition(), true);
    };
    el.btnLrcMinus.addEventListener("click", () => changeLrcOffset(-0.5));
    el.btnLrcPlus.addEventListener("click", () => changeLrcOffset(0.5));

    el.btnMeta.addEventListener("click", openMetadataModal);
    el.btnMetaInline.addEventListener("click", openMetadataModal);
    el.btnCloseMeta.addEventListener("click", closeMetadataModal);
    el.metaModal.addEventListener("click", (e) => {
      if (e.target === el.metaModal) closeMetadataModal();
    });

    // iOS tip banner
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const dismissed = localStorage.getItem(STORAGE_BANNER_KEY) === "1";
    if (!isStandalone && !dismissed && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      el.iosBanner.classList.remove("hidden");
    }
    el.btnIosTip.addEventListener("click", () => {
      el.iosBanner.classList.toggle("hidden");
    });
    el.btnCloseBanner.addEventListener("click", () => {
      el.iosBanner.classList.add("hidden");
      try { localStorage.setItem(STORAGE_BANNER_KEY, "1"); } catch {}
    });

    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.code === "Space") {
        e.preventDefault();
        handlePlayToggle();
      } else if (e.code === "ArrowLeft") {
        seekTo(currentPlaybackPosition() - 5, false);
      } else if (e.code === "ArrowRight") {
        seekTo(currentPlaybackPosition() + 5, false);
      }
    });

    setupScrubber();
  }

  async function init() {
    wireEvents();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    try {
      const resp = await fetch("./data/catalog.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.catalog = await resp.json();
      if (state.catalog.eventDate) {
        el.eventSubtitle.textContent = `${state.catalog.eventDate} · Ensayos multipista`;
      }
      renderPlaylist();
      await selectSong(0, false);
      requestAnimationFrame(tickLoop);
    } catch (err) {
      console.error(err);
      el.audioStatusText.textContent = "Error al cargar catalog.json. Abre la app desde HTTPS o servidor local.";
    }
  }

  init();
})();
