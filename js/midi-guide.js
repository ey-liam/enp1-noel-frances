import { createSoftLimiterShaper, loadJsonStorage, saveJsonStorage } from "./engine.js?v=40";

const STORAGE_MIDI_KEY = "enp1_noel_midi_v1";

export const MIDI_NOTE_NAMES_LATIN = [
  "Do",
  "Do#",
  "Re",
  "Re#",
  "Mi",
  "Fa",
  "Fa#",
  "Sol",
  "Sol#",
  "La",
  "La#",
  "Si",
];

export function formatLatinNote(midi) {
  const m = Math.round(Number(midi));
  if (!Number.isFinite(m) || m < 0 || m > 127) return "—";
  const name = MIDI_NOTE_NAMES_LATIN[((m % 12) + 12) % 12];
  const oct = Math.floor(m / 12) - 1;
  return `${name}${oct}`;
}

function midiToHz(midi) {
  return 440.0 * Math.pow(2.0, (midi - 69.0) / 12.0);
}

const PIANO_SF_CDN =
  "https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/acoustic_grand_piano-mp3";
const PIANO_SF_SAMPLES = [
  [60, "C4"],
  [63, "Eb4"],
  [66, "Gb4"],
  [69, "A4"],
  [72, "C5"],
  [75, "Eb5"],
  [48, "C3"],
  [51, "Eb3"],
  [54, "Gb3"],
  [57, "A3"],
  [78, "Gb5"],
  [81, "A5"],
  [84, "C6"],
];

export class MidiGuideController {
  constructor(engine) {
    this.engine = engine;
    this.cache = new Map(); // trackId -> parsed JSON data
    this.pendingLoads = new Map();
    this.currentTrack = null;
    this.currentData = null;

    const saved = loadJsonStorage(STORAGE_MIDI_KEY, {});
    this.enabled = false;
    this.masterGainPct = Number.isFinite(saved.masterGainPct)
      ? Math.max(0, Math.min(150, Math.round(saved.masterGainPct)))
      : 90;
    this.bySong = saved.bySong && typeof saved.bySong === "object" ? saved.bySong : {};
    this.soloBySong = {}; // trackId -> voiceKey | null (session-only quick solo)

    this.masterGainNode = null;
    this.limiterNode = null;
    this.voiceBusMap = new Map(); // voiceKey -> { gainNode, panNode }
    this.activeVoices = new Set();
    this.scheduledIdx = new Map();
    this.timerId = null;

    this.lastRunSig = "";
    this.lastSchedulePos = 0;
    this.onChange = null;

    this.pianoBuffers = new Map(); // sampleMidi -> AudioBuffer
    this.pianoLoadStarted = false;
    this.pianoLoadPromise = null;
    this._pianoContext = null;
  }

  persist() {
    saveJsonStorage(STORAGE_MIDI_KEY, {
      masterGainPct: this.masterGainPct,
      bySong: this.bySong,
    });
  }

  ensureAudioBus() {
    const ctx = this.engine.ctx;
    if (!ctx) return null;
    if (!this.masterGainNode || this.masterGainNode.context !== ctx) {
      this.voiceBusMap.clear();
      this.masterGainNode = ctx.createGain();
      this.masterGainNode.gain.value = (this.masterGainPct / 100) * 0.44;
      this.limiterNode = createSoftLimiterShaper(ctx, 0.85, 0.985);
      if (this.limiterNode) {
        this.masterGainNode.connect(this.limiterNode);
        this.limiterNode.connect(ctx.destination);
      } else {
        this.masterGainNode.connect(ctx.destination);
      }
    }
    this.ensurePianoSamples();
    return this.masterGainNode;
  }

  ensurePianoSamples() {
    const ctx = this.engine.ctx;
    if (!ctx) return null;
    if (this._pianoContext && this._pianoContext !== ctx) {
      this.pianoBuffers.clear();
      this.pianoLoadStarted = false;
      this.pianoLoadPromise = null;
    }
    this._pianoContext = ctx;
    if (this.pianoLoadStarted) return this.pianoLoadPromise;

    this.pianoLoadStarted = true;
    const targetCtx = ctx;
    this.pianoLoadPromise = Promise.allSettled(
      PIANO_SF_SAMPLES.map(async ([sampleMidi, noteName]) => {
        try {
          const resp = await fetch(`${PIANO_SF_CDN}/${noteName}.mp3`, {
            mode: "cors",
            cache: "force-cache",
          });
          if (!resp.ok) return null;
          const ab = await resp.arrayBuffer();
          const buf = await targetCtx.decodeAudioData(ab);
          if (this._pianoContext === targetCtx && buf) {
            this.pianoBuffers.set(sampleMidi, buf);
          }
          return buf;
        } catch {
          return null;
        }
      })
    );
    return this.pianoLoadPromise;
  }

  findNearestPianoSample(midiPitch) {
    if (!this.pianoBuffers.size) return null;
    let bestMidi = -1;
    let bestBuf = null;
    let bestDist = Infinity;
    for (const [sampleMidi, buf] of this.pianoBuffers.entries()) {
      const dist = Math.abs(midiPitch - sampleMidi);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = sampleMidi;
        bestBuf = buf;
      }
    }
    if (!bestBuf || bestDist > 9) return null;
    return { sampleMidi: bestMidi, buffer: bestBuf };
  }

  getVoiceBus(voiceDef) {
    const ctx = this.engine.ctx;
    const master = this.ensureAudioBus();
    if (!ctx || !master) return null;
    let bus = this.voiceBusMap.get(voiceDef.key);
    if (!bus || bus.gainNode.context !== ctx) {
      const gainNode = ctx.createGain();
      const panNode = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
      if (panNode) {
        panNode.pan.value = Math.max(-0.85, Math.min(0.85, Number(voiceDef.pan) || 0));
        gainNode.connect(panNode);
        panNode.connect(master);
      } else {
        gainNode.connect(master);
      }
      bus = { gainNode, panNode };
      this.voiceBusMap.set(voiceDef.key, bus);
    }
    const trackId = this.currentData?.id || this.currentTrack?.id;
    const targetGain = this.effectiveVoiceGain(trackId, voiceDef.key);
    bus.gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.015);
    return bus;
  }

  getSongVoiceState(trackOrId) {
    const track = typeof trackOrId === "object" ? trackOrId : null;
    const tid = track ? track.id : String(trackOrId || "");
    if (!tid) return {};
    const voiceDefs =
      this.cache.get(tid)?.voices ||
      track?.midi?.voices ||
      (this.currentTrack?.id === tid ? this.currentTrack?.midi?.voices : null) ||
      [];
    if (!this.bySong[tid]) this.bySong[tid] = {};
    const cur = this.bySong[tid];
    for (const v of voiceDefs) {
      if (!cur[v.key]) {
        cur[v.key] = {
          enabled: true,
          gainPct: Number.isFinite(v.defaultGain) ? v.defaultGain : 100,
        };
      }
    }
    return cur;
  }

  getSoloVoice(trackId) {
    return this.soloBySong[trackId] || null;
  }

  effectiveVoiceGain(trackId, voiceKey) {
    if (!trackId) return 0;
    const st = this.getSongVoiceState(trackId)[voiceKey];
    if (!st) return 1.0;
    const solo = this.soloBySong[trackId];
    if (solo) {
      return solo === voiceKey ? Math.max(0.05, st.gainPct / 100) : 0;
    }
    return st.enabled ? st.gainPct / 100 : 0;
  }

  applyAllGains() {
    const ctx = this.engine.ctx;
    if (!ctx || !this.masterGainNode) return;
    const now = ctx.currentTime;
    this.masterGainNode.gain.setTargetAtTime((this.masterGainPct / 100) * 0.44, now, 0.015);
    const tid = this.currentData?.id || this.currentTrack?.id;
    if (!tid) return;
    for (const [vKey, bus] of this.voiceBusMap.entries()) {
      bus.gainNode.gain.setTargetAtTime(this.effectiveVoiceGain(tid, vKey), now, 0.015);
    }
  }

  async loadForTrack(track) {
    if (!track?.midi?.src || track?.midi?.maintenance) {
      this.currentTrack = track || null;
      this.currentData = null;
      this.stopAllVoices();
      if (this.enabled) {
        this.enabled = false;
        this.stopTimer();
      }
      return null;
    }
    this.currentTrack = track;
    if (this.cache.has(track.id)) {
      this.currentData = this.cache.get(track.id);
      this.getSongVoiceState(track);
      this.syncScheduler();
      return this.currentData;
    }
    if (this.pendingLoads.has(track.id)) {
      return this.pendingLoads.get(track.id);
    }

    const p = fetch(`./${track.midi.src}?v=40`, { cache: "no-cache" })
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      })
      .then((data) => {
        this.cache.set(track.id, data);
        this.pendingLoads.delete(track.id);
        if (this.currentTrack?.id === track.id) {
          this.currentData = data;
          this.getSongVoiceState(track);
          this.applyAllGains();
          this.syncScheduler();
          this.onChange?.();
        }
        return data;
      })
      .catch(() => {
        this.pendingLoads.delete(track.id);
        return null;
      });
    this.pendingLoads.set(track.id, p);
    return p;
  }

  setEnabled(val) {
    const blocked = Boolean(!this.currentTrack?.midi?.src || this.currentTrack?.midi?.maintenance);
    const next = blocked ? false : Boolean(val);
    this.enabled = next;
    if (next) {
      this.ensureAudioBus();
      this.ensurePianoSamples();
      if (this.currentTrack?.midi) {
        this.loadForTrack(this.currentTrack);
      }
      this.resetScheduleCursors(this.engine.activeDeck?.currentSongTime() || 0, true);
      this.startTimer();
    } else {
      this.stopTimer();
      this.stopAllVoices();
    }
    this.onChange?.();
  }

  setMasterGainPct(pct) {
    this.masterGainPct = Math.max(0, Math.min(150, Math.round(Number(pct) || 0)));
    this.persist();
    this.applyAllGains();
  }

  setVoiceGainPct(track, voiceKey, pct) {
    if (!track) return;
    const st = this.getSongVoiceState(track);
    if (!st[voiceKey]) st[voiceKey] = { enabled: true, gainPct: 100 };
    const clean = Math.max(0, Math.min(150, Math.round(Number(pct) || 0)));
    st[voiceKey].gainPct = clean;
    st[voiceKey].enabled = clean > 0;
    this.persist();
    this.applyAllGains();
  }

  toggleVoiceEnabled(track, voiceKey) {
    if (!track) return;
    const st = this.getSongVoiceState(track);
    if (!st[voiceKey]) st[voiceKey] = { enabled: true, gainPct: 100 };
    const next = !st[voiceKey].enabled;
    st[voiceKey].enabled = next;
    if (next && st[voiceKey].gainPct === 0) st[voiceKey].gainPct = 100;
    if (!next && this.soloBySong[track.id] === voiceKey) {
      this.soloBySong[track.id] = null;
    }
    this.persist();
    this.applyAllGains();
  }

  toggleVoiceSolo(track, voiceKey) {
    if (!track) return;
    const curSolo = this.soloBySong[track.id] || null;
    if (curSolo === voiceKey) {
      this.soloBySong[track.id] = null;
    } else {
      this.soloBySong[track.id] = voiceKey;
      const st = this.getSongVoiceState(track);
      if (st[voiceKey] && (!st[voiceKey].enabled || st[voiceKey].gainPct === 0)) {
        st[voiceKey].enabled = true;
        if (st[voiceKey].gainPct === 0) st[voiceKey].gainPct = 100;
        this.persist();
      }
    }
    this.applyAllGains();
  }

  resetSongVoices(track) {
    if (!track) return;
    delete this.bySong[track.id];
    this.soloBySong[track.id] = null;
    this.getSongVoiceState(track);
    this.persist();
    this.applyAllGains();
  }

  startTimer() {
    if (this.timerId !== null) return;
    this.timerId = setInterval(() => this.tick(), 28);
  }

  stopTimer() {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  stopAllVoices() {
    const ctx = this.engine.ctx;
    const now = ctx ? ctx.currentTime : 0;
    for (const v of this.activeVoices) {
      try {
        v.forceStop(now);
      } catch {}
    }
    this.activeVoices.clear();
    this.scheduledIdx.clear();
  }

  onTransportEvent() {
    this.lastRunSig = "";
    this.stopAllVoices();
    if (this.enabled && this.engine.activeDeck?.isPlaying && !this.engine.transition) {
      this.resetScheduleCursors(this.engine.activeDeck.currentSongTime(), true);
      this.startTimer();
      this.tick();
    } else {
      this.stopTimer();
    }
  }

  syncScheduler() {
    if (!this.enabled) return;
    const deck = this.engine.activeDeck;
    if (!deck || !deck.isPlaying || this.engine.transition || !this.currentData) {
      this.stopAllVoices();
      return;
    }
    this.resetScheduleCursors(deck.currentSongTime(), true);
    this.startTimer();
    this.tick();
  }

  findStartIdx(notes, fromSec) {
    let lo = 0;
    let hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const n = notes[mid];
      if (n[0] + n[1] <= fromSec) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  resetScheduleCursors(songSec, triggerCarryover = false) {
    const data = this.currentData;
    const deck = this.engine.activeDeck;
    if (!data || !deck) return;
    this.lastSchedulePos = songSec;
    for (const voice of data.voices || []) {
      const notes = voice.notes || [];
      let idx = this.findStartIdx(notes, songSec);
      if (triggerCarryover && idx < notes.length) {
        const n = notes[idx];
        const nStart = n[0];
        const nDur = n[1];
        const remSong = nStart + nDur - songSec;
        if (nStart < songSec - 0.015 && remSong > 0.07) {
          const rate = deck.currentRate();
          const ctx = this.engine.ctx;
          if (ctx) {
            this.scheduleNote(voice, n[2], n[3], ctx.currentTime + 0.008, remSong / Math.max(0.25, rate), true);
          }
          idx += 1;
        }
      }
      this.scheduledIdx.set(voice.key, idx);
    }
  }

  scheduleNote(voiceDef, midiPitch, velocity, whenCtx, durCtx, isResume = false) {
    const ctx = this.engine.ctx;
    if (!ctx || durCtx < 0.04) return;
    const bus = this.getVoiceBus(voiceDef);
    if (!bus) return;

    const now = ctx.currentTime;
    const t0 = Math.max(now, whenCtx);
    const velGain = Math.max(0.22, Math.min(1.0, (velocity || 90) / 115));
    const isLead = voiceDef.role === "lead" || voiceDef.role === "lead2";
    const sample = this.findNearestPianoSample(midiPitch);

    if (sample?.buffer) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = sample.buffer;
        src.playbackRate.setValueAtTime(
          Math.pow(2.0, (midiPitch - sample.sampleMidi) / 12.0),
          t0
        );

        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(isLead ? 4400 : 2800, t0);
        filter.Q.value = 0.55;

        const env = ctx.createGain();
        const atk = isResume ? 0.012 : isLead ? 0.004 : 0.008;
        const rel = Math.min(0.24, Math.max(0.14, durCtx * 0.32));
        const tPeak = t0 + atk;
        const tEnd = Math.max(tPeak + 0.015, t0 + durCtx);
        const tStop = tEnd + rel;
        const peakAmp = velGain * (isLead ? 0.96 : 0.72);
        const tailAmp = peakAmp * (durCtx > 0.6 ? 0.74 : 0.88);

        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peakAmp, tPeak);
        if (tEnd - tPeak > 0.08) {
          env.gain.exponentialRampToValueAtTime(Math.max(0.001, tailAmp), tEnd);
        } else {
          env.gain.setValueAtTime(Math.max(0.001, peakAmp), tEnd);
        }
        env.gain.linearRampToValueAtTime(0.0001, tStop);

        src.connect(filter);
        filter.connect(env);
        env.connect(bus.gainNode);

        let stopped = false;
        const cleanup = () => {
          this.activeVoices.delete(handle);
          try { src.disconnect(); } catch {}
          try { filter.disconnect(); } catch {}
          try { env.disconnect(); } catch {}
        };
        const handle = {
          voiceKey: voiceDef.key,
          forceStop: (cutAt) => {
            if (stopped) return;
            stopped = true;
            const c = Math.max(ctx.currentTime, cutAt);
            try {
              env.gain.cancelScheduledValues(c);
              env.gain.setValueAtTime(Math.max(0.0001, env.gain.value || 0.1), c);
              env.gain.linearRampToValueAtTime(0.0001, c + 0.025);
              src.stop(c + 0.032);
            } catch {
              cleanup();
            }
          },
        };
        this.activeVoices.add(handle);
        src.onended = cleanup;

        src.start(t0);
        src.stop(tStop + 0.02);
        return;
      } catch {}
    }

    const freq = midiToHz(midiPitch);

    try {
      // Síntesis suave estilo piano acústico (offline o mientras cargan las muestras FluidR3)
      const osc1 = ctx.createOscillator();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, t0);

      const osc2 = ctx.createOscillator();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(freq * 2.0, t0);

      const osc3 = ctx.createOscillator();
      osc3.type = "sine";
      osc3.frequency.setValueAtTime(freq * 3.0, t0);

      const g2 = ctx.createGain();
      g2.gain.value = isLead ? 0.26 : 0.20;
      const g3 = ctx.createGain();
      g3.gain.value = isLead ? 0.08 : 0.05;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      const startCutoff = Math.min(isLead ? 3200 : 2500, Math.max(900, freq * 5.0));
      const sustainCutoff = Math.min(startCutoff, Math.max(680, 900));
      filter.frequency.setValueAtTime(startCutoff, t0);
      filter.frequency.exponentialRampToValueAtTime(sustainCutoff, t0 + 0.36);
      filter.Q.value = 0.55;

      const env = ctx.createGain();
      const atk = isResume ? 0.012 : isLead ? 0.006 : 0.010;
      const rel = Math.min(0.12, Math.max(0.06, durCtx * 0.28));
      const tPeak = t0 + atk;
      const tEnd = Math.max(tPeak + 0.014, t0 + durCtx);
      const tStop = tEnd + rel;
      const peakAmp = velGain * (isLead ? 0.88 : 0.66);
      const decayAmp = peakAmp * (durCtx > 0.5 ? 0.42 : 0.68);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peakAmp, tPeak);
      if (tEnd - tPeak > 0.06) {
        env.gain.exponentialRampToValueAtTime(Math.max(0.001, decayAmp), tEnd);
      } else {
        env.gain.setValueAtTime(Math.max(0.001, peakAmp), tEnd);
      }
      env.gain.linearRampToValueAtTime(0.0001, tStop);

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      osc3.connect(g3);
      g3.connect(filter);
      filter.connect(env);
      env.connect(bus.gainNode);

      let stopped = false;
      const cleanup = () => {
        this.activeVoices.delete(handle);
        try { osc1.disconnect(); } catch {}
        try { osc2.disconnect(); } catch {}
        try { osc3.disconnect(); } catch {}
        try { g2.disconnect(); } catch {}
        try { g3.disconnect(); } catch {}
        try { filter.disconnect(); } catch {}
        try { env.disconnect(); } catch {}
      };
      const handle = {
        voiceKey: voiceDef.key,
        forceStop: (cutAt) => {
          if (stopped) return;
          stopped = true;
          const c = Math.max(ctx.currentTime, cutAt);
          try {
            env.gain.cancelScheduledValues(c);
            env.gain.setValueAtTime(Math.max(0.0001, env.gain.value || 0.1), c);
            env.gain.linearRampToValueAtTime(0.0001, c + 0.022);
            osc1.stop(c + 0.028);
            osc2.stop(c + 0.028);
            osc3.stop(c + 0.028);
          } catch {
            cleanup();
          }
        },
      };
      this.activeVoices.add(handle);
      osc1.onended = cleanup;

      osc1.start(t0);
      osc2.start(t0);
      osc3.start(t0);
      osc1.stop(tStop + 0.02);
      osc2.stop(tStop + 0.02);
      osc3.stop(tStop + 0.02);
    } catch {}
  }

  tick() {
    if (!this.enabled) return;
    const deck = this.engine.activeDeck;
    const data = this.currentData;
    const ctx = this.engine.ctx;
    if (
      !ctx ||
      !deck ||
      deck.disposed ||
      !deck.isPlaying ||
      this.engine.transition ||
      !data ||
      deck.track?.id !== data.id
    ) {
      if (this.activeVoices.size > 0) this.stopAllVoices();
      return;
    }

    const rate = deck.currentRate();
    const sig = `${deck.key}|${deck.playGen}|${rate.toFixed(3)}|${data.id}`;
    const pos = deck.currentSongTime();

    if (sig !== this.lastRunSig || pos < this.lastSchedulePos - 0.12) {
      this.lastRunSig = sig;
      this.stopAllVoices();
      this.resetScheduleCursors(pos, true);
    }
    this.lastSchedulePos = pos;

    const horizon = pos + 0.15 * Math.max(0.4, rate);
    for (const voice of data.voices || []) {
      const notes = voice.notes || [];
      let idx = this.scheduledIdx.get(voice.key);
      if (idx == null) {
        idx = this.findStartIdx(notes, pos);
      }
      while (idx < notes.length) {
        const n = notes[idx];
        const s = n[0];
        const d = n[1];
        if (s > horizon) break;
        if (s + d > pos + 0.015) {
          const startCtx = s <= pos ? ctx.currentTime + 0.005 : deck.ctxTimeAt(s);
          const remSong = s < pos ? s + d - pos : d;
          const durCtx = remSong / Math.max(0.25, rate);
          this.scheduleNote(voice, n[2], n[3], startCtx, durCtx, s < pos - 0.01);
        }
        idx += 1;
      }
      this.scheduledIdx.set(voice.key, idx);
    }
  }

  getActiveNotesAt(songSec) {
    const data = this.currentData;
    const result = {};
    const activeLabels = [];
    if (!data || !Array.isArray(data.voices)) {
      return { byVoice: result, summary: "—" };
    }
    const tid = data.id;
    for (const v of data.voices) {
      const notes = v.notes || [];
      let lo = 0;
      let hi = notes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (notes[mid][0] + notes[mid][1] < songSec) lo = mid + 1;
        else hi = mid;
      }
      let noteName = null;
      if (lo < notes.length) {
        const n = notes[lo];
        if (n[0] <= songSec + 0.01 && songSec <= n[0] + n[1] + 0.01) {
          noteName = formatLatinNote(n[2]);
        }
      }
      result[v.key] = noteName;
      if (noteName && this.effectiveVoiceGain(tid, v.key) > 0) {
        activeLabels.push(noteName);
      }
    }
    const uniq = [];
    for (const lbl of activeLabels) {
      if (!uniq.includes(lbl)) uniq.push(lbl);
      if (uniq.length >= 3) break;
    }
    return {
      byVoice: result,
      summary: uniq.length ? uniq.join(" · ") : "—",
    };
  }

  getLoadedVoiceKeys() {
    return (this.currentData?.voices || []).map((v) => v.key);
  }

  activeNodesCount() {
    return this.activeVoices.size;
  }
}
