const STORAGE_BACK_NORM_KEY = "enp1_noel_back_norm_v1";
const STORAGE_MIX_KEY = "enp1_noel_mix_v2";
const BACK_NORM_FRAME_SEC = 0.025;

export const isIOSDevice =
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const isAndroidDevice =
  typeof navigator !== "undefined" &&
  (/Android/i.test(navigator.userAgent) ||
    (typeof window !== "undefined" &&
      new URLSearchParams(window.location?.search || "").get("android") === "1"));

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

const FX_LABELS = {
  club: "Club · tempo unido",
  echo: "Eco · tempo unido",
  smooth: "Mezcla larga · tempo unido",
  muffle_reverb_bridge: "Puente ahogado · reverb",
  echo_wash_cut: "Puente ahogado · reverb",
  smooth_bridge: "Puente suave",
};

function yieldToMainThread() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function computeBackNormCurveAsync(audioBuffer, isCancelled = () => false) {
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

  let lastYield = performance.now();
  for (let i = 0; i < nFrames; i++) {
    if (isCancelled()) return null;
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
    if ((i & 255) === 255 && performance.now() - lastYield > 8) {
      await yieldToMainThread();
      lastYield = performance.now();
    }
  }

  if (isCancelled()) return null;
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
    this.waveformPeaks = {};
    this.trimStart = 0;
    this.isQuickTrimmed = false;
    this.rawDuration = track.duration || 0;
    this.decodedDuration = 0;
    this.loadedStemCount = 0;
    this.buffersReleased = false;
    this.trimmedEnd = this.rawDuration;

    this.nodes = null;
    this.activeSources = [];
    this.stretchNode = null;
    this.stretchLoaded = false;
    this.stretchNodePromise = null;
    this.onEndedCallback = null;
    this.segments = [];
    this.isPlaying = false;
    this.pausedOffset = 0;
    this.playGen = 0;
    this.disposed = false;

    this.backNormCurve = null;
    this.backNormPromise = null;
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

  async prepareWaveformPeaks(bucketCount = 0) {
    if (this.disposed) return;
    try {
      const dur = Math.max(1, this.decodedDuration || this.rawDuration || 180);
      const resolvedBuckets = bucketCount > 0
        ? bucketCount
        : Math.min(10800, Math.max(3200, Math.round(dur * 40)));
      const visualStems = new Set(["lead", "back", "inst", "mix"]);
      for (const stem of this.track?.stems || []) {
        if (!visualStems.has(stem.key)) continue;
        const audio = this.buffers[stem.key];
        if (!audio?.length) continue;

        const channels = Math.min(2, audio.numberOfChannels || 1);
        const left = audio.getChannelData(0);
        const right = channels > 1 ? audio.getChannelData(1) : null;
        const frameCount = Math.min(audio.length, Math.floor(audio.sampleRate * (this.decodedDuration || audio.duration)));
        if (!frameCount) continue;
        const peaks = new Float32Array(resolvedBuckets);
        const samplesPerBucket = frameCount / resolvedBuckets;
        for (let bucket = 0; bucket < resolvedBuckets; bucket++) {
          const start = Math.floor(bucket * samplesPerBucket);
          const end = Math.min(frameCount, Math.max(start + 1, Math.floor((bucket + 1) * samplesPerBucket)));
          const stride = Math.max(1, Math.floor((end - start) / 128));
          let peak = 0;
          for (let i = start; i < end; i += stride) {
            const l = Math.abs(left[i] || 0);
            const r = right ? Math.abs(right[i] || 0) : 0;
            if (l > peak) peak = l;
            if (r > peak) peak = r;
          }
          peaks[bucket] = peak;
          if (bucket > 0 && bucket % 512 === 0) await yieldToMainThread();
          if (this.disposed) return;
        }

        const ordered = Array.from(peaks).sort((a, b) => a - b);
        const scale = Math.max(0.008, ordered[Math.floor(ordered.length * 0.95)] || 0);
        for (let i = 0; i < peaks.length; i++) {
          peaks[i] = Math.min(1, peaks[i] / scale);
        }
        this.waveformPeaks[stem.key] = peaks;
      }
    } catch {
      // Ignora buffers atípicos sin interrumpir la carga del tema
    }
  }

  isLoaded(requireFull = false, minEndSec = 0) {
    if (this.disposed) return false;
    const need = this.track?.stems?.length || 0;
    const count = this.stretchLoaded ? this.loadedStemCount : Object.keys(this.buffers).length;
    if (count !== need) return false;
    if (requireFull && (this.isQuickTrimmed || this.trimStart > 0.05)) return false;
    if (minEndSec > 0 && this.isQuickTrimmed && this.trimmedEnd < minEndSec) return false;
    return true;
  }

  effectiveDuration() {
    if (this.decodedDuration > 0 && !this.isQuickTrimmed && this.trimStart === 0) {
      return this.decodedDuration;
    }
    const bufs = Object.values(this.buffers);
    if (bufs.length > 0 && !this.isQuickTrimmed && this.trimStart === 0) {
      return Math.min(...bufs.map((b) => b.duration));
    }
    if (this.isQuickTrimmed && this.trimmedEnd > 0) {
      return Math.min(this.rawDuration, this.trimmedEnd);
    }
    return this.rawDuration;
  }

  ensureNodes() {
    if (this.nodes) return this.nodes;
    const ctx = this.engine.ctx;
    const stemGains = {};
    const trimGain = ctx.createGain();
    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = "lowshelf";
    bassShelf.frequency.value = 210;
    bassShelf.gain.value = 0;

    const midPeak = ctx.createBiquadFilter();
    midPeak.type = "peaking";
    midPeak.frequency.value = 1100;
    midPeak.Q.value = 0.85;
    midPeak.gain.value = 0;

    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 10;
    highpass.Q.value = 0.707;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 20000;
    lowpass.Q.value = 0.707;

    const deckFader = ctx.createGain();
    deckFader.gain.value = 1.0;

    trimGain.connect(bassShelf);
    bassShelf.connect(midPeak);
    midPeak.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(deckFader);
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
      midPeak,
      highpass,
      lowpass,
      echoSend: null,
      reverbSend: null,
      fxConnected: false,
      deckFader,
    };
    this.applyTrimGain();
    return this.nodes;
  }

  connectFxBuses() {
    const nodes = this.ensureNodes();
    if (!nodes || nodes.fxConnected || !this.engine.ctx) return nodes;
    this.engine.ensureFxBuses();
    if (!nodes.echoSend && this.engine.echoInput) {
      nodes.echoSend = this.engine.ctx.createGain();
      nodes.echoSend.gain.value = 0.0;
      nodes.lowpass.connect(nodes.echoSend);
      nodes.echoSend.connect(this.engine.echoInput);
    }
    if (!nodes.reverbSend && this.engine.reverbInput) {
      nodes.reverbSend = this.engine.ctx.createGain();
      nodes.reverbSend.gain.value = 0.0;
      nodes.lowpass.connect(nodes.reverbSend);
      nodes.reverbSend.connect(this.engine.reverbInput);
    }
    nodes.fxConnected = true;
    return nodes;
  }

  disconnectFxBuses() {
    if (!this.nodes || !this.nodes.fxConnected) return;
    const ctx = this.engine.ctx;
    const now = ctx ? ctx.currentTime : 0;
    for (const send of [this.nodes.echoSend, this.nodes.reverbSend]) {
      if (!send) continue;
      try {
        if (ctx) {
          send.gain.cancelScheduledValues(now);
          send.gain.setValueAtTime(0, now);
        }
        send.disconnect();
      } catch {}
    }
    this.nodes.echoSend = null;
    this.nodes.reverbSend = null;
    this.nodes.fxConnected = false;
  }

  resetMixNodesToNeutral(ctx, levelVolume = true) {
    if (!this.nodes || !ctx) return;
    const now = ctx.currentTime;
    const gainDb = this.track.analysis?.gainDb || 0;
    const trimVal = levelVolume ? Math.pow(10, gainDb / 20) : 1.0;
    const {
      trimGain,
      bassShelf,
      midPeak,
      highpass,
      lowpass,
      echoSend,
      reverbSend,
      deckFader,
    } = this.nodes;
    for (const param of [
      trimGain.gain,
      bassShelf.gain,
      midPeak.gain,
      highpass.frequency,
      highpass.Q,
      lowpass.frequency,
      lowpass.Q,
      echoSend?.gain,
      reverbSend?.gain,
      deckFader.gain,
    ]) {
      if (!param) continue;
      try {
        param.cancelScheduledValues(now);
      } catch {}
    }
    trimGain.gain.setValueAtTime(trimVal, now);
    bassShelf.gain.setValueAtTime(0, now);
    midPeak.gain.setValueAtTime(0, now);
    highpass.frequency.setValueAtTime(10, now);
    highpass.Q.setValueAtTime(0.707, now);
    lowpass.frequency.setValueAtTime(20000, now);
    lowpass.Q.setValueAtTime(0.707, now);
    echoSend?.gain.setValueAtTime(0, now);
    reverbSend?.gain.setValueAtTime(0, now);
    deckFader.gain.setValueAtTime(1.0, now);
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

  warmBackNorm() {
    if (this.backNormCurve) return Promise.resolve(this.backNormCurve);
    if (!this.buffers.back || this.disposed) return Promise.resolve(null);
    if (this.backNormPromise) return this.backNormPromise;
    this.backNormPromise = computeBackNormCurveAsync(this.buffers.back, () => this.disposed)
      .then((curve) => {
        if (curve && !this.disposed) this.backNormCurve = curve;
        this.backNormPromise = null;
        return curve;
      })
      .catch(() => {
        this.backNormPromise = null;
        return null;
      });
    return this.backNormPromise;
  }

  sampleBackNormGain(songSec) {
    if (!this.engine.backNormalize) return 1.0;
    const curveObj = this.backNormCurve;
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
    const curveObj = this.backNormCurve;
    if (!curveObj) {
      param.cancelScheduledValues(now);
      param.setValueAtTime(1.0, now);
      this.warmBackNorm().then((ready) => {
        if (ready && this.engine.backNormalize && this.isPlaying && !this.disposed) {
          this.startBackNormScheduler(this.currentSongTime(), this.engine.ctx.currentTime, true);
        }
      });
      return;
    }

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
      triggerWoodblockClick(
        ctx,
        fireCtx,
        isDownbeat,
        this.engine.metronomeVolume,
        this.engine.metroLimiter || ctx.destination
      );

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

  disposeStretchNode() {
    this.onEndedCallback = null;
    this.stretchNodePromise = null;
    if (this.stretchNode) {
      try {
        this.stretchNode.port.postMessage({ type: "dispose" });
      } catch {}
      try {
        this.stretchNode.disconnect();
      } catch {}
      this.stretchNode = null;
    }
    this.stretchLoaded = false;
  }

  _attachStretchNode(payloadStems, transfers, minLen) {
    if (this.disposed || !this.engine.workletReady || !this.engine.ctx || typeof AudioWorkletNode === "undefined") {
      return null;
    }
    if (this.stretchNode && this.stretchLoaded) return this.stretchNode;
    const stems = this.track?.stems || [];
    const nodes = this.ensureNodes();
    const ctx = this.engine.ctx;
    let node;
    try {
      node = new AudioWorkletNode(ctx, "noel-wsola-deck", {
        numberOfInputs: 0,
        numberOfOutputs: stems.length,
        outputChannelCount: new Array(stems.length).fill(2),
      });
    } catch {
      return null;
    }

    stems.forEach((st, idx) => {
      if (st.key === "back" && nodes.backNormGain) {
        node.connect(nodes.backNormGain, idx);
      } else {
        node.connect(nodes.stemGains[st.key], idx);
      }
    });

    node.port.onmessage = (e) => {
      const d = e.data;
      if (d && d.type === "ended" && d.gen === this.playGen && this.isPlaying && !this.disposed) {
        this.isPlaying = false;
        this.onEndedCallback?.();
      }
    };

    node.port.postMessage(
      {
        type: "load",
        stems: payloadStems,
        sampleRate: ctx.sampleRate,
        length: minLen,
      },
      transfers
    );

    this.stretchNode = node;
    this.stretchLoaded = true;
    return node;
  }

  ensureStretchNode() {
    if (this.disposed || !this.engine.workletReady || !this.engine.ctx || typeof AudioWorkletNode === "undefined") {
      return null;
    }
    if (this.stretchNode && this.stretchLoaded) return this.stretchNode;
    const stems = this.track?.stems || [];
    if (!stems.length || Object.keys(this.buffers).length !== stems.length) return null;
    const minLen = Math.min(...stems.map((st) => this.buffers[st.key]?.length || 0));
    if (!minLen) return null;

    const payloadStems = [];
    const transfers = [];
    stems.forEach((st) => {
      const buf = this.buffers[st.key];
      const l = buf.getChannelData(0).slice(0, minLen);
      transfers.push(l.buffer);
      let r = null;
      if (buf.numberOfChannels > 1) {
        r = buf.getChannelData(1).slice(0, minLen);
        transfers.push(r.buffer);
      }
      payloadStems.push({ l, r });
    });

    return this._attachStretchNode(payloadStems, transfers, minLen);
  }

  async ensureStretchNodeAsync() {
    if (this.disposed || !this.engine.workletReady || !this.engine.ctx || typeof AudioWorkletNode === "undefined") {
      return null;
    }
    if (this.stretchNode && this.stretchLoaded) return this.stretchNode;
    if (this.stretchNodePromise) return this.stretchNodePromise;

    const stems = this.track?.stems || [];
    if (!stems.length || Object.keys(this.buffers).length !== stems.length) return null;
    const minLen = Math.min(...stems.map((st) => this.buffers[st.key]?.length || 0));
    if (!minLen) return null;

    this.decodedDuration = Math.min(...stems.map((st) => this.buffers[st.key]?.duration || 0));
    const CHUNK = 2500000;
    this.stretchNodePromise = (async () => {
      if (this.hasBackStem() && this.buffers.back && !this.backNormCurve) {
        await this.warmBackNorm();
      }
      if (this.disposed) return null;

      const copyChannelYielding = async (src, srcR = null) => {
        if (!srcR) {
          if (minLen <= CHUNK) return src.slice(0, minLen);
          const dst = new Float32Array(minLen);
          for (let off = 0; off < minLen; off += CHUNK) {
            if (this.disposed) return null;
            const end = Math.min(minLen, off + CHUNK);
            dst.set(src.subarray(off, end), off);
            if (end < minLen) await yieldToMainThread();
          }
          return dst;
        }
        const dst = new Float32Array(minLen);
        for (let off = 0; off < minLen; off += CHUNK) {
          if (this.disposed) return null;
          const end = Math.min(minLen, off + CHUNK);
          for (let i = off; i < end; i++) {
            dst[i] = (src[i] + srcR[i]) * 0.5;
          }
          if (end < minLen) await yieldToMainThread();
        }
        return dst;
      };

      const payloadStems = [];
      const transfers = [];
      for (const st of stems) {
        if (this.disposed) return null;
        const buf = this.buffers[st.key];
        if (!buf) return null;

        const downmixVocalMono =
          (isIOSDevice || isAndroidDevice) &&
          stems.length >= 3 &&
          st.key !== "inst" &&
          buf.numberOfChannels > 1;
        const l = downmixVocalMono
          ? await copyChannelYielding(buf.getChannelData(0), buf.getChannelData(1))
          : await copyChannelYielding(buf.getChannelData(0));
        if (!l || this.disposed) return null;
        transfers.push(l.buffer);

        let r = null;
        if (!downmixVocalMono && buf.numberOfChannels > 1) {
          await yieldToMainThread();
          r = await copyChannelYielding(buf.getChannelData(1));
          if (!r || this.disposed) return null;
          transfers.push(r.buffer);
        }
        // Release decoded AudioBuffer immediately so old + worklet PCM never double up in RAM
        delete this.buffers[st.key];
        payloadStems.push({ l, r });
        await yieldToMainThread();
      }
      const node = this._attachStretchNode(payloadStems, transfers, minLen);
      if (node) {
        this.loadedStemCount = stems.length;
        this.buffers = {};
        this.buffersReleased = true;
      }
      return node;
    })().finally(() => {
      this.stretchNodePromise = null;
    });

    return this.stretchNodePromise;
  }

  scheduleStopAt(whenCtx) {
    const ctx = this.engine.ctx;
    if (!ctx || this.disposed) return;
    const sr = ctx.sampleRate || 44100;
    if (this.stretchNode) {
      try {
        this.stretchNode.port.postMessage({
          type: "stopAt",
          gen: this.playGen,
          frame: Math.max(0, Math.round(whenCtx * sr)),
        });
      } catch {}
    }
    for (const src of this.activeSources) {
      try {
        src.stop(Math.max(ctx.currentTime + 0.005, whenCtx));
      } catch {}
    }
  }

  scheduleRateSteps(steps) {
    if (!steps.length || (!this.activeSources.length && !this.stretchNode)) return;
    const sr = this.engine.ctx?.sampleRate || 44100;
    const workletSteps = [];
    for (const st of steps) {
      // Compute songTime at st.ctxTime before truncating
      const songAt = st.songTime ?? this.songTimeAt(st.ctxTime);
      this.segments = this.segments.filter((s) => s.ctxTime < st.ctxTime - 1e-4);
      this.segments.push({ ctxTime: st.ctxTime, songTime: songAt, rate: st.rate });
      if (this.stretchNode) {
        workletSteps.push({ frame: Math.round(st.ctxTime * sr), rate: st.rate });
      } else {
        for (const src of this.activeSources) {
          try {
            src.playbackRate.setValueAtTime(st.rate, st.ctxTime);
          } catch {}
        }
      }
    }
    if (this.stretchNode && workletSteps.length) {
      try {
        this.stretchNode.port.postMessage({
          type: "steps",
          gen: this.playGen,
          steps: workletSteps,
        });
      } catch {}
    }
  }

  setImmediateRate(nextRate) {
    const ctx = this.engine.ctx;
    if (!ctx || !this.isPlaying) return;
    const anchor = Math.max(ctx.currentTime, this.segments[0]?.ctxTime || ctx.currentTime);
    const posAtAnchor = this.songTimeAt(anchor);
    this.segments = [{ ctxTime: anchor, songTime: posAtAnchor, rate: nextRate }];
    if (this.stretchNode) {
      try {
        this.stretchNode.port.postMessage({
          type: "rate",
          gen: this.playGen,
          frame: Math.round(anchor * ctx.sampleRate),
          rate: nextRate,
        });
      } catch {}
    } else {
      for (const src of this.activeSources) {
        try {
          src.playbackRate.cancelScheduledValues(anchor);
          src.playbackRate.setValueAtTime(nextRate, anchor);
        } catch {}
      }
    }
    this.startMetronomeScheduler(posAtAnchor);
    if (this.engine.backNormalize && this.hasBackStem()) {
      this.startBackNormScheduler(posAtAnchor, anchor, anchor <= ctx.currentTime + 0.002);
    }
    this.engine.onTransportChange?.();
  }

  stopSourcesOnly() {
    this.playGen += 1;
    this.clearMetroTimers();
    this.clearBackNormTimer();
    this.onEndedCallback = null;
    if (this.stretchNode) {
      try {
        this.stretchNode.port.postMessage({ type: "stop" });
      } catch {}
    }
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

    const sNode = this.ensureStretchNode();
    if (sNode) {
      this.onEndedCallback = onNaturalEnd;
      const sr = ctx.sampleRate || 44100;
      sNode.port.postMessage({
        type: "start",
        gen: myGen,
        startFrame: Math.round(whenCtx * sr),
        offsetSample: Math.max(0, Math.round(bufOffset * sr)),
        rate: initialRate,
      });
    } else {
      this.track.stems.forEach((st, idx) => {
        const buf = this.buffers[st.key];
        if (!buf) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(initialRate, Math.max(ctx.currentTime, whenCtx));
        if (st.key === "back" && nodes.backNormGain) {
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
    }

    this.startMetronomeScheduler(safeOffset);
    this.startBackNormScheduler(safeOffset, whenCtx, false);
    this.engine.onTransportChange?.();
  }

  pause() {
    if (!this.isPlaying) return;
    const pos = this.currentSongTime();
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.pausedOffset = pos;
    this.engine.onTransportChange?.();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSourcesOnly();
    this.disposeStretchNode();
    this.isPlaying = false;
    this.backNormPromise = null;
    this.waveformPeaks = {};
    if (this.nodes) {
      const {
        stemGains,
        backNormGain,
        backSafetyShaper,
        trimGain,
        bassShelf,
        midPeak,
        highpass,
        lowpass,
        echoSend,
        reverbSend,
        deckFader,
      } = this.nodes;
      for (const g of Object.values(stemGains)) {
        try { g.disconnect(); } catch {}
      }
      for (const n of [
        backNormGain,
        backSafetyShaper,
        trimGain,
        bassShelf,
        midPeak,
        highpass,
        lowpass,
        echoSend,
        reverbSend,
        deckFader,
      ]) {
        if (n) {
          try { n.disconnect(); } catch {}
        }
      }
      this.nodes = null;
    }
    this.buffers = {};
    this.loadedStemCount = 0;
    this.decodedDuration = 0;
    this.buffersReleased = false;
    this.backNormCurve = null;
  }
}

function createHallReverbImpulse(ctx, durSec = 1.8) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1024, Math.round(sr * durSec));
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.7) * (i < sr * 0.018 ? i / (sr * 0.018) : 1);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.62 + white * 0.38;
      data[i] = lp * env;
    }
  }
  return buf;
}

function createNoiseBuffer(ctx, durSec = 2.0) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1024, Math.round(sr * durSec));
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lp = lp * 0.45 + white * 0.55;
      data[i] = lp;
    }
  }
  return buf;
}

export function computeTransitionPlan(outObj, inObj, cfg = {}, fxMode = "auto", opts = {}) {
  const outTrack = outObj?.track || outObj;
  const inTrack = inObj ? (inObj.track || inObj) : null;
  const outAn = outTrack?.analysis || { bpm: 120, beat0: 0, beatSync: false, cueIn: 0, cueOutFull: outTrack?.duration || 30 };
  const inAn = inTrack?.analysis || null;

  const outCurRate = typeof outObj?.currentRate === "function" ? outObj.currentRate() : (opts.outRate || 1.0);
  const curPos = typeof outObj?.currentSongTime === "function" ? outObj.currentSongTime() : (opts.curPos || 0);
  const effDur =
    typeof outObj?.effectiveDuration === "function"
      ? outObj.effectiveDuration()
      : (outAn.cueOutFull || outTrack?.duration || 30);
  const audioEndCap = Math.min(effDur, outAn.audioEnd && outAn.audioEnd > 2 ? outAn.audioEnd : effDur);
  const endBound = curPos < audioEndCap - 0.6 ? Math.max(2.0, audioEndCap - 0.04) : Math.max(2.0, effDur - 0.04);

  const defaultFx =
    outTrack?.kind === "interlude"
      ? "smooth"
      : cfg?.fxStyle || (cfg?.style === "smooth" ? "smooth" : "club");
  const effectiveFx = fxMode && fxMode !== "auto" ? fxMode : defaultFx;

  const clampVal = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const bpmOutBase = Math.max(40, outAn.bpm || 120);
  const bpmOutEff = Math.max(40, bpmOutBase * outCurRate);
  const barOut = 4 * 60 / bpmOutBase;
  const beatOut = barOut / 4;

  let Tout = opts.outEndOverride ?? (cfg?.segment === "quick" ? (outAn.cueOutQuick || outAn.cueOutFull) : outAn.cueOutFull) ?? audioEndCap;
  Tout = Math.min(audioEndCap, Tout);
  const segStart = opts.segStart ?? (cfg?.segment === "quick" ? (outAn.cueIn || 0) : 0);

  let tempoMult = 1;
  let isMatched = false;
  let rateOutTarget = outCurRate;
  let rateIn = 1.0;
  let bpmMeet = bpmOutEff;
  let method = effectiveFx;
  let L = 2;
  let rampBars = 0;

  if (inAn) {
    const bpmInBase = Math.max(40, inAn.bpm || 120);
    const mults = [1, 2, 0.5];
    tempoMult = mults.reduce((bestM, cand) => {
      const errBest = Math.abs(Math.log((bpmInBase * bestM) / bpmOutEff));
      const errCand = Math.abs(Math.log((bpmInBase * cand) / bpmOutEff));
      return errCand < errBest ? cand : bestM;
    }, 1);
    const inAdj = bpmInBase * tempoMult;
    const gap = Math.abs(Math.log(inAdj / bpmOutEff));
    const maxStretch = typeof cfg?.maxStretch === "number" ? cfg.maxStretch : 0.10;
    const matchLimit = maxStretch <= 0 ? 0 : Math.max(0.04, maxStretch);

    if (matchLimit > 0 && gap <= Math.log(1 + matchLimit)) {
      isMatched = true;
      bpmMeet = Math.sqrt(bpmOutEff * inAdj);
      rateOutTarget = clampVal(
        bpmMeet / bpmOutBase,
        Math.max(0.5, outCurRate * (1 - matchLimit)),
        outCurRate * (1 + matchLimit)
      );
      rateIn = clampVal(bpmMeet / inAdj, 1 - matchLimit, 1 + matchLimit);
      method = effectiveFx;
      L = 4;
      rampBars = 4;
    } else {
      isMatched = false;
      rateOutTarget = maxStretch <= 0 ? outCurRate : outCurRate * clampVal(inAdj / bpmOutEff, 0.94, 1.06);
      const bpmOutEffFinal = bpmOutBase * rateOutTarget;
      rateIn = 1.0;
      bpmMeet = bpmOutEffFinal;
      method = effectiveFx === "smooth" ? "smooth_bridge" : "muffle_reverb_bridge";
      L = 4;
      rampBars = maxStretch <= 0 ? 0 : 4;
    }
  }

  let Ts;
  let rampStart;
  let crossfadeSongDur;
  const b0 = outAn.beat0 || 0;
  const phraseOut = 4 * barOut;

  if (opts.immediate) {
    L = 4;
    rampBars = 0;
    const alignUnit = opts.phraseAligned ? phraseOut : barOut;
    let candTs = b0 + Math.ceil((curPos + 0.06 - b0) / alignUnit) * alignUnit;
    if (candTs - curPos < 0.25 && candTs + alignUnit <= endBound - barOut * 2) {
      candTs += alignUnit;
    }
    if (endBound - candTs < Math.max(1.2, barOut * 1.5)) {
      const nBeat = b0 + Math.ceil((curPos + 0.05 - b0) / beatOut) * beatOut;
      const minTail = Math.min(Math.max(1.1, beatOut * 2), Math.max(0.45, (endBound - curPos) * 0.65));
      Ts = Math.max(curPos + 0.04, Math.min(nBeat, Math.max(curPos + 0.04, endBound - minTail)));
    } else {
      Ts = Math.max(curPos + 0.06, candTs);
    }
    rampStart = curPos;
    const avail = Math.max(0.8, endBound - Ts);
    const fitBars = Math.floor(avail / barOut);
    L = fitBars >= 1 ? Math.min(4, fitBars) : 1;
    const minBridgeDur = Math.min(2.2, Math.max(0.8, endBound - Ts));
    crossfadeSongDur = Math.max(minBridgeDur, Math.min(L * barOut, avail));
  } else {
    const floorStart = segStart + 2.0;
    const minEnd = floorStart + barOut;
    const maxEnd = Math.min(endBound, Math.max(minEnd, Tout + barOut * 1.5));
    let ToutAligned = b0 + Math.round((Tout - b0) / phraseOut) * phraseOut;
    if (ToutAligned > maxEnd) ToutAligned -= phraseOut;
    if (ToutAligned - L * barOut < floorStart) {
      ToutAligned = b0 + Math.round((Tout - b0) / barOut) * barOut;
      if (ToutAligned > endBound) ToutAligned -= barOut;
    }
    while (ToutAligned < minEnd && ToutAligned + barOut <= endBound) {
      ToutAligned += barOut;
    }
    ToutAligned = Math.min(endBound, Math.max(floorStart + 0.8, ToutAligned));
    Ts = ToutAligned - L * barOut;
    if (Ts < floorStart) {
      const kBars = Math.max(1, Math.min(L, Math.floor((ToutAligned - floorStart) / barOut)));
      L = kBars;
      Ts = ToutAligned - L * barOut;
    }
    if (opts.clampToCurPos && Ts < curPos + 0.08) {
      const nextBarPos = b0 + Math.ceil((curPos + 0.12 - b0) / barOut) * barOut;
      Ts = Math.max(curPos + 0.04, Math.min(nextBarPos, Math.max(curPos + 0.04, endBound - 1.2)));
      const availBars = Math.floor((endBound - Ts) / barOut);
      L = availBars >= 4 ? 4 : Math.max(1, availBars || 1);
      ToutAligned = Math.min(endBound, Ts + L * barOut);
    }
    rampStart = Math.max(segStart + 0.4, Ts - rampBars * barOut);
    const baseDur = Math.max(0.8, Math.min(L * barOut, Math.max(0.8, ToutAligned - Ts)));
    const minClampDur = opts.clampToCurPos ? Math.min(2.2, Math.max(0.8, endBound - Ts)) : baseDur;
    crossfadeSongDur = Math.max(baseDur, minClampDur);
  }

  const inSeg = opts.inSegment ?? (cfg?.segment || "full");
  let baseIn = 0;
  if (inAn) {
    baseIn = inSeg === "quick" ? (inAn.cueIn || 0) : Math.max(0, (inAn.audioStart || 0) - 0.22);
  }
  let inOffset = baseIn;
  if (inAn) {
    const inBeat0 = inAn.beat0 || 0;
    const barInOwn = 4 * 60 / Math.max(40, inAn.bpm || 120);
    const k = Math.round((baseIn - inBeat0) / barInOwn);
    inOffset = inBeat0 + k * barInOwn;
    if (inOffset < baseIn - 0.05) {
      inOffset += barInOwn;
    }
    inOffset = Math.max(0, inOffset);
    if (inOffset > (inAn.cueOutQuick || inAn.cueOutFull || 300) - 8) {
      inOffset = baseIn;
    }
  }

  return {
    effectiveFx,
    method,
    fxLabel: FX_LABELS[method] || "Mezcla al ritmo",
    isMatched,
    bpmSync: isMatched,
    tempoMult,
    bpmMeet,
    rateOutTarget,
    rateIn,
    rampBars,
    rampStart,
    bars: L,
    barOut,
    beatOut,
    bpmOutEff,
    outCurRate,
    Ts,
    Tout,
    crossfadeSongDur,
    inOffset,
  };
}

function triggerWoodblockClick(ctx, when, isDownbeat, gainScale = 1.15, outNode = null) {
  try {
    const dest = outNode || ctx.destination;
    const scale = Math.max(0.3, Math.min(1.6, Number(gainScale) || 1.15));

    // Layer 1: Resonant dual-oscillator studio woodblock body
    const osc = ctx.createOscillator();
    const oscHarm = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    osc.type = "sine";
    oscHarm.type = "triangle";

    const fStart = isDownbeat ? 1760 : 1244.5;
    const fEnd = isDownbeat ? 1046.5 : 784.0;
    osc.frequency.setValueAtTime(fStart, when);
    osc.frequency.exponentialRampToValueAtTime(fEnd, when + 0.030);
    oscHarm.frequency.setValueAtTime(fStart * 1.5, when);
    oscHarm.frequency.exponentialRampToValueAtTime(fEnd * 1.5, when + 0.024);

    const harmMix = ctx.createGain();
    harmMix.gain.value = 0.42;

    const peakBody = (isDownbeat ? 0.82 : 0.60) * scale;
    const decayBody = isDownbeat ? 0.075 : 0.062;
    bodyGain.gain.setValueAtTime(0.0001, when);
    bodyGain.gain.linearRampToValueAtTime(peakBody, when + 0.0018);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, when + decayBody);

    osc.connect(bodyGain);
    oscHarm.connect(harmMix);
    harmMix.connect(bodyGain);
    bodyGain.connect(dest);

    osc.start(when);
    oscHarm.start(when);
    osc.stop(when + decayBody + 0.01);
    oscHarm.stop(when + decayBody + 0.01);
    osc.onended = () => {
      try { osc.disconnect(); } catch {}
      try { oscHarm.disconnect(); } catch {}
      try { harmMix.disconnect(); } catch {}
      try { bodyGain.disconnect(); } catch {}
    };

    // Layer 2: Crisp mallet transient snap to cut cleanly through full mixes and phone speakers
    const snapOsc = ctx.createOscillator();
    const snapBp = ctx.createBiquadFilter();
    const snapGain = ctx.createGain();
    snapOsc.type = "square";
    snapOsc.frequency.setValueAtTime(isDownbeat ? 2850 : 2150, when);
    snapOsc.frequency.exponentialRampToValueAtTime(isDownbeat ? 1450 : 1100, when + 0.011);

    snapBp.type = "bandpass";
    snapBp.frequency.value = isDownbeat ? 2650 : 2200;
    snapBp.Q.value = 1.5;

    const peakSnap = (isDownbeat ? 0.42 : 0.28) * scale;
    snapGain.gain.setValueAtTime(0.0001, when);
    snapGain.gain.linearRampToValueAtTime(peakSnap, when + 0.0012);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.015);

    snapOsc.connect(snapBp);
    snapBp.connect(snapGain);
    snapGain.connect(dest);
    snapOsc.start(when);
    snapOsc.stop(when + 0.02);
    snapOsc.onended = () => {
      try { snapOsc.disconnect(); } catch {}
      try { snapBp.disconnect(); } catch {}
      try { snapGain.disconnect(); } catch {}
    };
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

async function fetchArrayBufferWithProgress(url, signal, onProgress, stallMs = 12000) {
  const localAc = new AbortController();
  const onExtAbort = () => localAc.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      localAc.abort(signal.reason);
    } else {
      signal.addEventListener("abort", onExtAbort, { once: true });
    }
  }
  let stallId = null;
  const resetStall = () => {
    if (stallId) clearTimeout(stallId);
    stallId = setTimeout(() => {
      try {
        localAc.abort(new DOMException("Tempo de descarga agotado", "TimeoutError"));
      } catch {
        localAc.abort();
      }
    }, stallMs);
  };

  try {
    resetStall();
    const resp = await fetch(url, { signal: localAc.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar ${url}`);
    const total = parseInt(resp.headers.get("Content-Length") || "0", 10);
    if (!resp.body || !resp.body.getReader || !total) {
      resetStall();
      const ab = await resp.arrayBuffer();
      onProgress?.(1);
      return ab;
    }
    const reader = resp.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      resetStall();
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
  } finally {
    if (stallId) clearTimeout(stallId);
    if (signal) signal.removeEventListener("abort", onExtAbort);
  }
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterSafetyShaper = null;
    this.metroLimiter = null;
    this.echoInput = null;
    this.echoBandpass = null;
    this.echoDelay = null;
    this.echoFeedback = null;
    this.echoWet = null;
    this.reverbInput = null;
    this.reverbConvolver = null;
    this.reverbLPF = null;
    this.reverbWet = null;
    this.noiseBuffer = null;
    this.activeFxNodes = [];
    this.unlocked = false;
    this.workletReady = false;
    this.workletPromise = null;

    this.decks = new Map();
    this.activeDeck = null;
    this.pendingLoads = new Map();
    this.localStemOverrides = new Map();
    this.loadGen = 0;

    this.audioQuality = loadSimpleStorage("enp1_noel_quality_v1") === "hifi" ? "hifi" : "mp3";
    this.backNormalize = loadSimpleStorage(STORAGE_BACK_NORM_KEY) === "1";
    this.levelVolume = loadSimpleStorage("enp1_noel_level_v1") !== "0";
    this.metronomeEnabled = false;
    const savedMetroVol = Number(loadSimpleStorage("enp1_noel_metro_vol_v1") || "115");
    this.metronomeVolume = Math.max(0.5, Math.min(1.5, (Number.isFinite(savedMetroVol) ? savedMetroVol : 115) / 100));
    const rawMasterVol = loadSimpleStorage("enp1_noel_master_vol_v1");
    const savedMasterVol = rawMasterVol === null || rawMasterVol === "" ? NaN : Number(rawMasterVol);
    this.masterVolume = Number.isFinite(savedMasterVol) ? Math.max(0, Math.min(1, savedMasterVol / 100)) : 1;
    this.masterMuted = loadSimpleStorage("enp1_noel_master_muted_v1") === "1";
    this.playbackRate = 1.0;
    try {
      localStorage.removeItem(STORAGE_MIX_KEY);
    } catch {}
    this.globalStemMix = {
      inst: { enabled: true, gainPct: 100 },
      back: { enabled: true, gainPct: 100 },
      lead: { enabled: true, gainPct: 100 },
      mix: { enabled: true, gainPct: 100 },
    };
    this.mixBySong = {};

    this.transition = null;
    this.transGen = 0;
    this.fadeEndTimer = null;

    this.onMetronomeFlash = null;
    this.onTransportChange = null;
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
      try {
        // En Android los DAC nativos suelen operar a 48 kHz; evitar forzar 44.1 kHz evita re-muestreo extra
        this.ctx = isAndroidDevice
          ? new Ctx({ latencyHint: "playback" })
          : new Ctx({ sampleRate: 44100, latencyHint: "playback" });
      } catch {
        this.ctx = new Ctx();
      }
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterMuted ? 0 : this.masterVolume;
      this.masterSafetyShaper = createSoftLimiterShaper(this.ctx, 0.90, 0.985);
      if (this.masterSafetyShaper) {
        this.masterGain.connect(this.masterSafetyShaper);
        this.masterSafetyShaper.connect(this.ctx.destination);
      } else {
        this.masterGain.connect(this.ctx.destination);
      }
      this.metroLimiter = createSoftLimiterShaper(this.ctx, 0.84, 0.985);
      if (this.metroLimiter) {
        this.metroLimiter.connect(this.ctx.destination);
      }
    }

    if (!this.workletPromise) {
      this.ensureWorklet();
    }

    if (fromUserGesture && this.ctx.state !== "running") {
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

  ensureFxBuses() {
    if (!this.ctx || this.reverbConvolver) return;
    // Sync-capable Echo Return Bus (created lazily on first transition)
    this.echoInput = this.ctx.createGain();
    this.echoInput.gain.value = 1.0;
    this.echoBandpass = this.ctx.createBiquadFilter();
    this.echoBandpass.type = "bandpass";
    this.echoBandpass.frequency.value = 1400;
    this.echoBandpass.Q.value = 0.8;
    this.echoDelay = this.ctx.createDelay(2.0);
    this.echoDelay.delayTime.value = 0.36;
    this.echoFeedback = this.ctx.createGain();
    this.echoFeedback.gain.value = 0.44;
    this.echoWet = this.ctx.createGain();
    this.echoWet.gain.value = 0.56;

    this.echoInput.connect(this.echoBandpass);
    this.echoBandpass.connect(this.echoDelay);
    this.echoDelay.connect(this.echoWet);
    this.echoWet.connect(this.masterGain);
    this.echoDelay.connect(this.echoFeedback);
    this.echoFeedback.connect(this.echoBandpass);

    // Concert Hall Reverb Bus
    this.reverbInput = this.ctx.createGain();
    this.reverbInput.gain.value = 1.0;
    this.reverbConvolver = this.ctx.createConvolver();
    this.reverbConvolver.buffer = createHallReverbImpulse(this.ctx, 1.8);
    this.reverbLPF = this.ctx.createBiquadFilter();
    this.reverbLPF.type = "lowpass";
    this.reverbLPF.frequency.value = 5400;
    this.reverbWet = this.ctx.createGain();
    this.reverbWet.gain.value = 0.36;

    this.reverbInput.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbLPF);
    this.reverbLPF.connect(this.reverbWet);
    this.reverbWet.connect(this.masterGain);

    this.noiseBuffer = createNoiseBuffer(this.ctx, 2.0);
  }

  async ensureWorklet() {
    if (!this.ctx || !this.ctx.audioWorklet) {
      this.workletReady = false;
      return false;
    }
    if (this.workletReady) return true;
    if (this.workletPromise) return this.workletPromise;
    this.workletPromise = this.ctx.audioWorklet
      .addModule("./js/timestretch-worklet.js?v=45")
      .then(() => {
        this.workletReady = true;
        return true;
      })
      .catch(() => {
        this.workletReady = false;
        return false;
      });
    return this.workletPromise;
  }

  getSongMix(song) {
    const stems = song?.stems || [];
    const mix = {};
    for (const st of stems) {
      const cur = this.globalStemMix?.[st.key];
      mix[st.key] = {
        gainPct: Number.isFinite(cur?.gainPct) ? Math.max(0, Math.min(100, cur.gainPct)) : 100,
        enabled: typeof cur?.enabled === "boolean" ? cur.enabled : true,
      };
    }
    return mix;
  }

  saveSongMix(song, mix) {
    if (!mix) return;
    if (!this.globalStemMix) this.globalStemMix = {};
    for (const [key, val] of Object.entries(mix)) {
      if (!val || typeof val !== "object") continue;
      this.globalStemMix[key] = {
        gainPct: Number.isFinite(val.gainPct) ? Math.max(0, Math.min(100, Math.round(val.gainPct))) : 100,
        enabled: typeof val.enabled === "boolean" ? val.enabled : true,
      };
    }
    for (const deck of this.decks.values()) {
      if (!deck.disposed) deck.applyStemGains();
    }
    this.onMixChange?.();
  }

  resetGlobalStemMix() {
    this.globalStemMix = {
      inst: { enabled: true, gainPct: 100 },
      back: { enabled: true, gainPct: 100 },
      lead: { enabled: true, gainPct: 100 },
      mix: { enabled: true, gainPct: 100 },
    };
    for (const deck of this.decks.values()) {
      if (!deck.disposed) deck.applyStemGains();
    }
    this.onMixChange?.();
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

  setMetronomeVolume(pct) {
    const clean = Math.max(50, Math.min(150, Math.round(Number(pct) || 115)));
    this.metronomeVolume = clean / 100;
    saveSimpleStorage("enp1_noel_metro_vol_v1", String(clean));
    return clean;
  }

  applyMasterGain() {
    if (!this.masterGain || !this.ctx) return;
    const target = this.masterMuted ? 0 : this.masterVolume;
    try {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.02);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  setMasterVolume(pct) {
    const clean = Math.max(0, Math.min(100, Math.round(Number(pct))));
    this.masterVolume = (Number.isFinite(clean) ? clean : 100) / 100;
    if (this.masterVolume > 0 && this.masterMuted) {
      this.masterMuted = false;
      saveSimpleStorage("enp1_noel_master_muted_v1", "0");
    }
    saveSimpleStorage("enp1_noel_master_vol_v1", String(Number.isFinite(clean) ? clean : 100));
    this.applyMasterGain();
    this.onMixChange?.();
    return Math.round(this.masterVolume * 100);
  }

  setMasterMuted(muted) {
    this.masterMuted = Boolean(muted);
    saveSimpleStorage("enp1_noel_master_muted_v1", this.masterMuted ? "1" : "0");
    this.applyMasterGain();
    this.onMixChange?.();
    return this.masterMuted;
  }

  toggleMasterMute() {
    return this.setMasterMuted(!this.masterMuted);
  }

  getMasterVolumeState() {
    return {
      volume: Math.round(this.masterVolume * 100),
      muted: this.masterMuted,
      effective: this.masterMuted ? 0 : Math.round(this.masterVolume * 100),
    };
  }

  stopActiveFxNodes() {
    for (const node of this.activeFxNodes) {
      try { node.stop?.(); } catch {}
      try { node.disconnect?.(); } catch {}
    }
    this.activeFxNodes = [];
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
      const { outDeck, inDeck } = this.transition;
      this.transition = null;
      this.stopActiveFxNodes();
      if (inDeck && inDeck !== this.activeDeck && !inDeck.disposed) {
        inDeck.stopSourcesOnly();
        inDeck.isPlaying = false;
        inDeck.resetMixNodesToNeutral?.(this.ctx, this.levelVolume);
      }
      if (outDeck && !outDeck.disposed && outDeck === this.activeDeck && this.ctx) {
        outDeck.resetMixNodesToNeutral?.(this.ctx, this.levelVolume);
        if (outDeck.isPlaying) {
          outDeck.setImmediateRate(outDeck.currentRate());
        }
      }
    } else {
      this.stopActiveFxNodes();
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
    const maxDecks = isAndroidDevice ? Math.max(1, keepSet.size) : 2;
    while (this.decks.size > maxDecks) {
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

  abortAllLoads(exceptTrackId = null) {
    for (const [key, entry] of this.pendingLoads.entries()) {
      if (exceptTrackId && key.startsWith(`${exceptTrackId}:`)) continue;
      try { entry.ac.abort(); } catch {}
      this.pendingLoads.delete(key);
    }
  }

  getLocalStemOverride(trackId, stemKey) {
    return this.localStemOverrides.get(trackId)?.get(stemKey) || null;
  }

  async loadLocalStemFile(track, stemKey, file) {
    if (!track || !stemKey || !file) return null;
    const ctx = this.ensureContext(true);
    const ab = await file.arrayBuffer();
    const decoded = await decodeAudioCompat(ctx, ab.slice(0));
    let byStem = this.localStemOverrides.get(track.id);
    if (!byStem) {
      byStem = new Map();
      this.localStemOverrides.set(track.id, byStem);
    }
    byStem.set(stemKey, { buffer: decoded, fileName: file.name });
    return { buffer: decoded, fileName: file.name };
  }

  async loadDeck(track, opts = {}) {
    const {
      trimQuick = false,
      quickTrimEnd = null,
      quickMixTail = 16,
      fromGesture = false,
      keepOtherId = null,
      emitProgress = true,
      forceReload = false,
      signal: extSignal = null,
    } = opts;

    const wantQuality = track.hasHifi && this.audioQuality === "hifi" ? "hifi" : "mp3";
    const requiredEnd = trimQuick && track.analysis ? (quickTrimEnd ?? track.analysis.cueOutQuick ?? 0) + 4 : 0;
    const existing = this.decks.get(track.id);
    if (!forceReload && existing && existing.quality === wantQuality && existing.isLoaded(!trimQuick, requiredEnd)) {
      if (this.backNormalize && existing.hasBackStem() && !existing.backNormCurve) {
        await existing.warmBackNorm();
      }
      await this.ensureWorklet();
      await existing.ensureStretchNodeAsync();
      return existing;
    }

    const loadKey = `${track.id}:${wantQuality}`;
    const inFlight = this.pendingLoads.get(loadKey);
    if (inFlight && !inFlight.ac.signal.aborted) {
      if (emitProgress) inFlight.emitProgress = true;
      const readyDeck = await inFlight.promise;
      if (readyDeck) {
        await this.ensureWorklet();
        await readyDeck.ensureStretchNodeAsync();
      }
      return readyDeck;
    }

    if (existing) {
      existing.dispose();
      this.decks.delete(track.id);
    }

    this.enforceMaxDecks([this.activeDeck?.key, keepOtherId, track.id]);

    for (const [k, ent] of this.pendingLoads.entries()) {
      if (k.startsWith(`${track.id}:`) && k !== loadKey) {
        try { ent.ac.abort(); } catch {}
        this.pendingLoads.delete(k);
      }
    }

    const ac = new AbortController();
    if (extSignal) {
      extSignal.addEventListener("abort", () => ac.abort(), { once: true });
    }

    const ctx = this.ensureContext(fromGesture);
    const workletP = this.ensureWorklet();
    const deck = new Deck(track, this);
    const stemProgress = new Array(track.stems.length).fill(0);
    const state = { ac, emitProgress, promise: null };
    const resolveUrl = (u) => (/^(https?:)?\/\/|^\//.test(u) ? u : `./${u}`);

    state.promise = (async () => {
      try {
        const downloadStem = async (st, idx) => {
          const onProg = (frac) => {
            stemProgress[idx] = frac * 0.72;
            if (state.emitProgress) {
              const avg = stemProgress.reduce((a, b) => a + b, 0) / track.stems.length;
              this.onLoadProgress?.(Math.max(4, Math.min(100, Math.round(avg * 100))));
            }
          };
          const rawUrl = wantQuality === "hifi" && st.srcHifi ? st.srcHifi : st.src;
          if (!rawUrl) {
            throw new Error(`Audio local no disponible para ${track.title}`);
          }
          const fetchUrl = resolveUrl(rawUrl);
          const fallbackUrl = resolveUrl(st.src);
          try {
            return await fetchArrayBufferWithProgress(fetchUrl, ac.signal, onProg);
          } catch (err) {
            if (ac.signal.aborted || fetchUrl === fallbackUrl) throw err;
            deck.quality = "mp3";
            return await fetchArrayBufferWithProgress(fallbackUrl, ac.signal, onProg);
          }
        };

        const emitDecodeProgress = () => {
          if (state.emitProgress) {
            const avg = stemProgress.reduce((a, b) => a + b, 0) / track.stems.length;
            this.onLoadProgress?.(Math.max(4, Math.min(100, Math.round(avg * 100))));
          }
        };

        const fetchPromises = isIOSDevice
          ? null
          : track.stems.map((st, idx) =>
              this.getLocalStemOverride(track.id, st.key)
                ? Promise.resolve({ ab: null, err: null })
                : downloadStem(st, idx).then(
                    (ab) => ({ ab, err: null }),
                    (err) => ({ ab: null, err }),
                  )
            );
        for (let idx = 0; idx < track.stems.length; idx++) {
          const st = track.stems[idx];
          const localOv = this.getLocalStemOverride(track.id, st.key);
          if (localOv?.buffer) {
            deck.buffers[st.key] = localOv.buffer;
            stemProgress[idx] = 1.0;
            emitDecodeProgress();
            continue;
          }
          let ab;
          if (fetchPromises) {
            const res = await fetchPromises[idx];
            fetchPromises[idx] = null;
            if (ac.signal.aborted) {
              deck.dispose();
              this.pendingLoads.delete(loadKey);
              return null;
            }
            if (res.err) throw res.err;
            ab = res.ab;
          } else {
            ab = await downloadStem(st, idx);
            if (ac.signal.aborted) {
              deck.dispose();
              this.pendingLoads.delete(loadKey);
              return null;
            }
          }
          const decoded = await decodeAudioCompat(ctx, ab);
          ab = null;
          if (ac.signal.aborted) {
            deck.dispose();
            this.pendingLoads.delete(loadKey);
            return null;
          }
          deck.buffers[st.key] = decoded;
          stemProgress[idx] = 1.0;
          emitDecodeProgress();
        }

        await workletP;
        if (ac.signal.aborted) {
          deck.dispose();
          this.pendingLoads.delete(loadKey);
          return null;
        }
        this.pendingLoads.delete(loadKey);

        const bufs = Object.values(deck.buffers);
        deck.decodedDuration = bufs.length ? Math.min(...bufs.map((b) => b.duration)) : track.duration || 0;
        deck.loadedStemCount = track.stems.length;
        await deck.prepareWaveformPeaks();
        if (ac.signal.aborted || deck.disposed) {
          deck.dispose();
          this.pendingLoads.delete(loadKey);
          return null;
        }
        await deck.ensureStretchNodeAsync();
        if (this.backNormalize && deck.hasBackStem() && !deck.backNormCurve) {
          await deck.warmBackNorm();
        }

        this.decks.set(track.id, deck);
        this.enforceMaxDecks([this.activeDeck?.key, keepOtherId, track.id]);
        return deck;
      } catch (err) {
        deck.dispose();
        this.pendingLoads.delete(loadKey);
        if (ac.signal.aborted || err?.name === "AbortError") return null;
        throw err;
      }
    })();

    this.pendingLoads.set(loadKey, state);
    return state.promise;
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
    deck.ensureNodes();
    deck.resetMixNodesToNeutral?.(ctx, this.levelVolume);

    const when = ctx.currentTime + 0.05;
    if (fadeInSec > 0) {
      deck.nodes.deckFader.gain.setValueAtTime(0.0001, ctx.currentTime);
      deck.nodes.deckFader.gain.linearRampToValueAtTime(1.0, when + fadeInSec);
    } else {
      deck.nodes.deckFader.gain.setValueAtTime(1.0, ctx.currentTime);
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

  scheduleTempoReturnToUnity(inDeck, songAtEnd, inAn, inSeg, rateIn) {
    if (!inAn || Math.abs(rateIn - 1.0) <= 0.002) return;
    const inStopBound = (inSeg === "quick" ? inAn.cueOutQuick : inAn.cueOutFull) || inDeck.effectiveDuration() || 999;
    const barIn = (4 * 60) / Math.max(40, inAn.bpm || 120);
    const availRest = Math.max(0, inStopBound - songAtEnd - 0.35);
    if (availRest < 0.8) return;
    // Regresar suavemente a 1.0x (bypass puro en WSOLA) en <= 4 compases / <= 8s
    const maxGlide = Math.min(4 * barIn, 8.0 * rateIn);
    const glideDur = availRest >= barIn + 0.6 ? Math.min(maxGlide, availRest - 0.4) : Math.min(2.0, Math.max(0.6, availRest * 0.55));
    const glideEnd = songAtEnd + glideDur;
    if (glideEnd > songAtEnd + 0.35) {
      this.scheduleTempoGlide(inDeck, songAtEnd, glideEnd, rateIn, 1.0);
    }
  }

  scheduleClubFx(tStart, tMid, bpmOutEff) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.masterGain) return;
    const beatSec = 60 / Math.max(40, bpmOutEff || 120);
    const riserDur = Math.min(Math.max(1.2, tMid - tStart), Math.max(2.0, beatSec * 8));
    const tRiser0 = tMid - riserDur;
    if (riserDur < 0.8) return;

    try {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      noiseSrc.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(320, tRiser0);
      bp.frequency.exponentialRampToValueAtTime(4600, tMid);
      bp.Q.setValueAtTime(2.2, tRiser0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tRiser0);
      const nBeats = Math.max(2, Math.round(riserDur / beatSec));
      for (let b = 0; b < nBeats; b++) {
        const bt = tRiser0 + b * beatSec;
        const nextBt = Math.min(tMid, bt + beatSec);
        const frac = (b + 1) / nBeats;
        const peakLevel = 0.01 + 0.06 * frac * frac;
        const valley = peakLevel * 0.28;
        g.gain.linearRampToValueAtTime(valley, bt + beatSec * 0.14);
        g.gain.linearRampToValueAtTime(peakLevel, nextBt - 0.012);
      }
      g.gain.setValueAtTime(0.0001, tMid + 0.02);

      noiseSrc.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      noiseSrc.start(tRiser0);
      noiseSrc.stop(tMid + 0.05);
      this.activeFxNodes.push(noiseSrc);
      noiseSrc.onended = () => {
        try {
          noiseSrc.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {}
      };
    } catch {}

    try {
      const subOsc = ctx.createOscillator();
      subOsc.type = "sine";
      subOsc.frequency.setValueAtTime(108, tMid);
      subOsc.frequency.exponentialRampToValueAtTime(38, tMid + 0.36);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, Math.max(ctx.currentTime, tMid - 0.005));
      subGain.gain.linearRampToValueAtTime(0.22, tMid + 0.012);
      subGain.gain.exponentialRampToValueAtTime(0.0001, tMid + 0.44);

      subOsc.connect(subGain);
      subGain.connect(this.masterGain);
      subOsc.start(Math.max(ctx.currentTime, tMid - 0.005));
      subOsc.stop(tMid + 0.46);
      this.activeFxNodes.push(subOsc);
      subOsc.onended = () => {
        try {
          subOsc.disconnect();
          subGain.disconnect();
        } catch {}
      };
    } catch {}
  }

  scheduleTempoGlide(deck, fromSong, toSong, fromRate, toRate) {
    if (!this.ctx || !deck || deck.disposed || !deck.isPlaying) return;
    if (Math.abs(toRate - fromRate) <= 0.001) return;
    const an = deck.track?.analysis;
    const bpm = Math.max(40, an?.bpm || 120);
    const beatSong = 60 / bpm;
    const curPos = deck.currentSongTime();

    let startSong = fromSong;
    if (startSong < curPos + 0.02) {
      const beat0 = an?.beat0 || 0;
      const nextBeat = beat0 + Math.ceil((curPos + 0.02 - beat0) / beatSong) * beatSong;
      startSong = Math.max(curPos + 0.02, nextBeat);
    }

    if (startSong >= toSong - 0.02) {
      const fireCtx = Math.max(this.ctx.currentTime + 0.02, deck.ctxTimeAt(startSong));
      deck.scheduleRateSteps([{ ctxTime: fireCtx, songTime: startSong, rate: toRate }]);
      return;
    }

    const span = Math.max(0.05, toSong - startSong);
    let ctxCursor = Math.max(this.ctx.currentTime + 0.02, deck.ctxTimeAt(startSong));
    let songCursor = startSong;
    let prevRate = fromRate;
    const steps = [];

    while (songCursor < toSong - beatSong * 0.25) {
      const nextSong = Math.min(toSong, songCursor + beatSong);
      const ds = nextSong - songCursor;
      ctxCursor += ds / Math.max(0.1, prevRate);
      const s = Math.max(0, Math.min(1, (nextSong - startSong) / span));
      const smooth = s * s * (3 - 2 * s);
      const nextRate = fromRate + (toRate - fromRate) * smooth;
      steps.push({ ctxTime: ctxCursor, songTime: nextSong, rate: nextRate });
      songCursor = nextSong;
      prevRate = nextRate;
    }

    if (steps.length) {
      steps[steps.length - 1].rate = toRate;
      deck.scheduleRateSteps(steps);
    } else {
      deck.scheduleRateSteps([{ ctxTime: ctxCursor, songTime: toSong, rate: toRate }]);
    }
  }

  scheduleTransition(outDeck, inDeck, cfg, fxMode = "auto", opts = {}) {
    if (!this.ctx || !outDeck || !inDeck || outDeck.disposed || inDeck.disposed) return null;
    this.cancelTransitionTimers();
    const myGen = ++this.transGen;
    const ctx = this.ctx;

    const plan = computeTransitionPlan(outDeck, inDeck, cfg, fxMode, {
      ...opts,
      clampToCurPos: true,
    });

    if (plan.rampBars > 0 && inDeck.track?.analysis) {
      this.scheduleTempoGlide(outDeck, plan.rampStart, plan.Ts, outDeck.currentRate(), plan.rateOutTarget);
    } else if (opts.immediate && inDeck.track?.analysis && Math.abs(plan.rateOutTarget - outDeck.currentRate()) > 0.002) {
      const curOutPos = outDeck.currentSongTime();
      if (plan.Ts - curOutPos >= 0.30) {
        this.scheduleTempoGlide(outDeck, curOutPos + 0.02, plan.Ts - 0.02, outDeck.currentRate(), plan.rateOutTarget);
      } else {
        const preCtx = Math.max(ctx.currentTime + 0.04, outDeck.ctxTimeAt(plan.Ts));
        outDeck.scheduleRateSteps([{ ctxTime: preCtx, songTime: plan.Ts, rate: plan.rateOutTarget }]);
      }
    }

    const tStart = Math.max(ctx.currentTime + 0.05, outDeck.ctxTimeAt(plan.Ts));
    const effOutRate = Math.max(0.1, plan.rateOutTarget || plan.outCurRate || 1.0);
    const crossfadeReal = Math.max(0.8, plan.crossfadeSongDur / effOutRate);
    const barReal = plan.barOut / effOutRate;
    const beatReal = Math.min(0.6, Math.max(0.25, barReal / 4));

    const outNodes = outDeck.connectFxBuses();
    const inNodes = inDeck.connectFxBuses();
    inDeck.resetMixNodesToNeutral?.(ctx, this.levelVolume);
    inDeck.applyTrimGain(tStart);
    outDeck.applyTrimGain(tStart);

    const bpmOutCross = Math.max(40, (outDeck.track?.analysis?.bpm || 120) * effOutRate);
    if (this.echoDelay) {
      const beatSecOut = 60 / bpmOutCross;
      const rawDelay = plan.method === "smooth" || plan.method === "smooth_bridge" ? beatSecOut * 0.5 : beatSecOut * 0.75;
      const clampedDelay = Math.max(0.18, Math.min(0.62, rawDelay));
      this.echoDelay.delayTime.setValueAtTime(clampedDelay, Math.max(ctx.currentTime, tStart - 0.04));
      if (this.echoFeedback) {
        this.echoFeedback.gain.setValueAtTime(plan.method === "smooth" ? 0.36 : 0.44, Math.max(ctx.currentTime, tStart - 0.04));
      }
    }

    const inAn = inDeck.track.analysis;
    const midBars = plan.bars >= 2 ? Math.round(plan.bars / 2) : 1;
    const safeTime = (t, minT) => Math.max(minT + 0.015, t);
    let tMid;
    let tEnd;

    if (
      plan.method === "muffle_reverb_bridge" ||
      plan.method === "echo_wash_cut" ||
      plan.method === "smooth_bridge"
    ) {
      const isSmoothBridge = plan.method === "smooth_bridge";
      tEnd = safeTime(tStart + crossfadeReal, tStart + 1.1);
      const midAligned = tStart + midBars * barReal;
      tMid = Math.max(tStart + 0.35, Math.min(tEnd - 0.35, midAligned));
      const overlapLead = Math.min(0.75, Math.max(0.28, (tMid - tStart) * 0.28));
      const overlapTail = Math.min(2.4, Math.max(1.1, (tEnd - tMid) * 0.85));
      const tInStart = Math.max(tStart + 0.15, tMid - overlapLead);
      const tOutFadeEnd = safeTime(Math.min(tEnd, tMid + overlapTail), Math.max(tMid, tInStart) + 0.25);

      const tInGainFull = safeTime(tInStart + (isSmoothBridge ? 1.15 : 0.85), tInStart + 0.35);
      const tInFilterOpen = safeTime(tInStart + 1.25, tInStart + 0.45);
      const tInRevEnd = safeTime(tInStart + 1.2, tInStart + 0.4);
      tEnd = Math.max(tEnd, tOutFadeEnd + 0.06, tInFilterOpen + 0.06);

      // Outgoing: filtro pasa-bajos progresivo ("ahogado") + reverb cálida + curva S-cosine superpuesta
      const nBridgeSteps = 16;
      const midSplit = 8;
      outNodes.deckFader.gain.cancelScheduledValues(tStart);
      outNodes.deckFader.gain.setValueAtTime(1.0, tStart);
      let prevFaderT = tStart;
      for (let k = 1; k <= midSplit; k++) {
        const u = k / midSplit;
        const tk = safeTime(tStart + (tMid - tStart) * u, prevFaderT);
        prevFaderT = tk;
        const gVal = Math.max(0.0001, 0.55 + 0.45 * 0.5 * (1 + Math.cos(Math.PI * u)));
        outNodes.deckFader.gain.linearRampToValueAtTime(gVal, tk);
      }
      for (let k = 1; k <= nBridgeSteps - midSplit; k++) {
        const u = k / (nBridgeSteps - midSplit);
        const tk = k === nBridgeSteps - midSplit
          ? safeTime(tOutFadeEnd, prevFaderT)
          : safeTime(tMid + (tOutFadeEnd - tMid) * u, prevFaderT);
        prevFaderT = tk;
        const gVal = k === nBridgeSteps - midSplit
          ? 0.0001
          : Math.max(0.0001, 0.55 * 0.5 * (1 + Math.cos(Math.PI * u)));
        outNodes.deckFader.gain.linearRampToValueAtTime(gVal, tk);
      }
      const tFadeSilence = safeTime(prevFaderT + 0.02, prevFaderT);
      outNodes.deckFader.gain.setValueAtTime(0.0, tFadeSilence);

      outNodes.bassShelf.gain.cancelScheduledValues(tStart);
      outNodes.bassShelf.gain.setValueAtTime(0, tStart);
      outNodes.bassShelf.gain.linearRampToValueAtTime(-10, safeTime(tMid, tStart));

      outNodes.highpass.frequency.cancelScheduledValues(tStart);
      outNodes.highpass.frequency.setValueAtTime(10, tStart);
      outNodes.highpass.frequency.exponentialRampToValueAtTime(160, prevFaderT);
      outNodes.highpass.Q.cancelScheduledValues(tStart);
      outNodes.highpass.Q.setValueAtTime(0.707, tStart);

      outNodes.lowpass.frequency.cancelScheduledValues(tStart);
      outNodes.lowpass.frequency.setValueAtTime(20000, tStart);
      outNodes.lowpass.frequency.exponentialRampToValueAtTime(isSmoothBridge ? 680 : 440, prevFaderT);
      outNodes.lowpass.Q.cancelScheduledValues(tStart);
      outNodes.lowpass.Q.setValueAtTime(0.707, tStart);
      outNodes.lowpass.Q.linearRampToValueAtTime(1.35, safeTime(tMid, tStart));
      outNodes.lowpass.Q.linearRampToValueAtTime(0.95, prevFaderT);

      const revStopT = safeTime(prevFaderT, safeTime(tMid, tStart));
      outNodes.reverbSend.gain.cancelScheduledValues(tStart);
      outNodes.reverbSend.gain.setValueAtTime(0.0, tStart);
      outNodes.reverbSend.gain.linearRampToValueAtTime(0.52, safeTime(tMid, tStart));
      outNodes.reverbSend.gain.linearRampToValueAtTime(0.0, revStopT);

      outNodes.echoSend.gain.cancelScheduledValues(tStart);
      outNodes.echoSend.gain.setValueAtTime(0.0, tStart);
      outNodes.echoSend.gain.linearRampToValueAtTime(isSmoothBridge ? 0.14 : 0.24, safeTime(tMid, tStart));
      outNodes.echoSend.gain.linearRampToValueAtTime(0.0, revStopT);

      outDeck.scheduleStopAt(tFadeSilence + 0.02);

      // Entrante arranca antes del corte (tInStart) abriendo filtro y reverb suavemente
      inDeck.applyTrimGain(tInStart);
      inDeck.startAt(tInStart, plan.inOffset, plan.rateIn, () => {
        if (this.activeDeck === inDeck) {
          this.onTrackEnded?.(inDeck);
        }
      });

      inNodes.deckFader.gain.cancelScheduledValues(tInStart);
      inNodes.deckFader.gain.setValueAtTime(0.0001, tInStart);
      inNodes.deckFader.gain.linearRampToValueAtTime(1.0, tInGainFull);

      inNodes.lowpass.frequency.cancelScheduledValues(tInStart);
      inNodes.lowpass.frequency.setValueAtTime(isSmoothBridge ? 1400 : 900, tInStart);
      inNodes.lowpass.frequency.exponentialRampToValueAtTime(20000, tInFilterOpen);

      inNodes.reverbSend.gain.cancelScheduledValues(tInStart);
      inNodes.reverbSend.gain.setValueAtTime(0.22, tInStart);
      inNodes.reverbSend.gain.linearRampToValueAtTime(0.0, tInRevEnd);

      if (!cfg?.carryTempo || inDeck.track?.playToEnd) {
        const songAtEnd = plan.inOffset + Math.max(0.6, tEnd - tInStart) * plan.rateIn;
        this.scheduleTempoReturnToUnity(inDeck, songAtEnd, inAn, opts.inSegment, plan.rateIn);
      }
    } else {
      // Beatmatched 4-bar crossfade ("club", "echo", "smooth") with exact cutoff at bar 5 downbeat
      tEnd = tStart + crossfadeReal;
      const midAligned = tStart + midBars * barReal;
      tMid = Math.max(tStart + Math.min(0.4, crossfadeReal * 0.3), Math.min(tEnd - Math.min(0.3, crossfadeReal * 0.25), midAligned));

      inDeck.startAt(tStart, plan.inOffset, plan.rateIn, () => {
        if (this.activeDeck === inDeck) {
          this.onTrackEnded?.(inDeck);
        }
      });

      // Smooth crossfade volume curves (32 steps) with sample-accurate silence at tEnd
      const nSteps = 32;
      outNodes.deckFader.gain.cancelScheduledValues(tStart);
      outNodes.deckFader.gain.setValueAtTime(1.0, tStart);
      inNodes.deckFader.gain.cancelScheduledValues(tStart);
      inNodes.deckFader.gain.setValueAtTime(0.0001, tStart);
      for (let k = 1; k <= nSteps; k++) {
        const frac = k / nSteps;
        const tk = k === nSteps ? Math.max(tStart + 0.02, tEnd - 0.015) : tStart + crossfadeReal * frac;
        const inG = k === nSteps ? 1.0 : Math.max(0.0001, frac <= 0.5 ? 0.85 * Math.sin(frac * Math.PI) : 0.85 + 0.15 * ((frac - 0.5) / 0.5));
        const outG = k === nSteps ? 0.0001 : Math.max(0.0001, frac <= 0.5 ? 1 - 0.15 * (frac / 0.5) : 0.85 * Math.cos((frac - 0.5) * Math.PI));
        outNodes.deckFader.gain.linearRampToValueAtTime(outG, tk);
        inNodes.deckFader.gain.linearRampToValueAtTime(inG, tk);
      }
      outNodes.deckFader.gain.setValueAtTime(0.0, tEnd);
      outNodes.echoSend.gain.setValueAtTime(0.0, tEnd);
      outNodes.reverbSend.gain.setValueAtTime(0.0, tEnd);
      outDeck.scheduleStopAt(tEnd + 0.01);

      // Uniform EQ across all matched modes: bass swap at downbeat tMid + HPF/mid pocket
      const tSwapEnd = Math.min(tEnd - 0.04, tMid + beatReal);
      inNodes.bassShelf.gain.cancelScheduledValues(tStart);
      inNodes.bassShelf.gain.setValueAtTime(-24, tStart);
      inNodes.bassShelf.gain.setValueAtTime(-24, tMid);
      inNodes.bassShelf.gain.linearRampToValueAtTime(0, tSwapEnd);

      outNodes.bassShelf.gain.cancelScheduledValues(tStart);
      outNodes.bassShelf.gain.setValueAtTime(0, tStart);
      outNodes.bassShelf.gain.setValueAtTime(0, tMid);
      outNodes.bassShelf.gain.linearRampToValueAtTime(-24, tSwapEnd);

      inNodes.highpass.frequency.cancelScheduledValues(tStart);
      inNodes.highpass.frequency.setValueAtTime(180, tStart);
      inNodes.highpass.frequency.exponentialRampToValueAtTime(10, tMid);

      inNodes.midPeak.gain.cancelScheduledValues(tStart);
      inNodes.midPeak.gain.setValueAtTime(-3, tStart);
      inNodes.midPeak.gain.setValueAtTime(-3, tMid);
      inNodes.midPeak.gain.linearRampToValueAtTime(0, Math.min(tEnd, tMid + beatReal * 2));

      outNodes.highpass.frequency.cancelScheduledValues(tStart);
      outNodes.highpass.frequency.setValueAtTime(10, tStart);
      outNodes.highpass.frequency.setValueAtTime(10, tMid);
      outNodes.highpass.frequency.exponentialRampToValueAtTime(600, tEnd);

      // FX accents by mode
      if (plan.method === "club") {
        const tEcho0 = Math.max(tMid, tEnd - beatReal * 2);
        outNodes.echoSend.gain.setValueAtTime(0, tStart);
        outNodes.echoSend.gain.setValueAtTime(0, tEcho0);
        outNodes.echoSend.gain.linearRampToValueAtTime(0.32, Math.max(tEcho0 + 0.04, tEnd - 0.14));
        outNodes.echoSend.gain.linearRampToValueAtTime(0, tEnd);
        if (fxMode === "club" || cfg?.fxStyle === "club") {
          this.scheduleClubFx(tStart, tMid, bpmOutCross);
        }
      } else if (plan.method === "echo") {
        outNodes.echoSend.gain.setValueAtTime(0, tStart);
        outNodes.echoSend.gain.setValueAtTime(0, tMid);
        outNodes.echoSend.gain.linearRampToValueAtTime(0.35, Math.max(tMid + 0.1, tEnd - 0.2));
        outNodes.echoSend.gain.linearRampToValueAtTime(0, tEnd);
      } else {
        outNodes.reverbSend.gain.setValueAtTime(0, tStart);
        outNodes.reverbSend.gain.setValueAtTime(0, tMid);
        outNodes.reverbSend.gain.linearRampToValueAtTime(0.3, Math.max(tMid + 0.1, tEnd - 0.2));
        outNodes.reverbSend.gain.linearRampToValueAtTime(0, tEnd);
      }

      // Regresar suavemente a 1.0x (bypass puro) si no se mantiene tempo
      if (!cfg?.carryTempo || inDeck.track?.playToEnd) {
        const songAtEnd = plan.inOffset + crossfadeReal * plan.rateIn;
        this.scheduleTempoReturnToUnity(inDeck, songAtEnd, inAn, opts.inSegment, plan.rateIn);
      }
    }

    if (cfg?.finalRamp && inDeck.track.id === cfg.finalRamp.trackId) {
      this.scheduleFinalRampOnDeck(inDeck, cfg.finalRamp);
    }

    const midDelay = Math.max(0, (tMid - ctx.currentTime) * 1000);
    const endDelay = Math.max(midDelay + 60, (tEnd - ctx.currentTime) * 1000 + 25);

    const midTimer = setTimeout(() => this.triggerTransitionSwitch(myGen), midDelay);
    const endTimer = setTimeout(() => this.completeTransition(myGen), endDelay);

    this.transition = {
      outDeck,
      inDeck,
      Ts: plan.Ts,
      tStart,
      tMid,
      tEnd,
      rampStartCtx: outDeck.ctxTimeAt(plan.rampStart),
      bars: plan.bars || 4,
      barReal,
      method: plan.method,
      fxLabel: plan.fxLabel,
      bpmSync: plan.bpmSync,
      bpmOutEff: plan.bpmMeet || plan.bpmOutEff,
      rateOutTarget: plan.rateOutTarget,
      rateIn: plan.rateIn,
      switched: false,
      midTimer,
      endTimer,
      gen: myGen,
    };
    return this.transition;
  }

  triggerTransitionSwitch(expectedGen = null) {
    const tr = this.transition;
    if (!tr || tr.switched) return;
    if (expectedGen != null && expectedGen !== this.transGen) return;
    tr.switched = true;
    this.activeDeck = tr.inDeck;
    this.onTransitionSwitch?.(tr.inDeck, tr.outDeck);
    this.onTransportChange?.();
  }

  completeTransition(expectedGen = null) {
    const tr = this.transition;
    if (!tr) return;
    if (expectedGen != null && expectedGen !== this.transGen) return;
    if (tr.midTimer) clearTimeout(tr.midTimer);
    if (tr.endTimer) clearTimeout(tr.endTimer);
    if (!tr.switched) {
      tr.switched = true;
      this.activeDeck = tr.inDeck;
      this.onTransitionSwitch?.(tr.inDeck, tr.outDeck);
    }
    this.transition = null;
    this.stopActiveFxNodes();
    const { outDeck, inDeck } = tr;
    if (outDeck !== inDeck && !outDeck.disposed) {
      outDeck.pause();
      outDeck.dispose();
      this.decks.delete(outDeck.key);
    }
    if (inDeck && !inDeck.disposed && this.ctx) {
      inDeck.resetMixNodesToNeutral?.(this.ctx, this.levelVolume);
      inDeck.disconnectFxBuses?.();
    }
    this.activeDeck = inDeck;
    this.onTransitionComplete?.(inDeck);
    this.onTransportChange?.();
  }

  checkTransitionClock() {
    const tr = this.transition;
    if (!tr || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (!tr.switched && now >= tr.tMid) {
      this.triggerTransitionSwitch(tr.gen);
    }
    if (this.transition && now >= tr.tEnd + 0.03) {
      this.completeTransition(tr.gen);
    }
  }

  getTransitionProgress() {
    if (!this.transition) return null;
    const now = this.ctx ? this.ctx.currentTime : 0;
    const { outDeck, inDeck, tStart, tEnd, rampStartCtx, bars, barReal, method, fxLabel, bpmSync, bpmOutEff } = this.transition;
    const phase = now < tStart ? "pending" : "mixing";
    const progress = now <= tStart ? 0 : Math.min(1, (now - tStart) / Math.max(0.1, tEnd - tStart));
    const rampTotal = Math.max(0.1, tStart - (rampStartCtx ?? tStart));
    const rampProgress =
      phase === "pending" && tStart > (rampStartCtx ?? tStart)
        ? Math.max(0, Math.min(1, (now - rampStartCtx) / rampTotal))
        : 0;
    const totBars = bars || 4;
    const barIndex =
      phase === "mixing"
        ? Math.min(totBars, Math.max(1, Math.floor((now - tStart) / Math.max(0.1, barReal || 1)) + 1))
        : 0;
    const beatDur = 60 / Math.max(40, bpmOutEff || 120);
    const beatPhase = phase === "mixing" ? ((now - tStart) % beatDur) / beatDur : 0;
    return {
      phase,
      progress,
      rampProgress,
      bars: totBars,
      barIndex,
      method,
      fxLabel,
      bpmSync,
      beatPhase,
      outTrack: outDeck?.track || null,
      inTrack: inDeck?.track || null,
    };
  }

  scheduleOutroFadeOut(deck, fadeSec, onComplete) {
    if (!this.ctx || !deck || deck.disposed) return;
    if (this.fadeEndTimer) clearTimeout(this.fadeEndTimer);
    const now = this.ctx.currentTime;
    const nodes = deck.connectFxBuses();
    const fader = nodes.deckFader.gain;
    const curVal = fader.value;
    fader.cancelScheduledValues(now);
    fader.setValueAtTime(curVal, now);
    fader.linearRampToValueAtTime(0.0001, now + fadeSec);
    if (nodes.lowpass) {
      nodes.lowpass.frequency.cancelScheduledValues(now);
      nodes.lowpass.frequency.setValueAtTime(Math.max(520, nodes.lowpass.frequency.value || 20000), now);
      nodes.lowpass.frequency.exponentialRampToValueAtTime(520, now + fadeSec);
    }
    if (nodes.reverbSend) {
      nodes.reverbSend.gain.cancelScheduledValues(now);
      nodes.reverbSend.gain.setValueAtTime(0, now);
      nodes.reverbSend.gain.linearRampToValueAtTime(0.36, now + fadeSec * 0.5);
      nodes.reverbSend.gain.linearRampToValueAtTime(0, now + fadeSec);
    }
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
