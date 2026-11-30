(() => {
  "use strict";

  const STORAGE_MIX_KEY = "enp1_noel_mix_v2";
  const STORAGE_OFFSET_KEY = "enp1_noel_lrc_offset_v1";
  const STORAGE_BANNER_KEY = "enp1_noel_ios_banner_dismissed";
  const STORAGE_PHONETICS_KEY = "enp1_noel_phonetics_v1";
  const STORAGE_SNOW_KEY = "enp1_noel_snow_v1";

  const state = {
    catalog: null,
    phonetics: {},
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
    showPhonetics: loadSimpleStorage(STORAGE_PHONETICS_KEY) === "1",
    snowEnabled: loadSimpleStorage(STORAGE_SNOW_KEY) !== "0",
    mixBySong: loadJsonStorage(STORAGE_MIX_KEY, {}),
    offsetBySong: loadJsonStorage(STORAGE_OFFSET_KEY, {}),
  };

  function loadSimpleStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  // DOM refs
  const el = {
    ambientBg: document.querySelector(".ambient-bg"),
    snowCanvas: document.getElementById("snow-canvas"),
    eventSubtitle: document.getElementById("event-subtitle"),
    iosBanner: document.getElementById("ios-install-banner"),
    btnSnow: document.getElementById("btn-snow"),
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
    btnPhonetics: document.getElementById("btn-phonetics"),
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
      const cur = saved[st.key];
      mix[st.key] = {
        gainPct: Number.isFinite(cur?.gainPct) ? Math.max(0, Math.min(100, cur.gainPct)) : 100,
        enabled: typeof cur?.enabled === "boolean" ? cur.enabled : true,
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
    const st = mix[stemKey];
    if (!st) return 1.0;
    return st.enabled ? st.gainPct / 100 : 0;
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

    // Prepare audio loading (parallel streaming download + decode + next-track cache prefetch)
    state.isLoading = true;
    el.audioLoadBar.classList.remove("hidden");
    el.audioLoadFill.style.width = "4%";
    el.audioStatusText.textContent = `Cargando ${song.stems.length} ${song.stems.length === 1 ? "pista" : "pistas"} sincronizadas...`;

    const ctx = ensureAudioContext(autoPlay);
    const stemProgress = new Array(song.stems.length).fill(0);
    const updateAggregateProgress = () => {
      if (myLoadGen !== state.loadGen) return;
      const avg = stemProgress.reduce((a, b) => a + b, 0) / song.stems.length;
      const pct = Math.max(4, Math.min(100, Math.round(avg * 100)));
      el.audioLoadFill.style.width = `${pct}%`;
    };

    try {
      const decodedPairs = await Promise.all(
        song.stems.map(async (st, idx) => {
          const arrBuf = await fetchArrayBufferWithProgress(`./${st.src}`, signal, (frac) => {
            stemProgress[idx] = frac * 0.8;
            updateAggregateProgress();
          });
          if (signal.aborted || myLoadGen !== state.loadGen) return null;
          const audioBuf = await decodeAudioCompat(ctx, arrBuf);
          stemProgress[idx] = 1.0;
          updateAggregateProgress();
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
      prefetchNextTrack(index);
      if (autoPlay) {
        startPlayback(0);
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      state.isLoading = false;
      el.audioLoadBar.classList.add("hidden");
      if (!navigator.onLine) {
        el.audioStatusText.textContent = "Sin conexión · Modo lectura de letra y fonética disponible";
      } else {
        el.audioStatusText.textContent = "Audio no disponible ahora · Puedes seguir leyendo la letra";
        console.error(err);
      }
    }
  }

  async function fetchArrayBufferWithProgress(url, signal, onProgress) {
    const resp = await fetch(url, { signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar ${url}`);
    const total = parseInt(resp.headers.get("Content-Length") || "0", 10);
    if (!resp.body || !resp.body.getReader || !total) {
      const ab = await resp.arrayBuffer();
      onProgress(1);
      return ab;
    }
    const reader = resp.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress(Math.min(1, loaded / total));
    }
    const out = new Uint8Array(loaded);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }
    return out.buffer;
  }

  function prefetchNextTrack(currentIdx) {
    try {
      if (!navigator.onLine || navigator.connection?.saveData) return;
      const tracks = state.catalog?.tracks;
      if (!tracks || tracks.length < 2) return;
      const next = tracks[(currentIdx + 1) % tracks.length];
      setTimeout(() => {
        if (currentSong()?.id !== tracks[currentIdx]?.id) return;
        next.stems.forEach((st) => {
          fetch(`./${st.src}`).catch(() => {});
        });
      }, 600);
    } catch {}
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
    state.manualScrollUntil = 0;
    el.btnSyncFollow.classList.add("hidden");
    const offset = state.offsetBySong[song.id] || 0;
    el.lrcOffsetVal.textContent = `${offset >= 0 ? "+" : ""}${offset.toFixed(1)}s`;

    const hasPhon = Boolean(song.hasPhonetics || (state.phonetics && state.phonetics[song.id]));
    el.btnPhonetics.classList.toggle("hidden", !hasPhon);
    el.btnPhonetics.setAttribute("aria-pressed", state.showPhonetics ? "true" : "false");

    if (!song.lrc) {
      el.lyricsSub.textContent = "Sin letra vocal";
      el.lyricsContainer.classList.add("reading-mode");
      el.lyricsContainer.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(song.title)}</strong></p>
          <p>${escapeHtml(song.role)} — sin letra vocal sincronizada. Puedes controlar el instrumental desde el mezclador.</p>
        </div>`;
      return;
    }

    el.lyricsSub.textContent = "Toca un verso para ir al instante · Lectura offline lista";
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
    const song = currentSong();
    const phonMap = song && state.showPhonetics ? state.phonetics?.[song.id] || null : null;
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
        const origSpan = document.createElement("span");
        origSpan.className = "lyric-orig";
        origSpan.textContent = item.text;
        btn.appendChild(origSpan);

        const phonText = phonMap ? phonMap[item.text] : null;
        if (phonText) {
          const phonSpan = document.createElement("span");
          phonSpan.className = "lyric-phonetic";
          phonSpan.textContent = phonText;
          btn.appendChild(phonSpan);
        }

        btn.addEventListener("click", () => {
          ensureAudioContext(true);
          const curSong = currentSong();
          const offset = curSong ? (state.offsetBySong[curSong.id] || 0) : 0;
          const target = Math.max(0, item.time - offset);
          state.manualScrollUntil = 0;
          el.btnSyncFollow.classList.add("hidden");
          if (curSong && Object.keys(state.buffers).length === curSong.stems.length) {
            seekTo(target, true);
          } else {
            state.pausedOffset = target;
            renderTimeline(target);
            updateActiveLyric(target, true);
          }
        });
        frag.appendChild(btn);
      }
    });
    el.lyricsContainer.innerHTML = "";
    el.lyricsContainer.appendChild(frag);
    state.activeLyricIdx = -1;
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

    const isReading = !state.isPlaying && idx < 0;
    el.lyricsContainer.classList.toggle("reading-mode", isReading);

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
      if (container.clientHeight > 0) {
        const cRect = container.getBoundingClientRect();
        const tRect = targetNode.getBoundingClientRect();
        const delta = (tRect.top - cRect.top) - (container.clientHeight * 0.38) + (tRect.height * 0.5);
        const dest = Math.max(0, container.scrollTop + delta);
        container.scrollTo({ top: dest, behavior: forceScroll ? "auto" : "smooth" });
      }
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
        const isCurrent = globalIdx === state.currentIndex;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `track-row${isCurrent ? " active" : ""}`;
        btn.innerHTML = `
          <img class="track-thumb" src="./${escapeHtml(t.cover)}" alt="" loading="lazy" />
          <div class="track-info">
            <div class="track-title-line">
              <span class="track-num">#${t.order}</span>
              <span class="track-name">${escapeHtml(t.title)}</span>
              ${isCurrent && state.isPlaying ? '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>' : ""}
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
          selectSong(globalIdx, navigator.onLine);
          if (window.innerWidth <= 880) switchTab(navigator.onLine ? "player" : "lyrics");
        });
        group.appendChild(btn);
      }
      frag.appendChild(group);
    }
    el.playlistContainer.innerHTML = "";
    el.playlistContainer.appendChild(frag);
  }

  function toggleStemEnabled(song, stemKey) {
    const cur = getSongMix(song);
    const nextEnabled = !cur[stemKey].enabled;
    cur[stemKey].enabled = nextEnabled;
    if (nextEnabled && cur[stemKey].gainPct === 0) {
      cur[stemKey].gainPct = 100;
    }
    saveSongMix(song, cur);
    applyAllStemGains(song);
    renderMixer(song);
  }

  function renderMixer(song) {
    const mix = getSongMix(song);

    // 1-to-3 direct ON/OFF toggle buttons (Instrumental, Voces de Fondo, Voz Principal)
    el.presetChips.innerHTML = "";
    song.stems.forEach((st) => {
      const m = mix[st.key];
      const isOn = m.enabled && m.gainPct > 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.stem = st.key;
      btn.className = `stem-toggle-btn ${st.key} ${isOn ? "is-on" : "is-off"}`;
      btn.setAttribute("aria-pressed", isOn ? "true" : "false");
      btn.innerHTML = `
        <span class="stem-toggle-top">
          <span class="stem-dot ${escapeHtml(st.key)}"></span>
          <span class="stem-toggle-badge">${isOn ? "ON" : "OFF"}</span>
        </span>
        <span class="stem-toggle-label">${escapeHtml(st.label)}</span>
      `;
      btn.addEventListener("click", () => toggleStemEnabled(song, st.key));
      el.presetChips.appendChild(btn);
    });

    // Individual manual volume sliders (0% - 100%, starting at 100%)
    el.stemChannels.innerHTML = "";
    song.stems.forEach((st) => {
      const m = mix[st.key];
      const isOn = m.enabled && m.gainPct > 0;
      const card = document.createElement("div");
      card.className = `stem-card${isOn ? "" : " is-off"}`;
      card.innerHTML = `
        <div class="stem-top">
          <div class="stem-label-wrap">
            <span class="stem-dot ${escapeHtml(st.key)}"></span>
            <span class="stem-name">${escapeHtml(st.label)}</span>
          </div>
          <div class="stem-controls">
            <span class="stem-pct">${m.gainPct}%</span>
            <button type="button" class="stem-state-pill${isOn ? "" : " off"}" aria-label="Activar o desactivar ${escapeHtml(st.label)}">${isOn ? "Activa" : "Apagada"}</button>
          </div>
        </div>
        <input class="stem-slider" type="range" min="0" max="100" step="1" value="${m.gainPct}" aria-label="Volumen ${escapeHtml(st.label)}" />
      `;

      const pctLabel = card.querySelector(".stem-pct");
      const statePill = card.querySelector(".stem-state-pill");
      const slider = card.querySelector(".stem-slider");
      const toggleBtn = el.presetChips.querySelector(`.stem-toggle-btn[data-stem="${st.key}"]`);

      slider.addEventListener("input", () => {
        const val = parseInt(slider.value, 10);
        const cur = getSongMix(song);
        cur[st.key].gainPct = val;
        cur[st.key].enabled = val > 0;
        saveSongMix(song, cur);

        const activeNow = cur[st.key].enabled && val > 0;
        pctLabel.textContent = `${val}%`;
        card.classList.toggle("is-off", !activeNow);
        statePill.classList.toggle("off", !activeNow);
        statePill.textContent = activeNow ? "Activa" : "Apagada";
        if (toggleBtn) {
          toggleBtn.classList.toggle("is-on", activeNow);
          toggleBtn.classList.toggle("is-off", !activeNow);
          toggleBtn.setAttribute("aria-pressed", activeNow ? "true" : "false");
          const badge = toggleBtn.querySelector(".stem-toggle-badge");
          if (badge) badge.textContent = activeNow ? "ON" : "OFF";
        }
        applyAllStemGains(song);
      });

      statePill.addEventListener("click", () => toggleStemEnabled(song, st.key));
      el.stemChannels.appendChild(card);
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
    el.btnPlay.classList.toggle("is-playing", state.isPlaying);
    renderPlaylist();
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
    if (tabName === "lyrics") {
      requestAnimationFrame(() => updateActiveLyric(currentPlaybackPosition(), true));
    }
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
      showToast("Todas las pistas activas al 100%");
    });

    el.blockFilters.addEventListener("click", (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      state.filteredBlock = chip.dataset.block;
      el.blockFilters.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderPlaylist();
    });

    const markManualScroll = () => {
      state.manualScrollUntil = Date.now() + 4500;
      el.btnSyncFollow.classList.remove("hidden");
    };
    el.lyricsContainer.addEventListener("wheel", markManualScroll, { passive: true });
    el.lyricsContainer.addEventListener("touchstart", markManualScroll, { passive: true });
    el.lyricsContainer.addEventListener("pointerdown", markManualScroll, { passive: true });

    el.btnPhonetics.addEventListener("click", () => {
      state.showPhonetics = !state.showPhonetics;
      saveSimpleStorage(STORAGE_PHONETICS_KEY, state.showPhonetics ? "1" : "0");
      el.btnPhonetics.setAttribute("aria-pressed", state.showPhonetics ? "true" : "false");
      renderLyricsList();
      showToast(state.showPhonetics ? "Fonética activada" : "Letra original");
    });

    el.btnSnow.setAttribute("aria-pressed", state.snowEnabled ? "true" : "false");
    el.btnSnow.addEventListener("click", () => {
      state.snowEnabled = !state.snowEnabled;
      saveSimpleStorage(STORAGE_SNOW_KEY, state.snowEnabled ? "1" : "0");
      el.btnSnow.setAttribute("aria-pressed", state.snowEnabled ? "true" : "false");
      showToast(state.snowEnabled ? "Nieve navideña activada" : "Nieve pausada");
    });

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

  function saveSimpleStorage(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {}
  }

  function initSnowCanvas() {
    const canvas = el.snowCanvas;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      state.snowEnabled = false;
      el.btnSnow.setAttribute("aria-pressed", "false");
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes = [];

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width <= 880 ? 38 : 58;
      while (flakes.length < targetCount) {
        flakes.push(makeFlake(true));
      }
      if (flakes.length > targetCount) flakes.length = targetCount;
    }

    function makeFlake(randomY = false) {
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10,
        r: 1.1 + Math.random() * 2.1,
        vy: 14 + Math.random() * 24,
        drift: 8 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.25 + Math.random() * 0.45,
        gold: Math.random() < 0.2,
      };
    }

    let lastTs = performance.now();
    function frame(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      if (!state.snowEnabled || document.hidden) {
        ctx2d.clearRect(0, 0, width, height);
        requestAnimationFrame(frame);
        return;
      }

      const song = currentSong();
      const bpmNum = parseFloat(song?.bpm) || 95;
      const playBoost = state.isPlaying ? 1.0 + Math.min(0.85, bpmNum / 170) : 0.72;
      const beatPulse = state.isPlaying ? 0.5 + 0.5 * Math.sin((ts / 1000) * (bpmNum / 60) * Math.PI) : 0;

      ctx2d.clearRect(0, 0, width, height);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * playBoost * dt;
        f.phase += dt * 0.9;
        const xDraw = f.x + Math.sin(f.phase) * f.drift;
        if (f.y > height + 8) {
          flakes[i] = makeFlake(false);
          continue;
        }
        const a = Math.min(0.85, f.alpha + (f.gold && state.isPlaying ? beatPulse * 0.2 : 0));
        ctx2d.fillStyle = f.gold
          ? `rgba(246, 213, 122, ${a.toFixed(2)})`
          : `rgba(232, 240, 255, ${a.toFixed(2)})`;
        ctx2d.beginPath();
        ctx2d.arc(xDraw, f.y, f.r, 0, Math.PI * 2);
        ctx2d.fill();
      }
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);
    requestAnimationFrame(frame);
  }

  async function init() {
    wireEvents();
    initSnowCanvas();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    try {
      const [catResp, phonResp] = await Promise.all([
        fetch("./data/catalog.json"),
        fetch("./data/phonetics.json").catch(() => null),
      ]);
      if (!catResp.ok) throw new Error(`HTTP ${catResp.status}`);
      state.catalog = await catResp.json();
      if (phonResp && phonResp.ok) {
        state.phonetics = await phonResp.json();
      }
      if (state.catalog.eventDate) {
        el.eventSubtitle.textContent = `${state.catalog.eventDate} · Ensayos multipista`;
      }
      renderPlaylist();
      await selectSong(0, false);
      requestAnimationFrame(tickLoop);
    } catch (err) {
      console.error(err);
      el.audioStatusText.textContent = "Error al cargar el catálogo. Abre la app desde HTTPS o servidor local.";
    }
  }

  init();
})();
