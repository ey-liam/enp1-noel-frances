(() => {
  "use strict";

  const STORAGE_MIX_KEY = "enp1_noel_mix_v2";
  const STORAGE_OFFSET_KEY = "enp1_noel_lrc_offset_v1";
  const STORAGE_BANNER_KEY = "enp1_noel_ios_banner_dismissed";
  const STORAGE_PHONETICS_KEY = "enp1_noel_phonetics_v1";
  const STORAGE_QUALITY_KEY = "enp1_noel_quality_v1";
  const STORAGE_BACK_NORM_KEY = "enp1_noel_back_norm_v1";

  const BACK_NORM_FRAME_SEC = 0.025;
  const SPEED_STEPS = [0.5, 0.65, 0.75, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.25, 1.5];
  const STEM_SHORT_LABEL = {
    inst: "Instrumental",
    back: "Fondo",
    lead: "Voz",
  };

  const isIOS =
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  const savedQuality = loadSimpleStorage(STORAGE_QUALITY_KEY);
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
    playbackRate: 1.0,
    audioQuality: savedQuality === "hifi" ? "hifi" : "mp3",
    backNormalize: loadSimpleStorage(STORAGE_BACK_NORM_KEY) === "1",
    masterSafetyShaper: null,
    backSafetyShaper: null,
    backNormGain: null,
    backNormCurve: null,
    backNormTimerId: null,
    backNormMinCtxTime: 0,
    lastNormFrameIdx: -1,
    lastBackSoloState: null,
    metronomeEnabled: false,
    metroTimerId: null,
    metroFlashTimers: [],
    lastMetroBeatIdx: -1,
    isScrubbing: false,
    scrubOffset: 0,
    loopA: null,
    loopB: null,
    lyrics: [],
    activeLyricIdx: -1,
    manualScrollUntil: 0,
    lyricsExpanded: false,
    showPhonetics: loadSimpleStorage(STORAGE_PHONETICS_KEY) === "1",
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

  function saveSimpleStorage(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {}
  }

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

  const el = {
    snowCanvas: document.getElementById("snow-canvas"),
    eventSubtitle: document.getElementById("event-subtitle"),
    iosBanner: document.getElementById("ios-install-banner"),
    btnIosTip: document.getElementById("btn-ios-tip"),
    btnCloseBanner: document.getElementById("btn-close-banner"),
    btnCoverInfo: document.getElementById("btn-cover-info"),
    btnMeta: document.getElementById("btn-meta"),
    tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
    studioLayout: document.getElementById("studio-layout"),
    panelPlayer: document.getElementById("panel-player"),
    panelLyrics: document.getElementById("panel-lyrics"),
    blockFilters: document.getElementById("block-filters"),
    trackCountBadge: document.getElementById("track-count-badge"),
    playlistContainer: document.getElementById("playlist-container"),
    npCover: document.getElementById("np-cover"),
    npOrderBadge: document.getElementById("np-order-badge"),
    npTitle: document.getElementById("np-title"),
    npArtist: document.getElementById("np-artist"),
    npSubline: document.getElementById("np-subline"),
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
    presetChips: document.getElementById("preset-chips"),
    stemChannels: document.getElementById("stem-channels"),
    lyricsSub: document.getElementById("lyrics-sub"),
    lyricsContainer: document.getElementById("lyrics-container"),
    btnPhonetics: document.getElementById("btn-phonetics"),
    btnLrcMinus: document.getElementById("btn-lrc-minus"),
    btnLrcPlus: document.getElementById("btn-lrc-plus"),
    lrcOffsetVal: document.getElementById("lrc-offset-val"),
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

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.toast.classList.add("hidden"), 2000);
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatSpeed(rate) {
    const clean = Number(rate.toFixed(2));
    return `${Number.isInteger(clean) ? clean.toFixed(1) : clean}x`;
  }

  function currentSong() {
    return state.catalog?.tracks?.[state.currentIndex] || null;
  }

  function updateBackNormAttr() {
    if (!el.panelPlayer) return;
    el.panelPlayer.dataset.backNorm = state.backNormalize ? "1" : "0";
  }

  function setAudioStateAttrs(ready) {
    if (!el.panelPlayer) return;
    el.panelPlayer.dataset.audioReady = ready ? "1" : "0";
    el.panelPlayer.dataset.audioQuality = state.audioQuality;
    updateBackNormAttr();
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

  function createSoftLimiterShaper(ctx, knee, ceiling) {
    if (!ctx || typeof ctx.createWaveShaper !== "function") return null;
    try {
      const shaper = ctx.createWaveShaper();
      const n = 8193;
      const half = (n - 1) >> 1;
      const curve = new Float32Array(n);
      const span = ceiling - knee;
      const drive = (1.0 - knee) / span;
      for (let i = 0; i < n; i++) {
        const x = (i - half) / half;
        const ax = Math.abs(x);
        if (ax <= knee) {
          curve[i] = x;
        } else {
          const over = (ax - knee) / (1.0 - knee);
          const y = knee + span * Math.tanh(over * drive);
          curve[i] = x >= 0 ? y : -y;
        }
      }
      curve[half] = 0.0;
      shaper.curve = curve;
      shaper.oversample = "none";
      return shaper;
    } catch {
      return null;
    }
  }

  function hasBackStem(song) {
    return Boolean(song?.stems?.some((st) => st.key === "back"));
  }

  function isBackSoloed(song) {
    if (!song || !hasBackStem(song)) return false;
    const mix = getSongMix(song);
    const back = mix.back;
    if (!back || !back.enabled || back.gainPct <= 0) return false;
    return song.stems.every((st) => {
      if (st.key === "back") return true;
      const m = mix[st.key];
      return !m || !m.enabled || m.gainPct <= 0;
    });
  }

  function getBackNormScale(song) {
    return isBackSoloed(song) ? 1.0 : 0.75;
  }

  function computeBackNormCurve(audioBuffer) {
    if (!audioBuffer) return null;
    const sr = audioBuffer.sampleRate || 44100;
    const nSamples = audioBuffer.length;
    if (!nSamples) return null;

    const step = Math.max(1, Math.round(sr * BACK_NORM_FRAME_SEC));
    const frameSec = step / sr;
    const nFrames = Math.ceil(nSamples / step);
    const chCount = Math.min(2, audioBuffer.numberOfChannels || 1);
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = chCount > 1 ? audioBuffer.getChannelData(1) : null;

    const rmsSq = new Float64Array(nFrames);
    const peak = new Float32Array(nFrames);

    for (let i = 0; i < nFrames; i++) {
      const s0 = i * step;
      const s1 = Math.min(nSamples, s0 + step);
      let sumSq = 0;
      let maxAbs = 0;
      if (ch1) {
        for (let s = s0; s < s1; s++) {
          const a = ch0[s];
          const b = ch1[s];
          sumSq += a * a + b * b;
          const ax = a >= 0 ? a : -a;
          const bx = b >= 0 ? b : -b;
          if (ax > maxAbs) maxAbs = ax;
          if (bx > maxAbs) maxAbs = bx;
        }
        rmsSq[i] = sumSq / (2 * (s1 - s0));
      } else {
        for (let s = s0; s < s1; s++) {
          const a = ch0[s];
          sumSq += a * a;
          const ax = a >= 0 ? a : -a;
          if (ax > maxAbs) maxAbs = ax;
        }
        rmsSq[i] = sumSq / (s1 - s0);
      }
      peak[i] = maxAbs;
    }

    const csum = new Float64Array(nFrames + 1);
    for (let i = 0; i < nFrames; i++) {
      csum[i + 1] = csum[i] + rmsSq[i];
    }

    const halfWin = Math.round(0.45 / frameSec);
    const pkWin = Math.round(0.075 / frameSec);

    const TARGET_DB = -17.0;
    const MAX_GAIN_DB = 26.0;
    const GATE_LOW_DB = -60.0;
    const GATE_HIGH_DB = -48.0;
    const CEILING_LIN = 0.82;
    const LOG10_INV20 = 20.0 / Math.LN10;

    const localPkDbCap = new Float32Array(nFrames);
    const gainDb = new Float32Array(nFrames);

    for (let i = 0; i < nFrames; i++) {
      const lo = Math.max(0, i - halfWin);
      const hi = Math.min(nFrames, i + halfWin + 1);
      const meanPower = (csum[hi] - csum[lo]) / Math.max(1, hi - lo);
      const envRms = Math.sqrt(Math.max(meanPower, 1e-18));
      const eDb = Math.log(envRms) * LOG10_INV20;

      let desiredDb = 0.0;
      if (eDb > GATE_LOW_DB) {
        const t = Math.min(1.0, Math.max(0.0, (eDb - GATE_LOW_DB) / (GATE_HIGH_DB - GATE_LOW_DB)));
        const gateW = t * t * (3.0 - 2.0 * t);
        const rawBoost = Math.max(0.0, Math.min(MAX_GAIN_DB, TARGET_DB - eDb));
        desiredDb = rawBoost * gateW;
      }

      const pLo = Math.max(0, i - pkWin);
      const pHi = Math.min(nFrames, i + pkWin + 1);
      let pkVal = 1e-7;
      for (let j = pLo; j < pHi; j++) {
        if (peak[j] > pkVal) pkVal = peak[j];
      }
      const maxPkDb = Math.log(CEILING_LIN / pkVal) * LOG10_INV20;
      localPkDbCap[i] = maxPkDb;
      gainDb[i] = Math.min(desiredDb, maxPkDb);
    }

    const maxDrop = 90.0 * frameSec;
    for (let i = nFrames - 2; i >= 0; i--) {
      if (gainDb[i] > gainDb[i + 1] + maxDrop) {
        gainDb[i] = gainDb[i + 1] + maxDrop;
      }
    }

    const maxRise = 16.0 * frameSec;
    for (let i = 1; i < nFrames; i++) {
      if (gainDb[i] > gainDb[i - 1] + maxRise) {
        gainDb[i] = gainDb[i - 1] + maxRise;
      }
    }

    const curve = new Float32Array(nFrames);
    for (let i = 0; i < nFrames; i++) {
      const clampedDb = Math.min(gainDb[i], localPkDbCap[i]);
      curve[i] = Math.pow(10, clampedDb / 20.0);
    }

    return { curve, frameSec, nFrames, duration: audioBuffer.duration };
  }

  function ensureBackNormCurve() {
    if (state.backNormCurve) return state.backNormCurve;
    if (!state.buffers.back) return null;
    state.backNormCurve = computeBackNormCurve(state.buffers.back);
    return state.backNormCurve;
  }

  function sampleBackNormGain(songSec, song) {
    if (!state.backNormalize) return 1.0;
    const curveObj = ensureBackNormCurve();
    if (!curveObj || !curveObj.nFrames) return 1.0;
    const fIdx = Math.max(0, Math.min(curveObj.nFrames - 1, songSec / curveObj.frameSec));
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(curveObj.nFrames - 1, i0 + 1);
    const frac = fIdx - i0;
    const baseGain = curveObj.curve[i0] * (1.0 - frac) + curveObj.curve[i1] * frac;
    return baseGain * getBackNormScale(song);
  }

  function clearBackNormTimer() {
    if (state.backNormTimerId !== null) {
      clearInterval(state.backNormTimerId);
      state.backNormTimerId = null;
    }
    state.lastNormFrameIdx = -1;
    state.backNormMinCtxTime = 0;
  }

  function scheduleBackNormTicks() {
    if (!state.backNormalize || !state.isPlaying || !state.audioCtx || !state.backNormGain) return;
    const song = currentSong();
    const curveObj = state.backNormCurve;
    if (!song || !curveObj) return;

    const ctx = state.audioCtx;
    const param = state.backNormGain.gain;
    const rate = state.playbackRate || 1.0;
    const frameSec = curveObj.frameSec;
    const dur = getSongDuration(song);
    const curPos = currentPlaybackPosition();
    const lookaheadEnd = Math.min(dur, curPos + 0.30 * rate);

    const scale = getBackNormScale(song);
    const maxK = Math.min(curveObj.nFrames - 1, Math.floor(lookaheadEnd / frameSec));
    const minK = Math.max(0, state.lastNormFrameIdx + 1);
    const floorTime = Math.max(ctx.currentTime, state.backNormMinCtxTime || 0) + 0.001;

    for (let k = minK; k <= maxK; k++) {
      const frameSongPos = k * frameSec;
      const whenCtx = state.playStartCtxTime + (frameSongPos - state.playStartOffset) / rate;
      if (whenCtx <= floorTime) {
        state.lastNormFrameIdx = k;
        continue;
      }
      param.linearRampToValueAtTime(curveObj.curve[k] * scale, whenCtx);
      state.lastNormFrameIdx = k;
    }
  }

  function startBackNormScheduler(fromSongPos, anchorCtxTime, isLiveToggle = false) {
    clearBackNormTimer();
    const song = currentSong();
    const ctx = state.audioCtx;
    const gNode = state.backNormGain;
    if (!ctx || !gNode || !song || !hasBackStem(song)) return;

    const param = gNode.gain;
    const now = ctx.currentTime;

    if (!state.backNormalize) {
      if (isLiveToggle) {
        const curVal = param.value;
        param.cancelScheduledValues(now);
        param.setValueAtTime(curVal, now);
        param.linearRampToValueAtTime(1.0, now + 0.03);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(1.0, now);
      }
      return;
    }

    if (!state.isPlaying) return;
    const curveObj = ensureBackNormCurve();
    if (!curveObj) return;

    const rate = state.playbackRate || 1.0;
    const dur = getSongDuration(song);
    state.lastBackSoloState = isBackSoloed(song);

    if (isLiveToggle) {
      const curVal = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(curVal, now);
      const rampEndCtx = now + 0.03;
      const rampEndSongPos = Math.min(
        dur,
        state.playStartOffset + Math.max(0, rampEndCtx - state.playStartCtxTime) * rate
      );
      const targetGain = sampleBackNormGain(rampEndSongPos, song);
      param.linearRampToValueAtTime(targetGain, rampEndCtx);
      state.backNormMinCtxTime = rampEndCtx;
      state.lastNormFrameIdx = Math.floor(rampEndSongPos / curveObj.frameSec);
    } else {
      const t0 = Math.max(now, anchorCtxTime || now);
      const curVal = param.value;
      param.cancelScheduledValues(now);
      const initGain = sampleBackNormGain(fromSongPos, song);
      if (t0 > now + 0.002) {
        param.setValueAtTime(curVal, now);
        param.setValueAtTime(initGain, t0);
      } else {
        param.setValueAtTime(initGain, now);
      }
      state.backNormMinCtxTime = t0;
      state.lastNormFrameIdx = Math.floor(fromSongPos / curveObj.frameSec);
    }

    scheduleBackNormTicks();
    state.backNormTimerId = setInterval(scheduleBackNormTicks, 40);
  }

  function updateBackNormUI(song = currentSong()) {
    const btn = document.getElementById("btn-norm-back");
    if (!btn) return;
    const isPressed = Boolean(state.backNormalize);
    btn.setAttribute("aria-pressed", isPressed ? "true" : "false");
    const soloSuggest = Boolean(song && isBackSoloed(song) && !isPressed);
    btn.classList.toggle("is-suggested", soloSuggest);
  }

  function setBackNormalize(enabled, opts = {}) {
    const next = Boolean(enabled);
    state.backNormalize = next;
    saveSimpleStorage(STORAGE_BACK_NORM_KEY, next ? "1" : "0");
    updateBackNormAttr();

    const song = currentSong();
    let mixChanged = false;
    if (next && song && hasBackStem(song)) {
      const cur = getSongMix(song);
      if (!cur.back.enabled || cur.back.gainPct === 0) {
        cur.back.enabled = true;
        if (cur.back.gainPct === 0) cur.back.gainPct = 100;
        saveSongMix(song, cur);
        applyAllStemGains(song);
        mixChanged = true;
      }
      if (state.buffers.back) {
        ensureBackNormCurve();
      }
    }

    if (state.isPlaying && state.audioCtx) {
      startBackNormScheduler(currentPlaybackPosition(), state.audioCtx.currentTime, true);
    }

    if (mixChanged && song) {
      renderMixer(song);
    } else {
      updateBackNormUI(song);
    }

    if (!opts.silent) {
      showToast(next ? "Voces de fondo normalizadas" : "Volumen original en fondo");
    }
  }

  function syncBackNormOnMixChange(song) {
    updateBackNormUI(song);
    if (state.isPlaying && state.backNormalize && state.audioCtx) {
      const soloNow = isBackSoloed(song);
      if (soloNow !== state.lastBackSoloState) {
        startBackNormScheduler(currentPlaybackPosition(), state.audioCtx.currentTime, true);
      }
    }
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
      state.audioCtx = new Ctx();
      state.masterGain = state.audioCtx.createGain();
      state.masterGain.gain.value = 1.0;
      state.masterSafetyShaper = createSoftLimiterShaper(state.audioCtx, 0.90, 0.985);
      state.backSafetyShaper = createSoftLimiterShaper(state.audioCtx, 0.88, 0.958);
      if (state.masterSafetyShaper) {
        state.masterGain.connect(state.masterSafetyShaper);
        state.masterSafetyShaper.connect(state.audioCtx.destination);
      } else {
        state.masterGain.connect(state.audioCtx.destination);
      }
    }

    if (fromUserGesture && state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }

    if (fromUserGesture && !state.unlocked) {
      try {
        const buf = state.audioCtx.createBuffer(1, 1, state.audioCtx.sampleRate || 44100);
        const src = state.audioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(state.audioCtx.destination);
        src.start(0);
        state.unlocked = true;
      } catch {}
    }
    return state.audioCtx;
  }

  function getSongDuration(song) {
    if (!song) return 0;
    const bufs = Object.values(state.buffers);
    if (bufs.length > 0) {
      return Math.min(...bufs.map((b) => b.duration));
    }
    return song.duration || 0;
  }

  function currentPlaybackPosition() {
    const song = currentSong();
    const dur = getSongDuration(song);
    if (state.isScrubbing) return state.scrubOffset;
    if (!state.isPlaying || !state.audioCtx) {
      return Math.min(state.pausedOffset, dur);
    }
    const elapsed = Math.max(0, state.audioCtx.currentTime - state.playStartCtxTime);
    return Math.min(state.playStartOffset + elapsed * state.playbackRate, dur);
  }

  // ---- Beat-synced Fixed-Tempo Metronome ----
  function clearMetroTimers() {
    if (state.metroTimerId !== null) {
      clearInterval(state.metroTimerId);
      state.metroTimerId = null;
    }
    for (const tid of state.metroFlashTimers) clearTimeout(tid);
    state.metroFlashTimers = [];
    el.btnMetronome.classList.remove("beat-flash", "beat-down");
  }

  function triggerWoodblockClick(ctx, when, isDownbeat) {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, when);
      osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 720 : 490, when + 0.024);

      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(isDownbeat ? 0.24 : 0.14, when + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.032);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(when);
      osc.stop(when + 0.038);
    } catch {}
  }

  function scheduleMetroLedFlash(delayMs, isDownbeat) {
    const tOn = setTimeout(() => {
      if (!state.metronomeEnabled || !state.isPlaying) return;
      el.btnMetronome.classList.add("beat-flash");
      el.btnMetronome.classList.toggle("beat-down", isDownbeat);
      const tOff = setTimeout(() => {
        el.btnMetronome.classList.remove("beat-flash", "beat-down");
      }, 95);
      state.metroFlashTimers.push(tOff);
    }, delayMs);
    state.metroFlashTimers.push(tOn);
  }

  function scheduleMetronomeTick() {
    if (!state.metronomeEnabled || !state.isPlaying || !state.audioCtx) return;
    const song = currentSong();
    const metro = song?.metronome;
    if (!metro || !metro.bpm) return;

    const ctx = state.audioCtx;
    const periodSong = 60.0 / metro.bpm;
    const rate = state.playbackRate || 1.0;
    const curPos = currentPlaybackPosition();
    const dur = getSongDuration(song);
    const lookaheadEnd = Math.min(dur, curPos + 0.12 * rate);

    const minK = Math.max(0, Math.ceil((curPos - 0.015 - metro.offset) / periodSong));
    const maxK = Math.floor((lookaheadEnd - metro.offset) / periodSong);

    for (let k = minK; k <= maxK; k++) {
      if (k <= state.lastMetroBeatIdx) continue;
      const beatSongPos = metro.offset + k * periodSong;
      const whenCtx = state.playStartCtxTime + (beatSongPos - state.playStartOffset) / rate;
      if (whenCtx < ctx.currentTime - 0.02) continue;

      state.lastMetroBeatIdx = k;
      const bar = metro.beatsPerBar || 4;
      const isDownbeat = ((k % bar) + bar) % bar === 0;
      const fireCtx = Math.max(ctx.currentTime, whenCtx);
      triggerWoodblockClick(ctx, fireCtx, isDownbeat);
      scheduleMetroLedFlash(Math.max(0, (fireCtx - ctx.currentTime) * 1000), isDownbeat);
    }
  }

  function startMetronomeScheduler(fromSongPos) {
    clearMetroTimers();
    const song = currentSong();
    const metro = song?.metronome;
    if (!state.metronomeEnabled || !metro || !state.isPlaying) return;
    const periodSong = 60.0 / metro.bpm;
    state.lastMetroBeatIdx = Math.floor((fromSongPos - metro.offset) / periodSong) - 1;
    scheduleMetronomeTick();
    state.metroTimerId = setInterval(scheduleMetronomeTick, 25);
  }

  function updateMetronomeUI() {
    const song = currentSong();
    const hasFixedTempo = Boolean(song?.metronome && song.metronome.bpm > 0);
    el.btnMetronome.classList.toggle("hidden", !hasFixedTempo);
    const active = hasFixedTempo && state.metronomeEnabled;
    el.btnMetronome.setAttribute("aria-pressed", active ? "true" : "false");
    if (!hasFixedTempo) clearMetroTimers();
  }

  function stopSourcesOnly() {
    state.playGen += 1;
    clearMetroTimers();
    clearBackNormTimer();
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
      src.playbackRate.value = state.playbackRate;
      if (st.key === "back") {
        if (!state.backNormGain) {
          state.backNormGain = ctx.createGain();
          state.backNormGain.gain.value = 1.0;
          if (state.backSafetyShaper) {
            state.backNormGain.connect(state.backSafetyShaper);
            state.backSafetyShaper.connect(gNode);
          } else {
            state.backNormGain.connect(gNode);
          }
        } else if (state.backSafetyShaper) {
          try {
            state.backSafetyShaper.connect(gNode);
          } catch {}
        } else {
          try {
            state.backNormGain.connect(gNode);
          } catch {}
        }
        if (state.backNormalize) {
          ensureBackNormCurve();
        }
        src.connect(state.backNormGain);
      } else {
        src.connect(gNode);
      }
      if (idx === 0) {
        src.onended = () => {
          if (gen !== state.playGen || !state.isPlaying) return;
          if (state.loopA !== null && state.loopB !== null) {
            startPlayback(state.loopA);
            return;
          }
          if (state.currentIndex < state.catalog.tracks.length - 1) {
            selectSong(state.currentIndex + 1, { autoPlay: true });
          } else {
            clearMetroTimers();
            clearBackNormTimer();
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

    startMetronomeScheduler(offset);
    startBackNormScheduler(offset, when, false);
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
    updateMediaSessionState();
  }

  function setPlaybackRate(nextRate) {
    const clamped = SPEED_STEPS.reduce(
      (best, step) => (Math.abs(step - nextRate) < Math.abs(best - nextRate) ? step : best),
      SPEED_STEPS[0]
    );
    if (Math.abs(clamped - state.playbackRate) < 0.001) return;

    if (state.isPlaying && state.audioCtx) {
      const anchor = Math.max(state.audioCtx.currentTime, state.playStartCtxTime);
      const dur = getSongDuration(currentSong());
      const elapsedOld = Math.max(0, anchor - state.playStartCtxTime);
      const posAtAnchor = Math.min(state.playStartOffset + elapsedOld * state.playbackRate, dur);

      state.playStartOffset = posAtAnchor;
      state.playStartCtxTime = anchor;
      state.pausedOffset = posAtAnchor;
      state.playbackRate = clamped;

      for (const src of state.activeSources) {
        try {
          src.playbackRate.cancelScheduledValues(anchor);
          src.playbackRate.setValueAtTime(clamped, anchor);
        } catch {}
      }
      if (state.metronomeEnabled && currentSong()?.metronome) {
        startMetronomeScheduler(posAtAnchor);
      }
      if (state.backNormalize && hasBackStem(currentSong())) {
        startBackNormScheduler(posAtAnchor, anchor, anchor <= state.audioCtx.currentTime + 0.002);
      }
    } else {
      state.playbackRate = clamped;
    }

    updateSpeedUI();
    updateMediaSessionState();
    showToast(clamped === 1.0 ? "Velocidad 1.0x" : `Velocidad ${formatSpeed(clamped)}`);
  }

  function stepPlaybackRate(dir) {
    let idx = SPEED_STEPS.findIndex((s) => Math.abs(s - state.playbackRate) < 0.01);
    if (idx < 0) idx = SPEED_STEPS.indexOf(1.0);
    const nextIdx = Math.max(0, Math.min(SPEED_STEPS.length - 1, idx + dir));
    setPlaybackRate(SPEED_STEPS[nextIdx]);
  }

  function updateSpeedUI() {
    el.btnSpeedReset.textContent = formatSpeed(state.playbackRate);
    el.speedControl.classList.toggle("is-modified", Math.abs(state.playbackRate - 1.0) > 0.001);
  }

  function updateQualityUI() {
    const isHifi = state.audioQuality === "hifi";
    el.btnQualityMp3.classList.toggle("active", !isHifi);
    el.btnQualityMp3.setAttribute("aria-pressed", !isHifi ? "true" : "false");
    el.btnQualityHifi.classList.toggle("active", isHifi);
    el.btnQualityHifi.setAttribute("aria-pressed", isHifi ? "true" : "false");
  }

  async function setAudioQuality(nextQuality) {
    const target = nextQuality === "hifi" ? "hifi" : "mp3";
    if (target === state.audioQuality) return;
    state.audioQuality = target;
    saveSimpleStorage(STORAGE_QUALITY_KEY, target);
    updateQualityUI();

    const wasPlaying = state.isPlaying;
    const resumePos = currentPlaybackPosition();
    showToast(target === "hifi" ? "Hi-Fi" : "320k");
    await selectSong(state.currentIndex, {
      autoPlay: wasPlaying,
      startAtSec: resumePos,
      preserveLoop: true,
    });
  }

  function stemUrlForQuality(st) {
    if (state.audioQuality === "hifi" && st.srcHifi) return st.srcHifi;
    return st.src;
  }

  async function selectSong(index, opts = {}) {
    if (typeof opts === "boolean") opts = { autoPlay: opts };
    const autoPlay = Boolean(opts.autoPlay);
    const startAtSec = Number.isFinite(opts.startAtSec) ? Math.max(0, opts.startAtSec) : 0;
    const preserveLoop = Boolean(opts.preserveLoop);

    if (!state.catalog?.tracks?.length) return;
    index = Math.max(0, Math.min(index, state.catalog.tracks.length - 1));
    state.currentIndex = index;
    const song = currentSong();

    if (state.loadAbort) state.loadAbort.abort();
    state.loadAbort = new AbortController();
    const myLoadGen = ++state.loadGen;
    const signal = state.loadAbort.signal;

    stopSourcesOnly();
    state.isPlaying = false;
    state.pausedOffset = startAtSec;
    if (!preserveLoop) {
      state.loopA = null;
      state.loopB = null;
    }
    state.buffers = {};
    state.backNormCurve = null;
    state.lastBackSoloState = null;
    if (state.backNormGain) {
      try { state.backNormGain.disconnect(); } catch {}
      state.backNormGain = null;
    }
    if (state.backSafetyShaper) {
      try { state.backSafetyShaper.disconnect(); } catch {}
    }
    for (const g of Object.values(state.gainNodes)) {
      try { g.disconnect(); } catch {}
    }
    state.gainNodes = {};

    setAudioStateAttrs(false);
    updatePlayIcons();
    renderNowPlaying(song, startAtSec);
    renderPlaylist();
    renderMixer(song);
    updateLoopUI();
    updateMetronomeUI();
    loadLyricsForSong(song);

    state.isLoading = true;
    el.offlineNotice.classList.add("hidden");
    el.audioLoadBar.classList.remove("hidden");
    el.audioLoadFill.style.width = "4%";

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
          const url = stemUrlForQuality(st);
          const arrBuf = await fetchArrayBufferWithProgress(`./${url}`, signal, (frac) => {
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
      if (state.backNormalize && state.buffers.back) {
        ensureBackNormCurve();
      }
      state.isLoading = false;
      el.audioLoadBar.classList.add("hidden");
      setAudioStateAttrs(true);
      const dur = getSongDuration(song);
      el.timeTotal.textContent = fmtTime(dur);

      updateMediaSessionMetadata(song);
      if (state.audioQuality === "mp3") prefetchNextTrack(index);
      if (autoPlay) {
        startPlayback(startAtSec);
      } else {
        renderTimeline(startAtSec);
        updateActiveLyric(startAtSec, true);
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      state.isLoading = false;
      el.audioLoadBar.classList.add("hidden");
      setAudioStateAttrs(false);
      if (!navigator.onLine) {
        el.offlineNotice.classList.remove("hidden");
      } else {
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
      }, 650);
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
      el.lyricsSub.textContent = "Instrumental";
      el.lyricsSub.classList.remove("hidden");
      el.lyricsContainer.classList.add("reading-mode");
      el.lyricsContainer.innerHTML = `
        <div class="lyrics-empty">
          <p><strong>${escapeHtml(song.title)}</strong></p>
          <p>${escapeHtml(song.role)} — sin letra vocal.</p>
        </div>`;
      return;
    }

    el.lyricsSub.classList.add("hidden");
    el.lyricsContainer.innerHTML = `<div class="lyrics-empty">...</div>`;

    try {
      const resp = await fetch(`./${song.lrc}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      if (currentSong()?.id !== song.id) return;
      state.lyrics = parseLrc(text);
      renderLyricsList();
    } catch (err) {
      console.error(err);
      el.lyricsContainer.innerHTML = `<div class="lyrics-empty">No se pudo cargar la letra.</div>`;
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
      el.lyricsContainer.innerHTML = `<div class="lyrics-empty">Sin versos disponibles.</div>`;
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
        btn.style.setProperty("--d", `${Math.min(idx, 10) * 24}ms`);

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
    let nextLineIdx = -1;
    for (let i = Math.max(0, idx + 1); i < nodes.length; i++) {
      if (nodes[i].classList.contains("lyric-line")) {
        nextLineIdx = i;
        break;
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node.classList.contains("lyric-line")) continue;
      node.classList.toggle("active", i === idx);
      node.classList.toggle("past", idx >= 0 && i < idx);
      node.classList.toggle("next", idx >= 0 && i === nextLineIdx);
    }

    if (idx >= 0 && nodes[idx] && (forceScroll || Date.now() > state.manualScrollUntil)) {
      const targetNode = nodes[idx];
      const container = el.lyricsContainer;
      if (container.clientHeight > 0) {
        const cRect = container.getBoundingClientRect();
        const tRect = targetNode.getBoundingClientRect();
        const delta = (tRect.top - cRect.top) - (container.clientHeight * 0.36) + (tRect.height * 0.5);
        const dest = Math.max(0, container.scrollTop + delta);
        container.scrollTo({ top: dest, behavior: forceScroll ? "auto" : "smooth" });
      }
    }
  }

  function renderNowPlaying(song, startAtSec = 0) {
    el.npCover.classList.remove("cover-swap");
    void el.npCover.offsetWidth;
    el.npCover.src = `./${song.cover}`;
    el.npCover.classList.add("cover-swap");

    el.npOrderBadge.textContent = `#${song.order}`;
    el.npTitle.textContent = song.title;
    el.npArtist.textContent = song.artist || "—";
    el.npSubline.textContent = [`Bloque ${song.block}`, song.role, `${song.bpm} BPM`, song.key].filter(Boolean).join(" · ");
    el.timeTotal.textContent = fmtTime(song.duration);
    renderTimeline(startAtSec);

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
      hdr.innerHTML = `<svg class="block-star" viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg><span>${escapeHtml(bTitle)}</span>`;
      group.appendChild(hdr);

      for (const t of items) {
        const globalIdx = state.catalog.tracks.findIndex((x) => x.id === t.id);
        const isCurrent = globalIdx === state.currentIndex;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.idx = String(globalIdx);
        btn.className = `track-row${isCurrent ? " active" : ""}`;
        btn.innerHTML = `
          <img class="track-thumb" src="./${escapeHtml(t.cover)}" alt="" />
          <div class="track-info">
            <div class="track-title-line">
              <span class="track-num">#${t.order}</span>
              <span class="track-name">${escapeHtml(t.title)}</span>
              ${isCurrent && state.isPlaying ? '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>' : ""}
            </div>
            <div class="track-sub">${escapeHtml(t.artist)} · ${escapeHtml(t.role)}</div>
          </div>
          <span class="track-dur">${fmtTime(t.duration)}</span>
        `;
        btn.addEventListener("click", () => {
          ensureAudioContext(true);
          selectSong(globalIdx, { autoPlay: navigator.onLine });
          if (window.innerWidth <= 880) switchTab("player");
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
    syncBackNormOnMixChange(song);
  }

  function renderMixer(song) {
    const mix = getSongMix(song);
    const soloSuggest = Boolean(isBackSoloed(song) && !state.backNormalize);

    el.presetChips.innerHTML = "";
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
      btn.addEventListener("click", () => toggleStemEnabled(song, st.key));
      el.presetChips.appendChild(btn);
    });

    el.stemChannels.innerHTML = "";
    song.stems.forEach((st) => {
      const m = mix[st.key];
      const isOn = m.enabled && m.gainPct > 0;
      const shortName = STEM_SHORT_LABEL[st.key] || st.label;
      const isBack = st.key === "back";
      const row = document.createElement("div");
      row.className = `stem-row${isBack ? " stem-row-back" : ""}${isOn ? "" : " is-off"}`;
      row.innerHTML = `
        <div class="stem-label-wrap">
          <span class="stem-dot ${escapeHtml(st.key)}"></span>
          <span class="stem-name">${escapeHtml(shortName)}</span>
        </div>
        <input class="stem-slider" type="range" min="0" max="100" step="1" value="${m.gainPct}" aria-label="Volumen ${escapeHtml(st.label)}" />
        <span class="stem-pct">${m.gainPct}%</span>
        ${
          isBack
            ? `<div class="stem-norm-row">
                <button id="btn-norm-back" class="tool-chip norm-btn${soloSuggest ? " is-suggested" : ""}" type="button" aria-pressed="${state.backNormalize ? "true" : "false"}" title="Nivela automáticamente las voces de fondo sin saturar las partes fuertes">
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
      const toggleBtn = el.presetChips.querySelector(`.stem-toggle-btn[data-stem="${st.key}"]`);

      if (isBack) {
        const normBtn = row.querySelector("#btn-norm-back");
        if (normBtn) {
          normBtn.addEventListener("click", () => {
            ensureAudioContext(true);
            setBackNormalize(!state.backNormalize);
          });
        }
      }

      slider.addEventListener("input", () => {
        const val = parseInt(slider.value, 10);
        const cur = getSongMix(song);
        cur[st.key].gainPct = val;
        cur[st.key].enabled = val > 0;
        saveSongMix(song, cur);

        const activeNow = cur[st.key].enabled && val > 0;
        pctLabel.textContent = `${val}%`;
        row.classList.toggle("is-off", !activeNow);
        if (toggleBtn) {
          toggleBtn.classList.toggle("is-on", activeNow);
          toggleBtn.classList.toggle("is-off", !activeNow);
          toggleBtn.setAttribute("aria-pressed", activeNow ? "true" : "false");
        }
        applyAllStemGains(song);
        syncBackNormOnMixChange(song);
      });

      el.stemChannels.appendChild(row);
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

  function updatePlaylistPlayState() {
    el.playlistContainer.querySelectorAll(".track-row").forEach((row) => {
      const idx = parseInt(row.dataset.idx, 10);
      const isCurrent = idx === state.currentIndex;
      row.classList.toggle("active", isCurrent);
      const titleLine = row.querySelector(".track-title-line");
      if (!titleLine) return;
      const existingEq = titleLine.querySelector(".eq-bars");
      if (isCurrent && state.isPlaying) {
        if (!existingEq) {
          const eq = document.createElement("span");
          eq.className = "eq-bars";
          eq.setAttribute("aria-hidden", "true");
          eq.innerHTML = "<span></span><span></span><span></span>";
          titleLine.appendChild(eq);
        }
      } else if (existingEq) {
        existingEq.remove();
      }
    });
  }

  function updatePlayIcons() {
    el.iconPlay.classList.toggle("hidden", state.isPlaying);
    el.iconPause.classList.toggle("hidden", !state.isPlaying);
    el.miniIconPlay.classList.toggle("hidden", state.isPlaying);
    el.miniIconPause.classList.toggle("hidden", !state.isPlaying);
    el.btnPlay.classList.toggle("is-playing", state.isPlaying);
    el.btnCoverInfo.classList.toggle("is-playing", state.isPlaying);
    updatePlaylistPlayState();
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
    el.btnLoopA.textContent = hasA ? `A ${fmtTime(state.loopA)}` : "A";
    el.btnLoopB.textContent = hasB ? `B ${fmtTime(state.loopB)}` : "B";
    el.btnLoopA.classList.toggle("active", hasA);
    el.btnLoopB.classList.toggle("active", hasB);
    el.btnLoopClear.classList.toggle("hidden", !hasA && !hasB);

    if (hasA && hasB && dur > 0) {
      const left = (state.loopA / dur) * 100;
      const width = ((state.loopB - state.loopA) / dur) * 100;
      el.seekLoopRange.style.left = `${left}%`;
      el.seekLoopRange.style.width = `${width}%`;
      el.seekLoopRange.classList.remove("hidden");
      el.loopStatus.textContent = `A–B ${fmtTime(state.loopA)}–${fmtTime(state.loopB)}`;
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
    el.modalSongRole.textContent = `Rol: ${song.role}`;

    const rows = [
      ["Álbum", song.album || "—", false],
      ["Fecha / Año", song.date || song.year || "—", false],
      ["Tempo", song.metronome ? `${song.metronome.bpm} BPM (fijo)` : `${song.bpm} BPM`, false],
      ["Tonalidad", song.key || "—", false],
      ["Duración", fmtTime(song.duration), false],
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

  function setLyricsExpanded(expanded) {
    state.lyricsExpanded = expanded;
    el.panelLyrics.classList.toggle("expanded", expanded);
    el.btnExpandLyrics.setAttribute("aria-expanded", expanded ? "true" : "false");
    el.iconExpand.classList.toggle("hidden", expanded);
    el.iconCollapse.classList.toggle("hidden", !expanded);
    requestAnimationFrame(() => updateActiveLyric(currentPlaybackPosition(), true));
  }

  function switchTab(tabName) {
    el.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    el.studioLayout.dataset.mobileView = tabName;
    const showMini = tabName === "playlist";
    el.miniPlayer.classList.toggle("visible-on-mobile", showMini);
    el.miniPlayer.classList.toggle("hidden", !showMini);
    if (tabName === "playlist") {
      setLyricsExpanded(false);
    } else {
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
      if (typeof navigator.mediaSession.setPositionState === "function") {
        const dur = getSongDuration(currentSong());
        if (dur > 0) {
          navigator.mediaSession.setPositionState({
            duration: dur,
            playbackRate: state.playbackRate,
            position: Math.min(dur, Math.max(0, currentPlaybackPosition())),
          });
        }
      }
    } catch {}
  }

  function handlePlayToggle() {
    const song = currentSong();
    if (!song) return;
    ensureAudioContext(true);
    if (state.isLoading) return;
    if (Object.keys(state.buffers).length !== song.stems.length) {
      selectSong(state.currentIndex, { autoPlay: true });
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
    selectSong(nextIdx, { autoPlay: state.isPlaying });
  }

  function goNext() {
    ensureAudioContext(true);
    const nextIdx = (state.currentIndex + 1) % state.catalog.tracks.length;
    selectSong(nextIdx, { autoPlay: state.isPlaying });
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

    el.btnSpeedDown.addEventListener("click", () => stepPlaybackRate(-1));
    el.btnSpeedUp.addEventListener("click", () => stepPlaybackRate(1));
    el.btnSpeedReset.addEventListener("click", () => setPlaybackRate(1.0));

    el.btnMetronome.addEventListener("click", () => {
      const song = currentSong();
      if (!song?.metronome) return;
      ensureAudioContext(true);
      state.metronomeEnabled = !state.metronomeEnabled;
      updateMetronomeUI();
      if (state.metronomeEnabled && state.isPlaying) {
        startMetronomeScheduler(currentPlaybackPosition());
      } else if (!state.metronomeEnabled) {
        clearMetroTimers();
      }
      showToast(state.metronomeEnabled ? `Metrónomo activo (${song.metronome.bpm} BPM)` : "Metrónomo apagado");
    });

    el.btnQualityMp3.addEventListener("click", () => setAudioQuality("mp3"));
    el.btnQualityHifi.addEventListener("click", () => setAudioQuality("hifi"));

    el.btnLoopA.addEventListener("click", () => {
      const pos = currentPlaybackPosition();
      state.loopA = pos;
      if (state.loopB !== null && state.loopB <= state.loopA + 0.3) state.loopB = null;
      updateLoopUI();
      showToast(`Punto A: ${fmtTime(pos)}`);
    });

    el.btnLoopB.addEventListener("click", () => {
      const pos = currentPlaybackPosition();
      if (state.loopA === null) {
        state.loopA = Math.max(0, pos - 6);
      }
      if (pos <= state.loopA + 0.3) {
        showToast("El punto B debe ir después de A");
        return;
      }
      state.loopB = pos;
      updateLoopUI();
      showToast(`Bucle ${fmtTime(state.loopA)}–${fmtTime(state.loopB)}`);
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
      setBackNormalize(false, { silent: true });
      renderMixer(song);
      showToast("Todas al 100%");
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
    el.lyricsContainer.addEventListener("touchmove", markManualScroll, { passive: true });

    el.btnPhonetics.addEventListener("click", () => {
      state.showPhonetics = !state.showPhonetics;
      saveSimpleStorage(STORAGE_PHONETICS_KEY, state.showPhonetics ? "1" : "0");
      el.btnPhonetics.setAttribute("aria-pressed", state.showPhonetics ? "true" : "false");
      renderLyricsList();
      showToast(state.showPhonetics ? "Fonética activada" : "Letra original");
    });

    el.btnExpandLyrics.addEventListener("click", () => {
      setLyricsExpanded(!state.lyricsExpanded);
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
    el.btnCoverInfo.addEventListener("click", openMetadataModal);
    el.btnCloseMeta.addEventListener("click", closeMetadataModal);
    el.metaModal.addEventListener("click", (e) => {
      if (e.target === el.metaModal) closeMetadataModal();
    });

    if (isIOS && !isStandalone) {
      el.btnIosTip.classList.remove("hidden");
      const dismissed = loadSimpleStorage(STORAGE_BANNER_KEY) === "1";
      if (!dismissed) {
        el.iosBanner.classList.remove("hidden");
      }
      el.btnIosTip.addEventListener("click", () => {
        el.iosBanner.classList.toggle("hidden");
      });
    }
    el.btnCloseBanner.addEventListener("click", () => {
      el.iosBanner.classList.add("hidden");
      saveSimpleStorage(STORAGE_BANNER_KEY, "1");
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

  function initSnowCanvas() {
    const canvas = el.snowCanvas;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let dots = [];
    let crystals = [];

    function makeDot(randomY = false) {
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10,
        r: 2.0 + Math.random() * 2.5,
        vy: 17 + Math.random() * 22,
        drift: 8 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.78 + Math.random() * 0.2,
      };
    }

    function makeCrystal(randomY = false) {
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -20,
        r: 7 + Math.random() * 6.5,
        vy: 13 + Math.random() * 15,
        drift: 10 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.45),
        alpha: 0.74 + Math.random() * 0.24,
      };
    }

    function drawCrystal(c, xDraw) {
      ctx2d.save();
      ctx2d.translate(xDraw, c.y);
      ctx2d.rotate(c.rot);
      ctx2d.strokeStyle = `rgba(248, 252, 255, ${c.alpha.toFixed(2)})`;
      ctx2d.shadowColor = "rgba(26, 88, 148, 0.42)";
      ctx2d.shadowBlur = 5;
      ctx2d.lineWidth = 1.75;
      ctx2d.lineCap = "round";

      for (let i = 0; i < 6; i++) {
        ctx2d.rotate(Math.PI / 3);
        ctx2d.beginPath();
        ctx2d.moveTo(0, 0);
        ctx2d.lineTo(0, -c.r);
        const yB = -c.r * 0.58;
        const bSpan = c.r * 0.28;
        ctx2d.moveTo(0, yB);
        ctx2d.lineTo(-bSpan, yB - bSpan * 0.72);
        ctx2d.moveTo(0, yB);
        ctx2d.lineTo(bSpan, yB - bSpan * 0.72);
        ctx2d.stroke();
      }
      ctx2d.restore();
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      const dotTarget = width <= 880 ? 40 : 58;
      const crystalTarget = width <= 880 ? 12 : 18;
      while (dots.length < dotTarget) dots.push(makeDot(true));
      if (dots.length > dotTarget) dots.length = dotTarget;
      while (crystals.length < crystalTarget) crystals.push(makeCrystal(true));
      if (crystals.length > crystalTarget) crystals.length = crystalTarget;
    }

    let lastTs = performance.now();
    function frame(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      if (document.hidden) {
        ctx2d.clearRect(0, 0, width, height);
        requestAnimationFrame(frame);
        return;
      }

      const song = currentSong();
      const bpmNum = (parseFloat(song?.bpm) || 95) * state.playbackRate;
      const playBoost = state.isPlaying ? 1.0 + Math.min(0.85, bpmNum / 180) : 0.78;

      ctx2d.clearRect(0, 0, width, height);
      ctx2d.save();
      ctx2d.shadowColor = "rgba(28, 92, 152, 0.4)";
      ctx2d.shadowBlur = 5;
      for (let i = 0; i < dots.length; i++) {
        const f = dots[i];
        f.y += f.vy * playBoost * dt;
        f.phase += dt * 0.85;
        const xDraw = f.x + Math.sin(f.phase) * f.drift;
        if (f.y > height + 10) {
          dots[i] = makeDot(false);
          continue;
        }
        ctx2d.fillStyle = `rgba(248, 252, 255, ${f.alpha.toFixed(2)})`;
        ctx2d.beginPath();
        ctx2d.arc(xDraw, f.y, f.r, 0, Math.PI * 2);
        ctx2d.fill();
      }
      ctx2d.restore();

      for (let i = 0; i < crystals.length; i++) {
        const c = crystals[i];
        c.y += c.vy * playBoost * dt;
        c.phase += dt * 0.72;
        c.rot += c.rotSpeed * dt;
        const xDraw = c.x + Math.sin(c.phase) * c.drift;
        if (c.y > height + 20) {
          crystals[i] = makeCrystal(false);
          continue;
        }
        drawCrystal(c, xDraw);
      }

      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);
    requestAnimationFrame(frame);
  }

  function setupServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !sessionStorage.getItem("enp1_reloaded_v7")) {
        sessionStorage.setItem("enp1_reloaded_v7", "1");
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

  async function init() {
    wireEvents();
    updateSpeedUI();
    updateQualityUI();
    updateBackNormAttr();
    initSnowCanvas();
    setupServiceWorker();

    try {
      const [catResp, phonResp] = await Promise.all([
        fetch("./data/catalog.json", { cache: "no-cache" }),
        fetch("./data/phonetics.json", { cache: "no-cache" }).catch(() => null),
      ]);
      if (!catResp.ok) throw new Error(`HTTP ${catResp.status}`);
      state.catalog = await catResp.json();
      if (phonResp && phonResp.ok) {
        state.phonetics = await phonResp.json();
      }
      if (el.eventSubtitle) {
        el.eventSubtitle.textContent = "Liam Durán 508";
      }
      renderPlaylist();
      await selectSong(0, { autoPlay: false });
      requestAnimationFrame(tickLoop);
    } catch (err) {
      console.error(err);
      el.offlineNotice.classList.remove("hidden");
    }
  }

  init();
})();
