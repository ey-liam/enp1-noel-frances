const STORAGE_BACK_NORM_KEY = "enp1_noel_back_norm_v1";
const STORAGE_MIX_KEY = "enp1_noel_mix_v2";
const BACK_NORM_FRAME_SEC = 0.025;

export const SPEED_STEPS = [0.5, 0.65, 0.75, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.25, 1.5];

export function loadSimpleStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveSimpleStorage(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {}
}

export function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJsonStorage(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

export function createSoftLimiterShaper(ctx, knee, ceiling) {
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

export function computeBackNormCurve(audioBuffer) {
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

export class Deck {
  constructor(track, engine) {
    this.track = track;
    this.engine = engine;
    this.key = track.id;
    this.quality = track.hasHifi && engine.audioQuality === "hifi" ? "hifi" : "mp3";
    this.buffers = {};
    this.trimStart = 0;
    this.rawDuration = track.duration || 0;

    this.nodes = null;
    this.activeSources = [];
    this.segments = [];
    this.isPlaying = false;
    this.pausedOffset = 0;
    this.playGen = 0;
    this.disposed = false;

    this.backNormCurve = null;
    this.backNormTimerId = null;
    this.backNormMinCtxTime = 0;
    this.lastNormFrameIdx = -1;
    this.lastBackSoloState = null;

    this.metroTimerId = null;
    this.metroFlashTimers = [];
    this.lastMetroBeatIdx = -1;
  }

  hasBackStem() {
    return Boolean(this.track?.stems?.some((s) => s.key === "back"));
  }

  isLoaded(requireFull = false) {
    if (this.disposed) return false;
    const count = Object.keys(this.buffers).length;
    if (count !== this.track.stems.length) return false;
    if (requireFull && this.trimStart > 0.05) return false;
    return true;
  }

  effectiveDuration() {
    const bufs = Object.values(this.buffers);
    if (bufs.length > 0 && this.trimStart === 0) {
      return Math.min(...bufs.map((b) => b.duration));
    }
    return this.rawDuration;
  }

  applyQuickTrim(cueIn, cueOutQuick, mixTailSec = 16) {
    if (this.trimStart > 0 || !Object.keys(this.buffers).length) return;
    const dur = this.rawDuration;
    const t0 = Math.max(0, cueIn - 2.0);
    const t1 = Math.min(dur, cueOutQuick + mixTailSec + 2.0);
    if (dur - (t1 - t0) < 20.0) return;

    const firstBuf = Object.values(this.buffers)[0];
    const sr = firstBuf.sampleRate;
    const s0 = Math.max(0, Math.floor(t0 * sr));
    const ctx = this.engine.ctx;
    const trimmed = {};

    for (const [k, buf] of Object.entries(this.buffers)) {
      const s1 = Math.min(buf.length, Math.ceil(t1 * sr));
      const len = Math.max(sr, s1 - s0);
      const nb = ctx.createBuffer(buf.numberOfChannels, len, sr);
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        nb.getChannelData(ch).set(buf.getChannelData(ch).subarray(s0, s0 + len));
      }
      trimmed[k] = nb;
    }

    this.buffers = trimmed;
    this.trimStart = s0 / sr;
    this.backNormCurve = null;
  }

  ensureNodes() {
    if (this.nodes) return this.nodes;
    const ctx = this.engine.ctx;
    const stemGains = {};
    const trimGain = ctx.createGain();
    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = "lowshelf";
    bassShelf.frequency.value = 200;
    bassShelf.gain.value = 0;

    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 10;
    highpass.Q.value = 0.707;

    const deckFader = ctx.createGain();
    deckFader.gain.value = 1.0;

    trimGain.connect(bassShelf);
    bassShelf.connect(highpass);
    highpass.connect(deckFader);
    deckFader.connect(this.engine.masterGain);

    let backNormGain = null;
    let backSafetyShaper = null;

    for (const st of this.track.stems) {
      const gNode = ctx.createGain();
      gNode.gain.value = this.engine.getEffectiveStemGain(this.track, st.key);
      gNode.connect(trimGain);
      stemGains[st.key] = gNode;
      if (st.key === "back") {
        backNormGain = ctx.createGain();
        backNormGain.gain.value = 1.0;
        backSafetyShaper = createSoftLimiterShaper(ctx, 0.88, 0.958);
        if (backSafetyShaper) {
          backNormGain.connect(backSafetyShaper);
          backSafetyShaper.connect(gNode);
        } else {
          backNormGain.connect(gNode);
        }
      }
    }

    this.nodes = {
      stemGains,
      backNormGain,
      backSafetyShaper,
      trimGain,
      bassShelf,
      highpass,
      deckFader,
    };
    this.applyTrimGain();
    return this.nodes;
  }

  applyTrimGain(atTime = null) {
    if (!this.nodes) return;
    const ctx = this.engine.ctx;
    const t = atTime ?? ctx.currentTime;
    const gainDb = this.track.analysis?.gainDb || 0;
    const val = this.engine.levelVolume ? Math.pow(10, gainDb / 20) : 1.0;
    this.nodes.trimGain.gain.setTargetAtTime(val, t, 0.02);
  }

  applyStemGains() {
    if (!this.nodes || !this.engine.ctx) return;
    const now = this.engine.ctx.currentTime;
    for (const st of this.track.stems) {
      const node = this.nodes.stemGains[st.key];
      if (node) {
        node.gain.setTargetAtTime(this.engine.getEffectiveStemGain(this.track, st.key), now, 0.015);
      }
    }
  }

  ensureBackNormCurve() {
    if (this.backNormCurve) return this.backNormCurve;
    if (!this.buffers.back) return null;
    this.backNormCurve = computeBackNormCurve(this.buffers.back);
    return this.backNormCurve;
  }

  sampleBackNormGain(songSec) {
    if (!this.engine.backNormalize) return 1.0;
    const curveObj = this.ensureBackNormCurve();
    if (!curveObj || !curveObj.nFrames) return 1.0;
    const relSec = Math.max(0, songSec - this.trimStart);
    const fIdx = Math.max(0, Math.min(curveObj.nFrames - 1, relSec / curveObj.frameSec));
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(curveObj.nFrames - 1, i0 + 1);
    const frac = fIdx - i0;
    const baseGain = curveObj.curve[i0] * (1.0 - frac) + curveObj.curve[i1] * frac;
    return baseGain * this.engine.getBackNormScale(this.track);
  }

  clearBackNormTimer() {
    if (this.backNormTimerId !== null) {
      clearInterval(this.backNormTimerId);
      this.backNormTimerId = null;
    }
    this.lastNormFrameIdx = -1;
    this.backNormMinCtxTime = 0;
  }

  scheduleBackNormTicks() {
    if (!this.engine.backNormalize || !this.isPlaying || !this.nodes?.backNormGain) return;
    const curveObj = this.backNormCurve;
    if (!curveObj) return;

    const ctx = this.engine.ctx;
    const param = this.nodes.backNormGain.gain;
    const rate = this.currentRate();
    const frameSec = curveObj.frameSec;
    const curPos = this.currentSongTime();
    const dur = this.effectiveDuration();
    const lookaheadEnd = Math.min(dur, curPos + 0.30 * rate);

    const scale = this.engine.getBackNormScale(this.track);
    const maxK = Math.min(curveObj.nFrames - 1, Math.floor((lookaheadEnd - this.trimStart) / frameSec));
    const minK = Math.max(0, this.lastNormFrameIdx + 1);
    const floorTime = Math.max(ctx.currentTime, this.backNormMinCtxTime || 0) + 0.001;

    for (let k = minK; k <= maxK; k++) {
      const frameSongPos = this.trimStart + k * frameSec;
      const whenCtx = this.ctxTimeAt(frameSongPos);
      if (whenCtx <= floorTime) {
        this.lastNormFrameIdx = k;
        continue;
      }
      param.linearRampToValueAtTime(curveObj.curve[k] * scale, whenCtx);
      this.lastNormFrameIdx = k;
    }
  }

  startBackNormScheduler(fromSongPos, anchorCtxTime, isLiveToggle = false) {
    this.clearBackNormTimer();
    const ctx = this.engine.ctx;
    const gNode = this.nodes?.backNormGain;
    if (!ctx || !gNode || !this.hasBackStem()) return;

    const param = gNode.gain;
    const now = ctx.currentTime;

    if (!this.engine.backNormalize) {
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

    if (!this.isPlaying) return;
    const curveObj = this.ensureBackNormCurve();
    if (!curveObj) return;

    this.lastBackSoloState = this.engine.isBackSoloed(this.track);

    if (isLiveToggle) {
      const curVal = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(curVal, now);
      const rampEndCtx = now + 0.03;
      const rampEndSongPos = this.songTimeAt(rampEndCtx);
      const targetGain = this.sampleBackNormGain(rampEndSongPos);
      param.linearRampToValueAtTime(targetGain, rampEndCtx);
      this.backNormMinCtxTime = rampEndCtx;
      this.lastNormFrameIdx = Math.floor((rampEndSongPos - this.trimStart) / curveObj.frameSec);
    } else {
      const t0 = Math.max(now, anchorCtxTime || now);
      const curVal = param.value;
      param.cancelScheduledValues(now);
      const initGain = this.sampleBackNormGain(fromSongPos);
      if (t0 > now + 0.002) {
        param.setValueAtTime(curVal, now);
        param.setValueAtTime(initGain, t0);
      } else {
        param.setValueAtTime(initGain, now);
      }
      this.backNormMinCtxTime = t0;
      this.lastNormFrameIdx = Math.floor((fromSongPos - this.trimStart) / curveObj.frameSec);
    }

    this.scheduleBackNormTicks();
    this.backNormTimerId = setInterval(() => this.scheduleBackNormTicks(), 40);
  }

  clearMetroTimers() {
    if (this.metroTimerId !== null) {
      clearInterval(this.metroTimerId);
      this.metroTimerId = null;
    }
    for (const tid of this.metroFlashTimers) clearTimeout(tid);
    this.metroFlashTimers = [];
    this.engine.onMetronomeFlash?.(false, false);
  }

  scheduleMetronomeTick() {
    if (!this.engine.metronomeEnabled || !this.isPlaying || !this.engine.ctx) return;
    if (this.engine.activeDeck !== this) return;
    const metro = this.track?.metronome;
    if (!metro || !metro.bpm) return;

    const ctx = this.engine.ctx;
    const periodSong = 60.0 / metro.bpm;
    const rate = this.currentRate();
    const curPos = this.currentSongTime();
    const dur = this.effectiveDuration();
    const lookaheadEnd = Math.min(dur, curPos + 0.12 * rate);

    const minK = Math.max(0, Math.ceil((curPos - 0.015 - metro.offset) / periodSong));
    const maxK = Math.floor((lookaheadEnd - metro.offset) / periodSong);

    for (let k = minK; k <= maxK; k++) {
      if (k <= this.lastMetroBeatIdx) continue;
      const beatSongPos = metro.offset + k * periodSong;
      const whenCtx = this.ctxTimeAt(beatSongPos);
      if (whenCtx < ctx.currentTime - 0.02) continue;

      this.lastMetroBeatIdx = k;
      const bar = metro.beatsPerBar || 4;
      const isDownbeat = ((k % bar) + bar) % bar === 0;
      const fireCtx = Math.max(ctx.currentTime, whenCtx);
      triggerWoodblockClick(ctx, fireCtx, isDownbeat);

      const delayMs = Math.max(0, (fireCtx - ctx.currentTime) * 1000);
      const tOn = setTimeout(() => {
        if (!this.engine.metronomeEnabled || !this.isPlaying) return;
        this.engine.onMetronomeFlash?.(true, isDownbeat);
        const tOff = setTimeout(() => this.engine.onMetronomeFlash?.(false, false), 95);
        this.metroFlashTimers.push(tOff);
      }, delayMs);
      this.metroFlashTimers.push(tOn);
    }
  }

  startMetronomeScheduler(fromSongPos) {
    this.clearMetroTimers();
    const metro = this.track?.metronome;
    if (!this.engine.metronomeEnabled || !metro || !this.isPlaying) return;
    const periodSong = 60.0 / metro.bpm;
    this.lastMetroBeatIdx = Math.floor((fromSongPos - metro.offset) / periodSong) - 1;
    this.scheduleMetronomeTick();
    this.metroTimerId = setInterval(() => this.scheduleMetronomeTick(), 25);
  }

  songTimeAt(ctxTime) {
    const dur = this.effectiveDuration();
    if (!this.isPlaying || !this.segments.length) {
      return Math.min(this.pausedOffset, dur);
    }
    if (ctxTime <= this.segments[0].ctxTime) {
      return Math.min(this.segments[0].songTime, dur);
    }
    let seg = this.segments[0];
    for (let i = 1; i < this.segments.length; i++) {
      if (this.segments[i].ctxTime <= ctxTime) seg = this.segments[i];
      else break;
    }
    return Math.min(dur, seg.songTime + Math.max(0, ctxTime - seg.ctxTime) * seg.rate);
  }

  ctxTimeAt(songTime) {
    if (!this.segments.length) return this.engine.ctx ? this.engine.ctx.currentTime : 0;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const next = this.segments[i + 1];
      if (!next || songTime <= next.songTime) {
        return seg.ctxTime + (songTime - seg.songTime) / Math.max(0.05, seg.rate);
      }
    }
    const last = this.segments[this.segments.length - 1];
    return last.ctxTime + (songTime - last.songTime) / Math.max(0.05, last.rate);
  }

  currentSongTime() {
    if (!this.engine.ctx) return this.pausedOffset;
    return this.songTimeAt(this.engine.ctx.currentTime);
  }

  currentRate(ctxTime = null) {
    if (!this.segments.length) return this.engine.playbackRate || 1.0;
    const t = ctxTime ?? (this.engine.ctx ? this.engine.ctx.currentTime : 0);
    let seg = this.segments[0];
    for (let i = 1; i < this.segments.length; i++) {
      if (this.segments[i].ctxTime <= t) seg = this.segments[i];
      else break;
    }
    return seg.rate;
  }

  scheduleRateSteps(steps) {
    if (!steps.length || !this.activeSources.length) return;
    for (const st of steps) {
      // Compute songTime at st.ctxTime before truncating
      const songAt = st.songTime ?? this.songTimeAt(st.ctxTime);
      this.segments = this.segments.filter((s) => s.ctxTime < st.ctxTime - 1e-4);
      this.segments.push({ ctxTime: st.ctxTime, songTime: songAt, rate: st.rate });
      for (const src of this.activeSources) {
        try {
          src.playbackRate.setValueAtTime(st.rate, st.ctxTime);
        } catch {}
      }
    }
  }

  setImmediateRate(nextRate) {
    const ctx = this.engine.ctx;
    if (!ctx || !this.isPlaying) return;
    const anchor = Math.max(ctx.currentTime, this.segments[0]?.ctxTime || ctx.currentTime);
    const posAtAnchor = this.songTimeAt(anchor);
    this.segments = [{ ctxTime: anchor, songTime: posAtAnchor, rate: nextRate }];
    for (const src of this.activeSources) {
      try {
        src.playbackRate.cancelScheduledValues(anchor);
        src.playbackRate.setValueAtTime(nextRate, anchor);
      } catch {}
    }
    this.startMetronomeScheduler(posAtAnchor);
    if (this.engine.backNormalize && this.hasBackStem()) {
      this.startBackNormScheduler(posAtAnchor, anchor, anchor <= ctx.currentTime + 0.002);
    }
  }

  stopSourcesOnly() {
    this.playGen += 1;
    this.clearMetroTimers();
    this.clearBackNormTimer();
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    this.activeSources = [];
  }

  startAt(whenCtx, fromOffsetSong, initialRate = 1.0, onNaturalEnd = null) {
    if (this.disposed) return;
    const ctx = this.engine.ctx;
    const nodes = this.ensureNodes();
    this.stopSourcesOnly();

    const dur = this.effectiveDuration();
    const safeOffset = Math.max(this.trimStart, Math.min(fromOffsetSong, Math.max(this.trimStart, dur - 0.05)));
    const bufOffset = Math.max(0, safeOffset - this.trimStart);

    this.playGen += 1;
    const myGen = this.playGen;
    this.isPlaying = true;
    this.pausedOffset = safeOffset;
    this.segments = [{ ctxTime: whenCtx, songTime: safeOffset, rate: initialRate }];

    this.track.stems.forEach((st, idx) => {
      const buf = this.buffers[st.key];
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(initialRate, Math.max(ctx.currentTime, whenCtx));
      if (st.key === "back" && nodes.backNormGain) {
        if (this.engine.backNormalize) this.ensureBackNormCurve();
        src.connect(nodes.backNormGain);
      } else {
        src.connect(nodes.stemGains[st.key]);
      }

      if (idx === 0 && onNaturalEnd) {
        src.onended = () => {
          if (myGen !== this.playGen || !this.isPlaying || this.disposed) return;
          onNaturalEnd();
        };
      }
      src.start(whenCtx, bufOffset);
      this.activeSources.push(src);
    });

    this.startMetronomeScheduler(safeOffset);
    this.startBackNormScheduler(safeOffset, whenCtx, false);
  }

  pause() {
    if (!this.isPlaying) return;
    const pos = this.currentSongTime();
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.pausedOffset = pos;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSourcesOnly();
    this.isPlaying = false;
    if (this.nodes) {
      const { stemGains, backNormGain, backSafetyShaper, trimGain, bassShelf, highpass, deckFader } = this.nodes;
      for (const g of Object.values(stemGains)) {
        try { g.disconnect(); } catch {}
      }
      for (const n of [backNormGain, backSafetyShaper, trimGain, bassShelf, highpass, deckFader]) {
        if (n) {
          try { n.disconnect(); } catch {}
        }
      }
      this.nodes = null;
    }
    this.buffers = {};
    this.backNormCurve = null;
  }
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

function decodeAudioCompat(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
    if (p && typeof p.then === "function") {
      p.then(resolve).catch(reject);
    }
  });
}

async function fetchArrayBufferWithProgress(url, signal, onProgress) {
  const resp = await fetch(url, { signal });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar ${url}`);
  const total = parseInt(resp.headers.get("Content-Length") || "0", 10);
  if (!resp.body || !resp.body.getReader || !total) {
    const ab = await resp.arrayBuffer();
    onProgress?.(1);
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
    onProgress?.(Math.min(1, loaded / total));
  }
  const out = new Uint8Array(loaded);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out.buffer;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterSafetyShaper = null;
    this.unlocked = false;

    this.decks = new Map();
    this.activeDeck = null;
    this.pendingLoadAborts = new Map();
    this.loadGen = 0;

    this.audioQuality = loadSimpleStorage("enp1_noel_quality_v1") === "hifi" ? "hifi" : "mp3";
    this.backNormalize = loadSimpleStorage(STORAGE_BACK_NORM_KEY) === "1";
    this.levelVolume = loadSimpleStorage("enp1_noel_level_v1") !== "0";
    this.metronomeEnabled = false;
    this.playbackRate = 1.0;
    this.mixBySong = loadJsonStorage(STORAGE_MIX_KEY, {});

    this.transition = null;
    this.transGen = 0;
    this.fadeEndTimer = null;

    this.onMetronomeFlash = null;
    this.onTransitionSwitch = null;
    this.onTransitionComplete = null;
    this.onTrackEnded = null;
    this.onLoadProgress = null;
  }

  ensureContext(fromUserGesture = false) {
    if (fromUserGesture) {
      try {
        if (navigator.audioSession) {
          navigator.audioSession.type = "playback";
        }
      } catch {}
    }

    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;
      this.masterSafetyShaper = createSoftLimiterShaper(this.ctx, 0.90, 0.985);
      if (this.masterSafetyShaper) {
        this.masterGain.connect(this.masterSafetyShaper);
        this.masterSafetyShaper.connect(this.ctx.destination);
      } else {
        this.masterGain.connect(this.ctx.destination);
      }
    }

    if (fromUserGesture && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    if (fromUserGesture && !this.unlocked) {
      try {
        const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 44100);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {}
    }
    return this.ctx;
  }

  getSongMix(song) {
    const saved = this.mixBySong[song.id] || {};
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

  saveSongMix(song, mix) {
    this.mixBySong[song.id] = mix;
    saveJsonStorage(STORAGE_MIX_KEY, this.mixBySong);
  }

  getEffectiveStemGain(song, stemKey) {
    const mix = this.getSongMix(song);
    const st = mix[stemKey];
    if (!st) return 1.0;
    return st.enabled ? st.gainPct / 100 : 0;
  }

  isBackSoloed(song) {
    if (!song?.stems?.some((s) => s.key === "back")) return false;
    const mix = this.getSongMix(song);
    const b = mix.back;
    if (!b || !b.enabled || b.gainPct <= 0) return false;
    return song.stems.every((st) => {
      if (st.key === "back") return true;
      const m = mix[st.key];
      return !m || !m.enabled || m.gainPct <= 0;
    });
  }

  getBackNormScale(song) {
    return this.isBackSoloed(song) ? 1.0 : 0.75;
  }

  setBackNormalize(enabled) {
    this.backNormalize = Boolean(enabled);
    saveSimpleStorage(STORAGE_BACK_NORM_KEY, this.backNormalize ? "1" : "0");
    const deck = this.activeDeck;
    if (deck && deck.hasBackStem() && deck.isPlaying && this.ctx) {
      deck.startBackNormScheduler(deck.currentSongTime(), this.ctx.currentTime, true);
    }
  }

  setLevelVolume(enabled) {
    this.levelVolume = Boolean(enabled);
    saveSimpleStorage("enp1_noel_level_v1", this.levelVolume ? "1" : "0");
    for (const deck of this.decks.values()) {
      deck.applyTrimGain();
    }
  }

  cancelTransitionTimers() {
    this.transGen += 1;
    if (this.fadeEndTimer) {
      clearTimeout(this.fadeEndTimer);
      this.fadeEndTimer = null;
    }
    if (this.transition) {
      if (this.transition.midTimer) clearTimeout(this.transition.midTimer);
      if (this.transition.endTimer) clearTimeout(this.transition.endTimer);
      this.transition = null;
    }
  }

  enforceMaxDecks(keepIds = []) {
    const keepSet = new Set(keepIds.filter(Boolean));
    for (const [id, deck] of this.decks.entries()) {
      if (!keepSet.has(id) && !deck.isPlaying) {
        deck.dispose();
        this.decks.delete(id);
      }
    }
    while (this.decks.size > 2) {
      let removed = false;
      for (const [id, deck] of this.decks.entries()) {
        if (!keepSet.has(id)) {
          deck.dispose();
          this.decks.delete(id);
          removed = true;
          break;
        }
      }
      if (!removed) break;
    }
  }

  abortAllLoads() {
    for (const ac of this.pendingLoadAborts.values()) {
      try { ac.abort(); } catch {}
    }
    this.pendingLoadAborts.clear();
  }

  async loadDeck(track, opts = {}) {
    const {
      trimQuick = false,
      quickMixTail = 16,
      fromGesture = false,
      keepOtherId = null,
      emitProgress = true,
      signal: extSignal = null,
    } = opts;

    const wantQuality = track.hasHifi && this.audioQuality === "hifi" ? "hifi" : "mp3";
    const existing = this.decks.get(track.id);
    if (existing && existing.quality === wantQuality && existing.isLoaded(!trimQuick)) {
      if (trimQuick && track.analysis) {
        existing.applyQuickTrim(track.analysis.cueIn, track.analysis.cueOutQuick, quickMixTail);
      }
      return existing;
    }

    if (existing) {
      existing.dispose();
      this.decks.delete(track.id);
    }

    this.enforceMaxDecks([this.activeDeck?.key, keepOtherId, track.id]);

    const prevAbort = this.pendingLoadAborts.get(track.id);
    if (prevAbort) prevAbort.abort();
    const ac = new AbortController();
    this.pendingLoadAborts.set(track.id, ac);
    if (extSignal) {
      extSignal.addEventListener("abort", () => ac.abort(), { once: true });
    }

    const ctx = this.ensureContext(fromGesture);
    const deck = new Deck(track, this);
    const stemProgress = new Array(track.stems.length).fill(0);

    try {
      const pairs = await Promise.all(
        track.stems.map(async (st, idx) => {
          const onProg = (frac) => {
            stemProgress[idx] = frac * 0.8;
            if (emitProgress) {
              const avg = stemProgress.reduce((a, b) => a + b, 0) / track.stems.length;
              this.onLoadProgress?.(Math.max(4, Math.min(100, Math.round(avg * 100))));
            }
          };
          const rawUrl = wantQuality === "hifi" && st.srcHifi ? st.srcHifi : st.src;
          const fetchUrl = /^(https?:)?\/\//.test(rawUrl) ? rawUrl : `./${rawUrl}`;
          let ab;
          try {
            ab = await fetchArrayBufferWithProgress(fetchUrl, ac.signal, onProg);
          } catch (err) {
            if (ac.signal.aborted || fetchUrl === `./${st.src}`) throw err;
            deck.quality = "mp3";
            ab = await fetchArrayBufferWithProgress(`./${st.src}`, ac.signal, onProg);
          }
          if (ac.signal.aborted) return null;
          const decoded = await decodeAudioCompat(ctx, ab);
          stemProgress[idx] = 1.0;
          if (emitProgress) {
            const avg = stemProgress.reduce((a, b) => a + b, 0) / track.stems.length;
            this.onLoadProgress?.(Math.max(4, Math.min(100, Math.round(avg * 100))));
          }
          return [st.key, decoded];
        })
      );

      if (ac.signal.aborted) return null;
      this.pendingLoadAborts.delete(track.id);

      for (const p of pairs) {
        if (p) deck.buffers[p[0]] = p[1];
      }
      if (trimQuick && track.analysis) {
        deck.applyQuickTrim(track.analysis.cueIn, track.analysis.cueOutQuick, quickMixTail);
      }

      this.decks.set(track.id, deck);
      this.enforceMaxDecks([this.activeDeck?.key, keepOtherId, track.id]);
      return deck;
    } catch (err) {
      this.pendingLoadAborts.delete(track.id);
      if (err.name === "AbortError") return null;
      throw err;
    }
  }

  playDeck(deck, offsetSongSec = 0, rate = 1.0, fadeInSec = 0, cfg = null) {
    const ctx = this.ensureContext(true);
    this.cancelTransitionTimers();

    for (const [id, d] of this.decks.entries()) {
      if (id !== deck.key) {
        d.pause();
        d.dispose();
        this.decks.delete(id);
      }
    }

    this.activeDeck = deck;
    const nodes = deck.ensureNodes();
    deck.resetMixNodesToNeutral?.(ctx, this.levelVolume);
    nodes.bassShelf.gain.setValueAtTime(0, ctx.currentTime);
    nodes.highpass.frequency.setValueAtTime(10, ctx.currentTime);
    deck.applyTrimGain(ctx.currentTime);

    const when = ctx.currentTime + 0.05;
    if (fadeInSec > 0) {
      nodes.deckFader.gain.setValueAtTime(0.0001, ctx.currentTime);
      nodes.deckFader.gain.linearRampToValueAtTime(1.0, when + fadeInSec);
    } else {
      nodes.deckFader.gain.setValueAtTime(1.0, ctx.currentTime);
    }

    deck.startAt(when, offsetSongSec, rate, () => {
      if (this.activeDeck === deck) {
        this.onTrackEnded?.(deck);
      }
    });

    if (cfg?.finalRamp && deck.track.id === cfg.finalRamp.trackId) {
      this.scheduleFinalRampOnDeck(deck, cfg.finalRamp);
    }
  }

  scheduleFinalRampOnDeck(deck, rampCfg) {
    const an = deck.track.analysis;
    if (!an || an.rampStart == null) return;
    const bar = 4 * 60 / Math.max(40, an.bpm);
    const stepPerBar = rampCfg.stepPerBar || 0.01;
    const maxRate = rampCfg.maxRate || 1.12;
    const curPos = deck.currentSongTime();

    const firstStepSong = Math.max(an.rampStart, deck.track.analysis.beat0 + Math.ceil((curPos - an.beat0) / bar) * bar);
    let songCursor = firstStepSong;
    let ctxCursor = deck.ctxTimeAt(songCursor);
    let curRate = deck.currentRate(ctxCursor);

    const steps = [];
    while (songCursor < an.cueOutQuick - bar * 0.5 && curRate < maxRate - 0.001) {
      const nextRate = Math.min(maxRate, Number((curRate + stepPerBar).toFixed(3)));
      steps.push({ ctxTime: ctxCursor, songTime: songCursor, rate: nextRate });
      const dtReal = bar / nextRate;
      songCursor += bar;
      ctxCursor += dtReal;
      curRate = nextRate;
    }
    if (steps.length) {
      deck.scheduleRateSteps(steps);
    }
  }

  scheduleTempoReturnSteps(deck, rateIn, bars = 16, stopSongTime = Infinity) {
    if (Math.abs(rateIn - 1.0) <= 0.002) return;
    const bpm = deck.track.analysis?.bpm || 110;
    const bar = 4 * 60 / bpm;
    let songCursor = deck.songTimeAt(this.ctx.currentTime);
    const startSeg = deck.segments[deck.segments.length - 1];
    songCursor = Math.max(songCursor, startSeg.songTime);

    const steps = [];
    let ctxCursor = startSeg.ctxTime;
    let prevRate = rateIn;
    for (let b = 1; b <= bars; b++) {
      const nextSong = songCursor + bar;
      if (nextSong >= stopSongTime - bar) break;
      ctxCursor += bar / prevRate;
      const frac = b / bars;
      const nextRate = rateIn + (1.0 - rateIn) * frac;
      steps.push({ ctxTime: ctxCursor, songTime: nextSong, rate: nextRate });
      songCursor = nextSong;
      prevRate = nextRate;
    }
    if (steps.length) deck.scheduleRateSteps(steps);
  }

  scheduleTransition(outDeck, inDeck, cfg, opts = {}) {
    if (!this.ctx || !outDeck || !inDeck || outDeck.disposed || inDeck.disposed) return null;
    this.cancelTransitionTimers();
    const myGen = ++this.transGen;
    const ctx = this.ctx;
    const outAn = outDeck.track.analysis;
    const inAn = inDeck.track.analysis;
    const barOut = 4 * 60 / Math.max(40, outAn.bpm);

    // 1. Compute incoming rate & crossfade length
    const outCurRate = outDeck.currentRate();
    const bpmOutEff = outAn.bpm * outCurRate;
    const rawR = bpmOutEff / Math.max(40, inAn.bpm);
    const bestR = [rawR, rawR * 2, rawR * 0.5].reduce((best, cand) =>
      Math.abs(cand - 1) < Math.abs(best - 1) ? cand : best
    );
    const bothSync = Boolean(outAn.beatSync && inAn.beatSync);
    const maxStretch = cfg.maxStretch ?? 0.08;
    const isMatched = bothSync && Math.abs(bestR - 1) <= maxStretch;
    const rateIn = isMatched ? bestR : 1.0;

    let L = isMatched ? (cfg.bars || 8) : Math.min(cfg.bars || 8, 4);
    const curPos = outDeck.currentSongTime();
    let Tout = cfg.segment === "quick" ? outAn.cueOutQuick : outAn.cueOutFull;
    if (Tout > outDeck.effectiveDuration()) Tout = outDeck.effectiveDuration();

    let Ts;
    if (opts.immediate) {
      // Snap to next downbeat >= curPos + 0.08s
      const nBeat = outAn.beat0 + Math.ceil((curPos + 0.08 - outAn.beat0) / barOut) * barOut;
      Ts = Math.max(curPos + 0.06, Math.min(nBeat, Math.max(curPos + 0.06, outDeck.effectiveDuration() - L * barOut - 0.1)));
      // Keep crossfade within remaining audio
      const maxBarsAvail = Math.max(1, Math.floor((outDeck.effectiveDuration() - Ts - 0.15) / barOut));
      L = Math.max(1, Math.min(L, maxBarsAvail));
    } else {
      Ts = Tout - L * barOut;
      if (Ts < curPos + 0.05) {
        const nextDb = outAn.beat0 + Math.ceil((curPos + 0.06 - outAn.beat0) / barOut) * barOut;
        Ts = Math.min(nextDb, Math.max(curPos + 0.05, Tout - barOut));
        L = Math.max(1, Math.min(L, Math.round((Tout - Ts) / barOut) || 2));
      }
    }

    const tStart = Math.max(ctx.currentTime + 0.05, outDeck.ctxTimeAt(Ts));
    const crossfadeSongDur = L * barOut;
    const crossfadeReal = Math.max(0.8, crossfadeSongDur / outCurRate);
    const tEnd = tStart + crossfadeReal;
    const tMid = tStart + crossfadeReal * 0.5;

    // 2. Prepare incoming deck starting right at tStart
    const inNodes = inDeck.ensureNodes();
    const outNodes = outDeck.ensureNodes();
    inDeck.applyTrimGain(tStart);
    outDeck.applyTrimGain(tStart);

    const inOffset = cfg.segment === "quick" ? (inAn.cueIn || 0) : 0;
    inDeck.startAt(tStart, inOffset, rateIn, () => {
      if (this.activeDeck === inDeck) {
        this.onTrackEnded?.(inDeck);
      }
    });

    // 3. Equal-power 32 linear ramps (zero setValueCurveAtTime)
    const nSteps = 32;
    outNodes.deckFader.gain.cancelScheduledValues(tStart);
    outNodes.deckFader.gain.setValueAtTime(1.0, tStart);
    inNodes.deckFader.gain.cancelScheduledValues(tStart);
    inNodes.deckFader.gain.setValueAtTime(0.0001, tStart);

    for (let k = 1; k <= nSteps; k++) {
      const frac = k / nSteps;
      const tk = tStart + crossfadeReal * frac;
      const outG = Math.max(0.0001, Math.cos(frac * Math.PI * 0.5));
      const inG = Math.max(0.0001, Math.sin(frac * Math.PI * 0.5));
      outNodes.deckFader.gain.linearRampToValueAtTime(outG, tk);
      inNodes.deckFader.gain.linearRampToValueAtTime(inG, tk);
    }

    // 4. EQ Swap & Outgoing Highpass Sweep
    if (cfg.eqSwap) {
      inNodes.bassShelf.gain.cancelScheduledValues(tStart);
      inNodes.bassShelf.gain.setValueAtTime(-24, tStart);
      outNodes.bassShelf.gain.cancelScheduledValues(tStart);
      outNodes.bassShelf.gain.setValueAtTime(0, tStart);

      const beatSwapSec = Math.min(0.55, 60 / (inAn.bpm * rateIn));
      inNodes.bassShelf.gain.setValueAtTime(-24, tMid);
      inNodes.bassShelf.gain.linearRampToValueAtTime(0, tMid + beatSwapSec);
      outNodes.bassShelf.gain.setValueAtTime(0, tMid);
      outNodes.bassShelf.gain.linearRampToValueAtTime(-24, tMid + beatSwapSec);

      const hpStart = Math.max(tStart, tEnd - (2 * barOut) / outCurRate);
      outNodes.highpass.frequency.cancelScheduledValues(tStart);
      outNodes.highpass.frequency.setValueAtTime(10, tStart);
      outNodes.highpass.frequency.setValueAtTime(10, hpStart);
      outNodes.highpass.frequency.linearRampToValueAtTime(600, tEnd);
    } else {
      inNodes.bassShelf.gain.setValueAtTime(0, tStart);
      outNodes.highpass.frequency.setValueAtTime(10, tStart);
    }

    // 5. Carry or return incoming tempo after crossfade ends
    if (!cfg.carryTempo && Math.abs(rateIn - 1.0) > 0.002) {
      const inStopBound = cfg.segment === "quick" ? inAn.cueOutQuick : inAn.cueOutFull;
      // Schedule from tEnd (when deck is already playing at rateIn)
      const songAtEnd = inOffset + crossfadeReal * rateIn;
      const barIn = 4 * 60 / inAn.bpm;
      let sc = songAtEnd;
      let cc = tEnd;
      let pr = rateIn;
      const rSteps = [];
      for (let b = 1; b <= 16; b++) {
        const ns = sc + barIn;
        if (ns >= inStopBound - barIn) break;
        cc += barIn / pr;
        const nr = rateIn + (1.0 - rateIn) * (b / 16);
        rSteps.push({ ctxTime: cc, songTime: ns, rate: nr });
        sc = ns;
        pr = nr;
      }
      if (rSteps.length) inDeck.scheduleRateSteps(rSteps);
    }

    if (cfg.finalRamp && inDeck.track.id === cfg.finalRamp.trackId) {
      this.scheduleFinalRampOnDeck(inDeck, cfg.finalRamp);
    }

    // 6. Switch UI at tMid & cleanup outDeck cleanly right after tEnd
    const midDelay = Math.max(0, (tMid - ctx.currentTime) * 1000);
    const endDelay = Math.max(midDelay + 60, (tEnd - ctx.currentTime) * 1000 + 80);

    const midTimer = setTimeout(() => {
      if (myGen !== this.transGen) return;
      this.activeDeck = inDeck;
      this.onTransitionSwitch?.(inDeck, outDeck);
    }, midDelay);

    const endTimer = setTimeout(() => {
      if (myGen !== this.transGen) return;
      this.transition = null;
      if (outDeck !== inDeck && !outDeck.disposed) {
        outDeck.pause();
        outDeck.dispose();
        this.decks.delete(outDeck.key);
      }
      this.activeDeck = inDeck;
      this.onTransitionComplete?.(inDeck);
    }, endDelay);

    this.transition = { outDeck, inDeck, Ts, tStart, tMid, tEnd, midTimer, endTimer, gen: myGen };
    return this.transition;
  }

  scheduleOutroFadeOut(deck, fadeSec, onComplete) {
    if (!this.ctx || !deck || deck.disposed) return;
    if (this.fadeEndTimer) clearTimeout(this.fadeEndTimer);
    const now = this.ctx.currentTime;
    const fader = deck.ensureNodes().deckFader.gain;
    const curVal = fader.value;
    fader.cancelScheduledValues(now);
    fader.setValueAtTime(curVal, now);
    fader.linearRampToValueAtTime(0.0001, now + fadeSec);
    this.fadeEndTimer = setTimeout(() => {
      this.fadeEndTimer = null;
      deck.pause();
      onComplete?.();
    }, Math.round(fadeSec * 1000) + 40);
  }

  stopAll() {
    this.abortAllLoads();
    this.cancelTransitionTimers();
    for (const d of this.decks.values()) {
      d.pause();
    }
  }
}
