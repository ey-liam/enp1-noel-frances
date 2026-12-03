import { createSoftLimiterShaper, loadJsonStorage, saveJsonStorage } from "./engine.js?v=18";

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
    return this.masterGainNode;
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

    const p = fetch(`./${track.midi.src}?v=18`, { cache: "no-cache" })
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
    const freq = midiToHz(midiPitch);
    const velGain = Math.max(0.22, Math.min(1.0, (velocity || 90) / 115));
    const isLead = voiceDef.role === "lead" || voiceDef.role === "lead2";

    try {
      const osc1 = ctx.createOscillator();
      osc1.type = isLead ? "triangle" : "triangle";
      osc1.frequency.setValueAtTime(freq, t0);

      const osc2 = ctx.createOscillator();
      osc2.type = isLead ? "sine" : "sawtooth";
      osc2.frequency.setValueAtTime(isLead ? freq * 2.0 : freq, t0);

      const g2 = ctx.createGain();
      g2.gain.value = isLead ? 0.24 : 0.14;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(
        Math.min(isLead ? 4600 : 3200, Math.max(600, freq * (isLead ? 5.2 : 3.8))),
        t0
      );
      filter.Q.value = 0.7;

      const env = ctx.createGain();
      const atk = isResume ? 0.014 : isLead ? 0.010 : 0.016;
      const rel = Math.min(0.04, durCtx * 0.28);
      const tPeak = t0 + atk;
      const tEnd = Math.max(tPeak + 0.012, t0 + durCtx);
      const peakAmp = velGain * (isLead ? 0.92 : 0.72);
      const sustainAmp = peakAmp * 0.78;

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peakAmp, tPeak);
      if (tEnd - tPeak > 0.06) {
        env.gain.exponentialRampToValueAtTime(Math.max(0.001, sustainAmp), Math.min(tEnd - rel, tPeak + 0.14));
      }
      env.gain.setValueAtTime(Math.max(0.001, sustainAmp), Math.max(tPeak, tEnd - rel));
      env.gain.linearRampToValueAtTime(0.0001, tEnd);

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      filter.connect(env);
      env.connect(bus.gainNode);

      let stopped = false;
      const cleanup = () => {
        this.activeVoices.delete(handle);
        try { osc1.disconnect(); } catch {}
        try { osc2.disconnect(); } catch {}
        try { g2.disconnect(); } catch {}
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
            env.gain.linearRampToValueAtTime(0.0001, c + 0.018);
            osc1.stop(c + 0.024);
            osc2.stop(c + 0.024);
          } catch {
            cleanup();
          }
        },
      };
      this.activeVoices.add(handle);
      osc1.onended = cleanup;

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(tEnd + 0.015);
      osc2.stop(tEnd + 0.015);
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
