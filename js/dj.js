import { computeTransitionPlan, isIOSDevice, loadJsonStorage, saveJsonStorage } from "./engine.js?v=45";

const STORAGE_LIVE_KEY = "enp1_noel_live_v1";
const STORAGE_PLAYED_B4_KEY = "enp1_played_b4_v1";

function primaryArtistKey(track) {
  return String(track?.artist || "")
    .split(/[;,]/)
    [0]
    .trim()
    .toLowerCase();
}

export function camelotScore(camA, camB) {
  if (!camA || !camB) return 0.5;
  if (camA === camB) return 1.0;
  const numA = parseInt(camA.slice(0, -1), 10);
  const letA = camA.slice(-1);
  const numB = parseInt(camB.slice(0, -1), 10);
  const letB = camB.slice(-1);
  if (numA === numB && letA !== letB) return 0.8;
  const dist = Math.min((numA - numB + 12) % 12, (numB - numA + 12) % 12);
  if (letA === letB) {
    if (dist === 1) return 0.85;
    if (dist === 2) return 0.4;
  }
  return 0.1;
}

export function compatibilityScore(a, b) {
  const anA = a?.analysis;
  const anB = b?.analysis;
  if (!anA || !anB) return 0.5;
  const rawR = anA.bpm / Math.max(1e-6, anB.bpm);
  const bestR = [rawR, rawR * 2, rawR * 0.5].reduce((best, r) =>
    Math.abs(r - 1) < Math.abs(best - 1) ? r : best
  );
  const d = Math.abs(bestR - 1);
  const tempo = Math.max(0, 1 - d / 0.10);
  const key = camelotScore(anA.camelot, anB.camelot);
  const energy = 1 - Math.abs((anA.energy ?? 0.6) - (anB.energy ?? 0.6));
  return 0.5 * tempo + 0.3 * key + 0.2 * energy;
}

export function compatLabel(score) {
  if (score >= 0.8) return "Combina perfecto";
  if (score >= 0.6) return "Combina bien";
  return "Cambio de ritmo";
}

export class DJController {
  constructor(catalog, engine) {
    this.catalog = catalog;
    this.engine = engine;
    this.trackById = new Map();
    for (const t of catalog.tracks) this.trackById.set(t.id, t);
    for (const it of catalog.interludes || []) this.trackById.set(it.id, it);
    this.blockById = new Map(catalog.blocks.map((b) => [b.id, b]));

    const saved = loadJsonStorage(STORAGE_LIVE_KEY, {});
    this.continuous = typeof saved.continuous === "boolean" ? saved.continuous : true;
    this.mixes = typeof saved.mixes === "boolean" ? saved.mixes : true;
    this.interludesEnabled = typeof saved.interludesEnabled === "boolean" ? saved.interludesEnabled : true;
    this.b4Mode = ["order", "random", "vote"].includes(saved.b4Mode) ? saved.b4Mode : "order";
    this.fxMode = ["auto", "club", "echo", "smooth"].includes(saved.fxMode) ? saved.fxMode : "auto";
    this.b4Length = ["extended", "full", "quick"].includes(saved.b4Length) ? saved.b4Length : "extended";
    this.voteSeconds = Number.isFinite(saved.voteSeconds) ? saved.voteSeconds : 20;

    this.mode = "practice"; // "practice" | "live" | "songbook"
    this.currentBlockId = catalog.blocks[0].id;
    this.currentTrack = catalog.tracks[0];
    this.queue = this.buildInitialQueue(this.currentBlockId, this.currentTrack.id);
    this.playedB4 = this.loadPlayedB4();

    this.interludeReady = null; // { interlude, nextBlockId } when waiting for play
    this.activeInterludeTargetBlockId = null; // non-null while an interlude is actively playing
    this.customInterludeByAfterBlock = new Map();
    this.eventFinished = false;
    this.practiceBlockPrompt = null; // { finishedBlockId, finishedBlockTitle, nextBlockId, nextBlockTitle, nextTrackId, nextTrackTitle, finishedAll }

    this.selectGen = 0;
    this.isLoadingTrack = false;
    this.pendingAutoPlay = false;
    this.isMixingNow = false;
    this.transitionScheduledKey = null;
    this.preloadingKey = null;
    this.finishingBlockOut = false;

    // Voting state
    this.voteOpen = false;
    this.voteCandidates = [];
    this.voteRemaining = 0;
    this.voteTimerId = null;
    this.voteRoundId = "";
    this.voteResolvedTrackId = null;

    this.monitorId = null;
    this._timingCache = null;
    this.onStateChange = null;
    this.onVoteChange = null;

    engine.onTransitionSwitch = (inDeck) => this.handleTransitionSwitch(inDeck);
    engine.onTransitionComplete = () => {
      this.transitionScheduledKey = null;
      this.finishingBlockOut = false;
      this.emitState();
    };
    engine.onTrackEnded = (deck) => this.handleNaturalEnd(deck);
  }

  persistSettings() {
    saveJsonStorage(STORAGE_LIVE_KEY, {
      continuous: this.continuous,
      mixes: this.mixes,
      interludesEnabled: this.interludesEnabled,
      b4Mode: this.b4Mode,
      fxMode: this.fxMode,
      b4Length: this.b4Length,
      voteSeconds: this.voteSeconds,
    });
  }

  loadPlayedB4() {
    const valid = new Set(this.blockById.get(4)?.trackIds || []);
    try {
      const raw = sessionStorage.getItem(STORAGE_PLAYED_B4_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((id) => valid.has(id)));
      }
    } catch {}
    return new Set();
  }

  savePlayedB4() {
    try {
      sessionStorage.setItem(STORAGE_PLAYED_B4_KEY, JSON.stringify([...this.playedB4]));
    } catch {}
  }

  markPlayedB4(track) {
    if (!track || track.block !== 4 || track.kind === "interlude") return;
    if (!this.playedB4.has(track.id)) {
      this.playedB4.add(track.id);
      this.savePlayedB4();
    }
  }

  emitState() {
    this.onStateChange?.();
  }

  emitVote() {
    this.onVoteChange?.();
  }

  getBlock(blockId) {
    return this.blockById.get(blockId) || this.catalog.blocks[0];
  }

  getLastBlockId() {
    const blocks = this.catalog?.blocks || [];
    return blocks.reduce((maxId, b) => Math.max(maxId, Number(b.id) || 0), 0) || 7;
  }

  isBlockMixAllowed(blockId) {
    const blk = this.getBlock(blockId);
    if (!blk?.transition) return false;
    if (typeof blk.transition.allowMix === "boolean") return blk.transition.allowMix;
    return blk.id === 4 || blk.id === 6;
  }

  isMixAllowedForTrack(track = this.currentTrack) {
    if (!this.mixes || !track) return false;
    if (track.kind === "interlude" || this.activeInterludeTargetBlockId != null) {
      return (
        this.activeInterludeTargetBlockId != null &&
        this.isBlockMixAllowed(this.activeInterludeTargetBlockId)
      );
    }
    return this.isBlockMixAllowed(track.block);
  }

  getActiveTransitionConfig() {
    if (this.currentTrack?.kind === "interlude" || this.activeInterludeTargetBlockId != null) {
      return {
        style: "smooth",
        fxStyle: "smooth",
        bars: 4,
        maxStretch: 0.0,
        segment: "full",
        eqSwap: false,
        carryTempo: false,
        finalRamp: null,
      };
    }
    return this.getBlock(this.currentTrack?.block || 1).transition;
  }

  getEffectiveSegment(track, cfg) {
    if (!track) return "full";
    if (track.kind === "interlude" || this.activeInterludeTargetBlockId != null || track.playToEnd) return "full";
    if (this.mode !== "live" || !this.isMixAllowedForTrack(track)) return "full";
    if (track.block === 4) {
      return this.b4Length === "full" ? "full" : "quick";
    }
    return cfg?.segment || "full";
  }

  getSegmentEnd(track, cfg) {
    const an = track?.analysis;
    if (!an) return track?.duration || 0;
    if (track.playToEnd) return track.duration || an.audioEnd || an.cueOutFull;
    if (this.mode !== "live" || !this.isMixAllowedForTrack(track)) {
      return track.duration || an.audioEnd || an.cueOutFull;
    }
    if (track.kind === "interlude" || this.activeInterludeTargetBlockId != null) {
      return an.cueOutFull || track.duration;
    }
    if (track.block === 4) {
      if (this.b4Length === "full") return an.cueOutFull;
      if (this.b4Length === "quick") return an.cueOutShort || an.cueOutQuick || an.cueOutFull;
      return an.cueOutQuick || an.cueOutFull;
    }
    return cfg?.segment === "quick" ? (an.cueOutQuick || an.cueOutFull) : an.cueOutFull;
  }

  buildInitialQueue(blockId, curTrackId) {
    const blk = this.getBlock(blockId);
    const idx = blk.trackIds.indexOf(curTrackId);
    if (idx < 0) return [...blk.trackIds];
    return blk.trackIds.slice(idx + 1);
  }

  getTransitionTiming(track, cfg, nextTrack = null) {
    const an = track?.analysis;
    if (!an) {
      const dur = track?.duration || 0;
      return { Ts: dur, rampStart: dur };
    }
    const endPos = this.getSegmentEnd(track, cfg);
    const allowMix = this.isMixAllowedForTrack(track);
    if (!allowMix) return { Ts: endPos, rampStart: endPos };
    const isQuick = this.getEffectiveSegment(track, cfg) === "quick";
    const segStart = isQuick ? (an.cueIn || 0) : 0;
    const targetNext = nextTrack === undefined ? null : (nextTrack || this.getUpNextTrack());
    const nextBlk =
      this.activeInterludeTargetBlockId != null
        ? this.getBlock(this.activeInterludeTargetBlockId)
        : this.getBlock(this.currentBlockId);
    const inSegment = targetNext ? this.getEffectiveSegment(targetNext, nextBlk.transition) : "full";
    const deck = this.engine.activeDeck?.track?.id === track.id ? this.engine.activeDeck : null;
    const rateKey = Math.round((deck ? deck.currentRate() : 1.0) * 1000);
    const cacheKey = `${track.id}|${targetNext?.id || ""}|${this.fxMode}|${this.b4Length}|${isQuick ? 1 : 0}|${inSegment}|${Math.round(endPos * 100)}|${rateKey}|${this.activeInterludeTargetBlockId ?? ""}|${allowMix ? 1 : 0}`;
    if (this._timingCache?.key === cacheKey) {
      return this._timingCache.val;
    }
    const plan = computeTransitionPlan(deck || track, targetNext, cfg, this.fxMode, {
      outEndOverride: endPos,
      segStart,
      inSegment,
    });
    const val = {
      Ts: plan.Ts ?? endPos,
      rampStart: plan.rampStart ?? plan.Ts ?? endPos,
    };
    this._timingCache = { key: cacheKey, val };
    return val;
  }

  getTransitionStartTime(track, cfg, nextTrack = null) {
    return this.getTransitionTiming(track, cfg, nextTrack).Ts;
  }

  getRampStartTime(track, cfg, nextTrack = null) {
    return this.getTransitionTiming(track, cfg, nextTrack).rampStart;
  }

  getTransitionPlanPreview(track, cfg, nextTrack = null) {
    const an = track?.analysis;
    if (!an) return null;
    const endPos = this.getSegmentEnd(track, cfg);
    const isQuick = this.getEffectiveSegment(track, cfg) === "quick";
    const segStart = isQuick ? (an.cueIn || 0) : 0;
    const targetNext = nextTrack || this.getUpNextTrack();
    return computeTransitionPlan(track, targetNext, cfg, this.fxMode, {
      outEndOverride: endPos,
      segStart,
      inSegment: targetNext ? this.getEffectiveSegment(targetNext, cfg) : "full",
    });
  }

  getUpNextTrack() {
    if (this.interludeReady) return this.interludeReady.interlude;
    if (this.activeInterludeTargetBlockId != null) {
      const nextBlk = this.getBlock(this.activeInterludeTargetBlockId);
      return this.trackById.get(nextBlk.trackIds[0]) || null;
    }
    if (this.queue.length > 0) {
      return this.trackById.get(this.queue[0]) || null;
    }
    return null;
  }

  setContinuous(val) {
    this.continuous = Boolean(val);
    this.persistSettings();
    if (!this.continuous) {
      this.engine.cancelTransitionTimers();
      this.transitionScheduledKey = null;
    }
    this.emitState();
  }

  setMixes(val) {
    this.mixes = Boolean(val);
    this.persistSettings();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.emitState();
  }

  async setInterludesEnabled(val) {
    this.interludesEnabled = Boolean(val);
    this.persistSettings();
    if (!this.interludesEnabled && this.interludeReady) {
      await this.skipReadyInterlude();
      return;
    }
    this.emitState();
  }

  setFxMode(nextMode) {
    if (!["auto", "club", "echo", "smooth"].includes(nextMode)) return;
    this.fxMode = nextMode;
    this.persistSettings();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.emitState();
  }

  async setB4Length(nextLen) {
    if (!["extended", "full", "quick"].includes(nextLen) || nextLen === this.b4Length) return;
    this.b4Length = nextLen;
    this.persistSettings();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    const nextEnd = this.currentTrack ? this.getSegmentEnd(this.currentTrack, this.getActiveTransitionConfig()) : 0;
    if (
      this.mode === "live" &&
      this.currentBlockId === 4 &&
      this.currentTrack &&
      this.currentTrack.kind !== "interlude" &&
      this.engine.activeDeck &&
      this.engine.activeDeck.track?.id === this.currentTrack.id &&
      (this.engine.activeDeck.isQuickTrimmed || this.engine.activeDeck.trimStart > 0.05) &&
      (nextLen === "full" || this.engine.activeDeck.trimmedEnd < nextEnd + 4)
    ) {
      const wasPlaying = this.engine.activeDeck.isPlaying;
      const pos = this.engine.activeDeck.currentSongTime();
      await this.selectTrack(this.currentTrack, {
        autoPlay: wasPlaying,
        startAtSec: pos,
        fromGesture: true,
        resetQueue: false,
      });
      return;
    }
    this.emitState();
  }

  setB4Mode(nextMode) {
    if (!["order", "random", "vote"].includes(nextMode)) return;
    this.b4Mode = nextMode;
    this.persistSettings();
    this.closeVote(false);
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this._timingCache = null;
    if (this.currentBlockId === 4 && this.currentTrack?.kind !== "interlude") {
      if (nextMode === "random") {
        this.pickRandomNextForB4();
      } else if (nextMode === "order") {
        this.queue = this.buildInitialQueue(4, this.currentTrack.id);
      }
    }
    this.emitState();
  }

  pickRandomNextForB4() {
    const blk = this.getBlock(4);
    const cur = this.currentTrack;
    if (!blk || !cur) return;
    let pool = blk.trackIds
      .filter((id) => id !== cur.id && !this.playedB4.has(id))
      .map((id) => this.trackById.get(id))
      .filter(Boolean);
    if (!pool.length) {
      this.playedB4.clear();
      this.markPlayedB4(cur);
      this.savePlayedB4();
      pool = blk.trackIds
        .filter((id) => id !== cur.id)
        .map((id) => this.trackById.get(id))
        .filter(Boolean);
    }
    if (!pool.length) return;

    pool.sort((a, b) => compatibilityScore(cur, b) - compatibilityScore(cur, a));
    const top6 = pool.slice(0, Math.min(6, pool.length));
    const weights = top6.map((t) => {
      const s = compatibilityScore(cur, t) + 0.05;
      return s * s;
    });
    const sumW = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sumW;
    let picked = top6[0];
    for (let i = 0; i < top6.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        picked = top6[i];
        break;
      }
    }
    this.promoteToNext(picked.id, true);
  }

  promoteToNext(trackId, silent = false) {
    const rest = this.queue.filter((id) => id !== trackId);
    this.queue = [trackId, ...rest];
    if (this.transitionScheduledKey && this.transitionScheduledKey !== trackId) {
      this.engine.cancelTransitionTimers();
      this.transitionScheduledKey = null;
    }
    if (!silent) this.emitState();
  }

  moveQueueItem(index, dir) {
    const target = index + dir;
    if (index < 0 || index >= this.queue.length || target < 0 || target >= this.queue.length) return;
    const nextQ = [...this.queue];
    const tmp = nextQ[index];
    nextQ[index] = nextQ[target];
    nextQ[target] = tmp;
    this.queue = nextQ;
    if (index === 0 || target === 0) {
      this.engine.cancelTransitionTimers();
      this.transitionScheduledKey = null;
    }
    this.emitState();
  }

  shouldTrimQuickFor(track, cfg) {
    return (
      this.mode === "live" &&
      this.isMixAllowedForTrack(track) &&
      track.kind !== "interlude" &&
      this.activeInterludeTargetBlockId == null &&
      this.getEffectiveSegment(track, cfg) === "quick"
    );
  }

  async selectTrack(track, opts = {}) {
    const {
      autoPlay = false,
      startAtSec = null,
      fromGesture = false,
      resetQueue = true,
      interludeForBlockId = null,
      preserveQualitySwitch = false,
    } = opts;

    const mySelGen = ++this.selectGen;
    this.isLoadingTrack = true;
    this.pendingAutoPlay = Boolean(autoPlay);

    this.stopMonitor();
    this.closeVote(false);
    this.engine.abortAllLoads(track.id);
    this.engine.cancelTransitionTimers();
    this.isMixingNow = false;
    this.transitionScheduledKey = null;
    this.preloadingKey = null;
    this.finishingBlockOut = false;
    this.eventFinished = false;
    this.practiceBlockPrompt = null;

    if (!preserveQualitySwitch) {
      this.interludeReady = null;
    }
    this.activeInterludeTargetBlockId = interludeForBlockId;
    this.currentTrack = track;

    if (track.kind !== "interlude" && interludeForBlockId == null) {
      if (track.block > 0) {
        this.currentBlockId = track.block;
      }
      if (track.block === 4) {
        this.markPlayedB4(track);
      }
      if (resetQueue) {
        this.queue = this.buildInitialQueue(track.block, track.id);
        if (
          this.mode === "live" &&
          track.block === 4 &&
          (this.b4Mode === "random" || (this.b4Mode === "vote" && !this.queue.length))
        ) {
          this.pickRandomNextForB4();
        }
      } else {
        // Quitar la pista actual de la cola para que "Siguiente" avance (fix repetición B1–B4)
        this.queue = this.queue.filter((id) => id !== track.id);
      }
      this.voteResolvedTrackId = null;
    }

    const cfg = this.getActiveTransitionConfig();
    const trimQuick = this.shouldTrimQuickFor(track, cfg);
    const segEnd = this.getSegmentEnd(track, cfg);
    const defaultStart =
      startAtSec !== null
        ? startAtSec
        : track.kind === "interlude"
        ? track.analysis?.cueIn || 0
        : trimQuick
        ? track.analysis?.cueIn || 0
        : 0;

    // Clear playing state and immediately release previous deck memory before decoding next track
    if (this.engine.activeDeck) {
      const prevDeck = this.engine.activeDeck;
      prevDeck.pause();
      if (prevDeck.track?.id !== track.id || preserveQualitySwitch) {
        this.engine.activeDeck = null;
        if (prevDeck.track?.id !== track.id || preserveQualitySwitch) {
          prevDeck.dispose();
          this.engine.decks.delete(prevDeck.key);
        }
      }
    }
    this.emitState();

    let deck = null;
    try {
      deck = await this.engine.loadDeck(track, {
        trimQuick,
        quickTrimEnd: segEnd,
        quickMixTail: (cfg.bars || 8) * (4 * 60 / Math.max(40, track.analysis?.bpm || 120)),
        fromGesture,
        emitProgress: true,
      });
    } catch (err) {
      if (mySelGen !== this.selectGen) return null;
      this.isLoadingTrack = false;
      this.pendingAutoPlay = false;
      if (err?.name !== "AbortError") {
        this.engine.onLoadError?.(err);
      }
      this.emitState();
      return null;
    }

    if (mySelGen !== this.selectGen || this.currentTrack.id !== track.id) return null;
    this.isLoadingTrack = false;
    if (!deck) {
      this.pendingAutoPlay = false;
      this.emitState();
      return null;
    }

    this.engine.activeDeck = deck;
    deck.pausedOffset = Math.max(deck.trimStart, Math.min(defaultStart, deck.effectiveDuration()));

    const shouldPlay = Boolean(autoPlay || this.pendingAutoPlay);
    this.pendingAutoPlay = false;
    if (shouldPlay) {
      const rate = !this.engine.transition ? this.engine.playbackRate : 1.0;
      this.engine.playDeck(deck, deck.pausedOffset, rate, 0, this.mode === "live" ? cfg : null);
      this.startMonitor();
    }
    this.emitState();
    return deck;
  }

  async selectBlockStart(blockId, autoPlay = false) {
    const blk = this.getBlock(blockId);
    const first = this.trackById.get(blk.trackIds[0]);
    if (!first) return null;
    return this.selectTrack(first, { autoPlay, fromGesture: autoPlay, resetQueue: true });
  }

  async playInterludeNow() {
    if (!this.interludeReady) return;
    const { interlude, nextBlockId } = this.interludeReady;
    this.interludeReady = null;
    return this.selectTrack(interlude, {
      autoPlay: true,
      fromGesture: true,
      resetQueue: false,
      interludeForBlockId: nextBlockId,
    });
  }

  async playOrResume() {
    if (this.interludeReady) {
      await this.playInterludeNow();
      return;
    }
    if (this.isLoadingTrack) {
      this.engine.ensureContext(true);
      this.pendingAutoPlay = true;
      this.emitState();
      return;
    }
    const deck = this.engine.activeDeck;
    if (!deck || deck.disposed || deck.track?.id !== this.currentTrack?.id || !deck.isLoaded(this.mode === "practice")) {
      await this.selectTrack(this.currentTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
      return;
    }
    if (deck.isPlaying) {
      deck.pause();
      this.stopMonitor();
      this.emitState();
      return;
    }
    const cfg = this.getActiveTransitionConfig();
    const rate = !this.engine.transition ? this.engine.playbackRate : 1.0;
    this.engine.playDeck(deck, deck.pausedOffset, rate, 0, this.mode === "live" ? cfg : null);
    this.startMonitor();
    this.emitState();
  }

  seekActive(sec) {
    const deck = this.engine.activeDeck;
    if (!deck || deck.disposed || deck.track?.id !== this.currentTrack?.id) return;
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.finishingBlockOut = false;

    const wasPlaying = deck.isPlaying;
    const target = Math.max(deck.trimStart, Math.min(sec, Math.max(deck.trimStart, deck.effectiveDuration() - 0.05)));
    deck.pausedOffset = target;

    if (wasPlaying && deck.isLoaded()) {
      const cfg = this.getActiveTransitionConfig();
      const rate = !this.engine.transition ? this.engine.playbackRate : deck.currentRate();
      this.engine.playDeck(deck, target, rate, 0, this.mode === "live" ? cfg : null);
      this.startMonitor();
      this.monitorTick();
    }
    this.emitState();
  }

  handleTransitionSwitch(inDeck) {
    this.isLoadingTrack = false;
    this.pendingAutoPlay = false;
    const newTrack = inDeck.track;
    this.currentTrack = newTrack;

    if (this.activeInterludeTargetBlockId != null) {
      // Interlude finished mixing into Block N's first song
      const targetBlock = this.activeInterludeTargetBlockId;
      this.activeInterludeTargetBlockId = null;
      this.currentBlockId = targetBlock;
      this.queue = this.buildInitialQueue(targetBlock, newTrack.id);
      if (targetBlock === 4) {
        this.markPlayedB4(newTrack);
        if (this.b4Mode === "random" || (this.b4Mode === "vote" && !this.queue.length)) {
          this.pickRandomNextForB4();
        }
      }
    } else if (newTrack.kind !== "interlude") {
      this.currentBlockId = newTrack.block;
      this.queue = this.queue.filter((id) => id !== newTrack.id);
      if (newTrack.block === 4) {
        this.markPlayedB4(newTrack);
        if (this.b4Mode === "random" || (this.b4Mode === "vote" && !this.queue.length)) {
          this.pickRandomNextForB4();
        }
      }
    }
    this.voteResolvedTrackId = null;
    this.emitState();
  }

  async prepareInterludeOrNextBlock(afterBlockId, opts = {}) {
    const { forcePrompt = false } = opts;
    const mySelGen = ++this.selectGen;
    this.isLoadingTrack = false;
    this.pendingAutoPlay = false;
    this.stopMonitor();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.finishingBlockOut = false;

    const lastBlkId = this.getLastBlockId();
    const nextBlkId = afterBlockId + 1;
    if (nextBlkId > lastBlkId) {
      this.eventFinished = true;
      this.engine.activeDeck?.pause();
      this.emitState();
      return;
    }

    if (!this.interludesEnabled && !forcePrompt) {
      await this.selectBlockStart(nextBlkId, false);
      return;
    }

    const customId = this.customInterludeByAfterBlock.get(afterBlockId);
    const planItem = (this.catalog.interludePlan || []).find((x) => x.afterBlock === afterBlockId);
    if (!forcePrompt && !customId && !planItem?.interludeId) {
      await this.selectBlockStart(nextBlkId, this.continuous);
      return;
    }
    const chosenId = customId || planItem?.interludeId || (forcePrompt ? this.catalog.interludes?.[0]?.id : null);
    const interlude = chosenId ? this.trackById.get(chosenId) : null;
    if (interlude) {
      this.interludeReady = { interlude, nextBlockId: nextBlkId };
      this.currentTrack = interlude;
      this.activeInterludeTargetBlockId = nextBlkId;
      if (this.engine.activeDeck) {
        this.engine.activeDeck.pause();
        this.engine.activeDeck = null;
      }
      this.emitState();
      const deck = await this.engine.loadDeck(interlude, { trimQuick: false, emitProgress: false });
      if (mySelGen === this.selectGen && deck && this.currentTrack.id === interlude.id) {
        this.engine.activeDeck = deck;
        deck.pausedOffset = interlude.analysis?.cueIn || 0;
      }
      this.emitState();
    } else {
      await this.selectBlockStart(nextBlkId, false);
    }
  }

  async confirmPracticeNextBlock() {
    if (!this.practiceBlockPrompt) return;
    const { nextBlockId, finishedAll } = this.practiceBlockPrompt;
    this.practiceBlockPrompt = null;
    if (finishedAll || !nextBlockId) {
      await this.selectBlockStart(1, false);
    } else {
      await this.selectBlockStart(nextBlockId, true);
    }
  }

  dismissPracticeBlockPrompt() {
    if (!this.practiceBlockPrompt) return;
    this.practiceBlockPrompt = null;
    this.emitState();
  }

  async skipReadyInterlude() {
    if (!this.interludeReady) return;
    const nextBlkId = this.interludeReady.nextBlockId;
    this.interludeReady = null;
    this.activeInterludeTargetBlockId = null;
    await this.selectBlockStart(nextBlkId, false);
  }

  async setReadyInterlude(interludeId) {
    if (!this.interludeReady) return;
    const interlude = this.trackById.get(interludeId);
    if (!interlude) return;
    const nextBlkId = this.interludeReady.nextBlockId;
    this.customInterludeByAfterBlock.set(nextBlkId - 1, interlude.id);
    if (this.interludeReady.interlude.id === interlude.id) return;
    const mySelGen = ++this.selectGen;
    this.interludeReady = { interlude, nextBlockId: nextBlkId };
    this.currentTrack = interlude;
    this.activeInterludeTargetBlockId = nextBlkId;
    if (this.engine.activeDeck) {
      this.engine.activeDeck.pause();
      this.engine.activeDeck = null;
    }
    this.emitState();
    const deck = await this.engine.loadDeck(interlude, { trimQuick: false, emitProgress: false });
    if (mySelGen === this.selectGen && deck && this.currentTrack.id === interlude.id) {
      this.engine.activeDeck = deck;
      deck.pausedOffset = interlude.analysis?.cueIn || 0;
    }
    this.emitState();
  }

  async loadLocalInterludeFile(file) {
    if (!file) return null;
    const id = `int-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cleanTitle = (file.name || "Intermedio MP3").replace(/\.[^/.]+$/, "").trim() || "Intermedio MP3";
    const customTrack = {
      id,
      kind: "interlude",
      order: 0,
      block: 0,
      blockTitle: "Intermedio Personalizado",
      role: "MP3 elegido por operador",
      title: cleanTitle,
      artist: "MP3 local (sin FLAC)",
      bpm: "120",
      key: "—",
      metronome: null,
      sourceFormat: "MP3 local",
      duration: 0,
      accent: "#1d6fe8",
      cover: "assets/icons/icon-512.png",
      lrc: null,
      hasPhonetics: false,
      hasHifi: false,
      isLocalCustom: true,
      credits: [],
      defaultPreset: { mix: 100 },
      stems: [
        {
          key: "mix",
          label: "Pista completa",
          src: "",
          defaultGain: 100,
        },
      ],
      analysis: {
        bpm: 120,
        beat0: 0,
        beatSync: false,
        camelot: "8B",
        keyName: "—",
        energy: 0.5,
        lufs: -14,
        gainDb: 0,
        audioStart: 0,
        audioEnd: 0,
        cueIn: 0,
        cueOutFull: 0,
        cueOutQuick: 0,
        cueOutShort: 0,
        chorus: [],
      },
    };
    const loaded = await this.engine.loadLocalStemFile(customTrack, "mix", file);
    const dur = Math.max(0.5, loaded?.buffer?.duration || 0);
    customTrack.duration = dur;
    customTrack.analysis.audioEnd = dur;
    customTrack.analysis.cueOutFull = dur;
    customTrack.analysis.cueOutQuick = dur;
    customTrack.analysis.cueOutShort = dur;

    this.trackById.set(id, customTrack);
    this.catalog.interludes = [...(this.catalog.interludes || []), customTrack];

    if (this.interludeReady) {
      await this.setReadyInterlude(id);
    } else {
      this.emitState();
    }
    return customTrack;
  }

  async handleNaturalEnd(deck) {
    if (this.finishingBlockOut || this.isMixingNow) return;
    if (this.transitionScheduledKey) {
      if (this.engine.transition) {
        this.engine.triggerTransitionSwitch?.(this.engine.transition.gen);
        return;
      }
      this.transitionScheduledKey = null;
    }
    if (this.mode === "practice") {
      if (deck.track.kind === "interlude") {
        deck.pause();
        this.stopMonitor();
        this.emitState();
        return;
      }
      const blk = this.getBlock(deck.track.block);
      const idx = blk ? blk.trackIds.indexOf(deck.track.id) : -1;
      if (blk && idx >= 0 && idx + 1 < blk.trackIds.length) {
        const nextInBlk = this.trackById.get(blk.trackIds[idx + 1]);
        if (nextInBlk) {
          await this.selectTrack(nextInBlk, {
            autoPlay: this.continuous,
            fromGesture: false,
            resetQueue: true,
          });
          return;
        }
      }
      deck.pause();
      deck.pausedOffset = 0;
      this.stopMonitor();
      const finishedId = blk?.id || this.currentBlockId || 1;
      const nextBlkId = finishedId + 1;
      const lastBlkId = this.getLastBlockId();
      if (nextBlkId <= lastBlkId) {
        const nextBlk = this.getBlock(nextBlkId);
        const firstNext = nextBlk ? this.trackById.get(nextBlk.trackIds[0]) : null;
        this.practiceBlockPrompt = {
          finishedBlockId: finishedId,
          finishedBlockTitle: blk?.title || `Bloque ${finishedId}`,
          nextBlockId: nextBlkId,
          nextBlockTitle: nextBlk?.title || `Bloque ${nextBlkId}`,
          nextTrackId: firstNext?.id || null,
          nextTrackTitle: firstNext?.title || "",
          finishedAll: false,
        };
      } else {
        this.practiceBlockPrompt = {
          finishedBlockId: finishedId,
          finishedBlockTitle: blk?.title || `Bloque ${finishedId}`,
          nextBlockId: null,
          nextBlockTitle: null,
          nextTrackId: null,
          nextTrackTitle: "",
          finishedAll: true,
        };
      }
      this.emitState();
      return;
    }
    if (this.activeInterludeTargetBlockId != null) {
      await this.selectBlockStart(this.activeInterludeTargetBlockId, this.continuous);
      return;
    }
    const nextTrack = this.getUpNextTrack();
    if (!nextTrack) {
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }
    if (!this.continuous) {
      await this.selectTrack(nextTrack, { autoPlay: false, resetQueue: false });
    } else {
      await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: false, resetQueue: false });
    }
  }

  async mixNow({ phraseAligned = false } = {}) {
    if (this.isMixingNow) return;

    if (this.interludeReady) {
      await this.playInterludeNow();
      return;
    }

    const curProg = this.engine.getTransitionProgress();
    if (curProg && curProg.phase === "mixing") {
      return;
    }
    if (curProg && curProg.phase === "pending") {
      if (phraseAligned && this.engine.transition?.manualPhraseAligned) return;
      this.engine.cancelTransitionTimers();
      this.transitionScheduledKey = null;
    }

    const outDeck = this.engine.activeDeck;
    if (!outDeck || outDeck.disposed || outDeck.track?.id !== this.currentTrack?.id || !outDeck.isLoaded()) return;

    if (this.activeInterludeTargetBlockId == null && this.queue.length === 0) {
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }

    const nextTrack = this.getUpNextTrack();
    if (!nextTrack) {
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }

    if (!outDeck.isPlaying || !this.isMixAllowedForTrack(outDeck.track)) {
      await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
      return;
    }

    this.isMixingNow = true;
    this.emitState();
    try {
      const targetBlk =
        this.activeInterludeTargetBlockId != null
          ? this.getBlock(this.activeInterludeTargetBlockId)
          : this.getBlock(this.currentBlockId);
      const inSeg = this.getEffectiveSegment(nextTrack, targetBlk.transition);
      const inTrimQuick =
        nextTrack.kind !== "interlude" &&
        this.mode === "live" &&
        this.isMixAllowedForTrack(nextTrack) &&
        inSeg === "quick";
      const inSegEnd = this.getSegmentEnd(nextTrack, targetBlk.transition);

      const loadP = this.engine.loadDeck(nextTrack, {
        trimQuick: inTrimQuick,
        quickTrimEnd: inSegEnd,
        quickMixTail: 16,
        fromGesture: true,
        keepOtherId: outDeck.key,
        emitProgress: true,
      });
      const timeoutP = new Promise((_, rej) =>
        setTimeout(() => rej(new Error("Tiempo de espera agotado al preparar mezcla")), 15000)
      );
      const inDeck = await Promise.race([loadP, timeoutP]);
      if (!inDeck || this.engine.activeDeck !== outDeck || this.currentTrack?.id !== outDeck.track?.id) return;
      if (!outDeck.isPlaying) {
        await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
        return;
      }

      const curCfg = this.getActiveTransitionConfig();
      const trCfg =
        this.activeInterludeTargetBlockId != null
          ? {
              style: "smooth",
              fxStyle: "smooth",
              bars: 4,
              maxStretch: 0.0,
              segment: targetBlk.transition.segment,
              eqSwap: false,
              carryTempo: false,
              finalRamp: null,
            }
          : curCfg;

      this.transitionScheduledKey = nextTrack.id;
      const tr = this.engine.scheduleTransition(outDeck, inDeck, trCfg, this.fxMode, {
        immediate: true,
        phraseAligned,
        outEndOverride: this.getSegmentEnd(outDeck.track, trCfg),
        inSegment: inSeg,
      });
      if (tr && this.engine.transition) {
        this.engine.transition.manualPhraseAligned = phraseAligned;
      }
      if (!tr) {
        await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        this.engine.onLoadError?.(err);
      }
    } finally {
      this.isMixingNow = false;
      this.emitState();
    }
  }

  async skipToNext(autoPlay = null) {
    if (this.interludeReady) {
      await this.playInterludeNow();
      return;
    }
    const shouldPlay = autoPlay === null ? Boolean(this.engine.activeDeck?.isPlaying) : autoPlay;
    const nextTrack = this.getUpNextTrack();
    if (!nextTrack) {
      const nextBlkId = this.currentBlockId + 1;
      if (this.mode !== "live") {
        if (nextBlkId > this.getLastBlockId()) {
          this.eventFinished = true;
          this.engine.activeDeck?.pause();
          this.emitState();
          return;
        }
        await this.selectBlockStart(nextBlkId, shouldPlay);
        return;
      }
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }
    await this.selectTrack(nextTrack, { autoPlay: shouldPlay, fromGesture: true, resetQueue: false });
  }

  async skipToPrev() {
    const curPos = this.engine.activeDeck?.currentSongTime() || 0;
    const an = this.currentTrack?.analysis;
    const startRef = this.mode === "live" && an ? an.cueIn : 0;
    if (curPos - startRef > 4) {
      this.seekActive(startRef);
      return;
    }
    const blk = this.getBlock(this.currentBlockId);
    const idx = blk.trackIds.indexOf(this.currentTrack.id);
    if (idx > 0) {
      const prev = this.trackById.get(blk.trackIds[idx - 1]);
      await this.selectTrack(prev, {
        autoPlay: Boolean(this.engine.activeDeck?.isPlaying),
        fromGesture: true,
        resetQueue: true,
      });
    } else if (this.currentBlockId > 1) {
      const pBlk = this.getBlock(this.currentBlockId - 1);
      const prev = this.trackById.get(pBlk.trackIds[pBlk.trackIds.length - 1]);
      await this.selectTrack(prev, {
        autoPlay: Boolean(this.engine.activeDeck?.isPlaying),
        fromGesture: true,
        resetQueue: true,
      });
    } else {
      this.seekActive(0);
    }
  }

  // ---- Voting for Block 4 ----
  openVote() {
    if (this.voteOpen || this.currentBlockId !== 4 || this.currentTrack?.kind === "interlude") return;
    const blk = this.getBlock(4);
    const cur = this.currentTrack;
    this.markPlayedB4(cur);

    let pool = blk.trackIds
      .filter((id) => id !== cur.id && !this.playedB4.has(id))
      .map((id) => this.trackById.get(id))
      .filter(Boolean);
    if (pool.length < 2) {
      this.playedB4.clear();
      this.markPlayedB4(cur);
      this.savePlayedB4();
      pool = blk.trackIds
        .filter((id) => id !== cur.id)
        .map((id) => this.trackById.get(id))
        .filter(Boolean);
    }
    if (!pool.length) return;

    const scored = pool
      .map((t) => ({ track: t, score: compatibilityScore(cur, t), artist: primaryArtistKey(t) }))
      .sort((a, b) => b.score - a.score);

    const curArtist = primaryArtistKey(cur);
    const topScore = scored[0].score;
    const altRec = scored.find((item) => item.artist && item.artist !== curArtist && topScore - item.score <= 0.03);
    const recItem = altRec || scored[0];

    const picked = [recItem];
    const pickedIds = new Set([recItem.track.id]);
    const usedArtists = new Set(recItem.artist ? [recItem.artist] : []);

    // Hasta 2 opciones muy compatibles adicionales de artistas distintos
    for (const item of scored) {
      if (picked.length >= 3) break;
      if (pickedIds.has(item.track.id)) continue;
      if (item.artist && usedArtists.has(item.artist)) continue;
      picked.push(item);
      pickedIds.add(item.track.id);
      if (item.artist) usedArtists.add(item.artist);
    }

    // Completar hasta 6 con variedad aleatoria del resto del pool no reproducido
    const rest = scored.filter((item) => !pickedIds.has(item.track.id));
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    for (const item of rest) {
      if (picked.length >= 6) break;
      if (item.artist && usedArtists.has(item.artist)) continue;
      picked.push(item);
      pickedIds.add(item.track.id);
      if (item.artist) usedArtists.add(item.artist);
    }
    if (picked.length < 6) {
      for (const item of rest) {
        if (picked.length >= 6) break;
        if (pickedIds.has(item.track.id)) continue;
        picked.push(item);
        pickedIds.add(item.track.id);
      }
    }

    const others = picked.slice(1);
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }
    const orderedPicks = [picked[0], ...others];

    this.voteCandidates = orderedPicks.map((item, idx) => ({
      track: item.track,
      score: item.score,
      label: compatLabel(item.score),
      votes: 0,
      recommended: idx === 0,
    }));
    this.voteRoundId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    this.voteOpen = true;
    this.voteRemaining = Math.max(1, this.voteSeconds);

    if (this.voteTimerId) clearInterval(this.voteTimerId);
    this.voteTimerId = setInterval(() => {
      this.voteRemaining -= 1;
      if (this.voteRemaining <= 0) {
        this.resolveVote(true);
      } else {
        this.emitVote();
      }
    }, 1000);
    this.emitVote();
  }

  castVote(trackId) {
    if (!this.voteOpen) return;
    const cand = this.voteCandidates.find((c) => c.track.id === trackId);
    if (!cand) return;
    cand.votes += 1;
    this.emitVote();
  }

  syncVoteCounts(roundId, counts = {}) {
    if (!this.voteOpen || !roundId || roundId !== this.voteRoundId) return;
    let changed = false;
    for (const candidate of this.voteCandidates) {
      const next = Math.max(0, Math.floor(Number(counts[candidate.track.id]) || 0));
      if (candidate.votes !== next) {
        candidate.votes = next;
        changed = true;
      }
    }
    if (changed) this.emitVote();
  }

  resolveVote(fromTimerOrNow = false) {
    if (!this.voteOpen || !this.voteCandidates.length) return;
    if (this.voteTimerId) {
      clearInterval(this.voteTimerId);
      this.voteTimerId = null;
    }
    const maxVotes = Math.max(...this.voteCandidates.map((c) => c.votes));
    const topVoted = this.voteCandidates.filter((c) => c.votes === maxVotes);
    topVoted.sort((a, b) => b.score - a.score);
    const winner = topVoted[0].track;

    this.voteOpen = false;
    this.voteResolvedTrackId = winner.id;
    this.markPlayedB4(winner);
    this.promoteToNext(winner.id, true);
    this.emitVote();
    this.emitState();

    // Preload winner immediately & trigger mix if near Ts or forced
    if (fromTimerOrNow && this.engine.activeDeck?.isPlaying && this.mixes && this.continuous) {
      const deck = this.engine.activeDeck;
      const cfg = this.getActiveTransitionConfig();
      const ts = this.getTransitionStartTime(deck.track, cfg);
      const timeLeft = (ts - deck.currentSongTime()) / deck.currentRate();
      if (timeLeft <= 12) {
        this.mixNow();
      } else {
        this.preloadNext(winner);
      }
    } else if (this.engine.activeDeck?.isPlaying) {
      this.preloadNext(winner);
    }
  }

  closeVote(applyDefault = false) {
    if (this.voteTimerId) {
      clearInterval(this.voteTimerId);
      this.voteTimerId = null;
    }
    if (!this.voteOpen) return;
    if (applyDefault && this.voteCandidates.length) {
      this.resolveVote(false);
    } else {
      this.voteOpen = false;
      this.emitVote();
    }
  }

  async preloadNext(nextTrack) {
    if (!nextTrack || this.preloadingKey === nextTrack.id || this.transitionScheduledKey === nextTrack.id) return;
    const outDeck = this.engine.activeDeck;
    if (!outDeck) return;
    const nextBlk =
      this.activeInterludeTargetBlockId != null
        ? this.getBlock(this.activeInterludeTargetBlockId)
        : this.getBlock(this.currentBlockId);
    const inSeg = this.getEffectiveSegment(nextTrack, nextBlk.transition);
    const trimQuick =
      nextTrack.kind !== "interlude" &&
      this.mode === "live" &&
      this.isMixAllowedForTrack(nextTrack) &&
      inSeg === "quick";
    const segEnd = this.getSegmentEnd(nextTrack, nextBlk.transition);

    this.preloadingKey = nextTrack.id;
    try {
      await this.engine.loadDeck(nextTrack, {
        trimQuick,
        quickTrimEnd: segEnd,
        quickMixTail: 16,
        keepOtherId: outDeck.key,
        emitProgress: false,
      });
    } catch {}
    if (this.preloadingKey === nextTrack.id) {
      this.preloadingKey = null;
    }
  }

  startMonitor() {
    this.stopMonitor();
    this.monitorId = setInterval(() => this.monitorTick(), 220);
  }

  stopMonitor() {
    if (this.monitorId) {
      clearInterval(this.monitorId);
      this.monitorId = null;
    }
  }

  async monitorTick() {
    this.engine.checkTransitionClock?.();
    const deck = this.engine.activeDeck;
    if (!deck || !deck.isPlaying || deck.track?.id !== this.currentTrack?.id || this.engine.transition || this.finishingBlockOut || this.isMixingNow) return;
    if (this.mode === "songbook") return;

    const track = deck.track;
    const canMix = this.isMixAllowedForTrack(track);

    // Practice mode: simple sequential when mixes disabled or vocal block
    if (this.mode === "practice" && !canMix) return;

    const an = track.analysis;
    if (!an) return;
    const cfg = this.getActiveTransitionConfig();
    const curPos = deck.currentSongTime();
    const rate = deck.currentRate();

    // Check vote auto-trigger 30s before Ts in Bloque 4
    const nextTrack = this.getUpNextTrack();
    const { Ts: ts, rampStart } = this.getTransitionTiming(track, cfg, nextTrack);
    const timeToTs = (ts - curPos) / Math.max(0.1, rate);
    const timeToRamp = (rampStart - curPos) / Math.max(0.1, rate);

    if (
      this.mode === "live" &&
      this.currentBlockId === 4 &&
      track.kind !== "interlude" &&
      this.activeInterludeTargetBlockId == null &&
      this.b4Mode === "vote" &&
      nextTrack &&
      !this.voteOpen &&
      !this.voteResolvedTrackId &&
      timeToTs <= 30 &&
      timeToTs > 1.5
    ) {
      this.openVote();
    }

    // Check end of block or end of final block song
    const isInterlude = track.kind === "interlude" || this.activeInterludeTargetBlockId != null;
    if (!isInterlude && this.queue.length === 0) {
      if (this.mode === "practice" || track.playToEnd || !canMix) return;
      const stopTarget = this.getSegmentEnd(track, cfg);
      const bar = 4 * 60 / Math.max(40, an.bpm);
      const fadeStart = Math.max(curPos, stopTarget - 2.0 * bar);
      if (curPos >= fadeStart - 0.15) {
        this.finishingBlockOut = true;
        const fadeSec = Math.min(2.8, Math.max(1.0, (2.0 * bar) / Math.max(0.5, rate)));
        this.engine.scheduleOutroFadeOut(deck, fadeSec, () => {
          this.prepareInterludeOrNextBlock(this.currentBlockId);
        });
      }
      return;
    }

    if (!nextTrack) return;

    // When Continuous is OFF -> fade cleanly at stop point (or wait for natural end on vocal blocks)
    if (!this.continuous) {
      if (!canMix) return;
      const stopTarget = this.getSegmentEnd(track, cfg);
      if (curPos >= stopTarget - 1.5) {
        this.finishingBlockOut = true;
        this.engine.scheduleOutroFadeOut(deck, 1.2, () => {
          this.selectTrack(nextTrack, { autoPlay: false, resetQueue: false });
        });
      }
      return;
    }

    if (!canMix) return;

    // Device-aware background preload so constrained mobile RAM does not hold two heavy multi-stem decks early
    const preloadWindow =
      this.mode === "practice" && isIOSDevice
        ? -1
        : isIOSDevice
          ? 12
          : this.mode === "practice"
            ? 16
            : 24;
    if (preloadWindow > 0 && timeToRamp <= preloadWindow) {
      this.preloadNext(nextTrack);
    }

    if (timeToRamp <= 6 && this.transitionScheduledKey !== nextTrack.id) {
      const targetBlk =
        this.activeInterludeTargetBlockId != null
          ? this.getBlock(this.activeInterludeTargetBlockId)
          : this.getBlock(this.currentBlockId);
      const inSeg = this.getEffectiveSegment(nextTrack, targetBlk.transition);
      const nextDeck = this.engine.decks.get(nextTrack.id);
      if (nextDeck && nextDeck.isLoaded(inSeg !== "quick")) {
        this.transitionScheduledKey = nextTrack.id;
        const trCfg = isInterlude
          ? {
              style: "smooth",
              fxStyle: "smooth",
              bars: 4,
              maxStretch: 0,
              segment: targetBlk.transition.segment,
              eqSwap: false,
              carryTempo: false,
              finalRamp: null,
            }
          : cfg;
        const tr = this.engine.scheduleTransition(deck, nextDeck, trCfg, this.fxMode, {
          immediate: false,
          outEndOverride: this.getSegmentEnd(track, trCfg),
          inSegment: inSeg,
        });
        if (!tr) {
          this.transitionScheduledKey = null;
        }
      } else {
        this.preloadNext(nextTrack);
        if (timeToTs <= 1.2) {
          this.mixNow({ phraseAligned: true });
        }
      }
    }
  }
}
