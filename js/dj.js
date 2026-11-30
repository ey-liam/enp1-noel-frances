import { loadJsonStorage, saveJsonStorage } from "./engine.js";

const STORAGE_LIVE_KEY = "enp1_noel_live_v1";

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
    this.b4Mode = ["order", "random", "vote"].includes(saved.b4Mode) ? saved.b4Mode : "order";
    this.voteSeconds = Number.isFinite(saved.voteSeconds) ? saved.voteSeconds : 20;

    this.mode = "practice"; // "practice" | "live" | "songbook"
    this.currentBlockId = catalog.blocks[0].id;
    this.currentTrack = catalog.tracks[0];
    this.queue = this.buildInitialQueue(this.currentBlockId, this.currentTrack.id);
    this.playedB4 = new Set();

    this.interludeReady = null; // { interlude, nextBlockId } when waiting for play
    this.activeInterludeTargetBlockId = null; // non-null while an interlude is actively playing
    this.eventFinished = false;

    this.transitionScheduledKey = null;
    this.preloadingKey = null;
    this.finishingBlockOut = false;

    // Voting state
    this.voteOpen = false;
    this.voteCandidates = [];
    this.voteRemaining = 0;
    this.voteTimerId = null;
    this.voteResolvedTrackId = null;

    this.monitorId = null;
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
      b4Mode: this.b4Mode,
      voteSeconds: this.voteSeconds,
    });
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

  getActiveTransitionConfig() {
    if (this.currentTrack?.kind === "interlude") {
      return {
        style: "smooth",
        bars: 8,
        maxStretch: 0.0,
        segment: "full",
        eqSwap: false,
        carryTempo: false,
        finalRamp: null,
      };
    }
    return this.getBlock(this.currentTrack?.block || 1).transition;
  }

  buildInitialQueue(blockId, curTrackId) {
    const blk = this.getBlock(blockId);
    const idx = blk.trackIds.indexOf(curTrackId);
    if (idx < 0) return [...blk.trackIds];
    return blk.trackIds.slice(idx + 1);
  }

  getTransitionStartTime(track, cfg) {
    const an = track?.analysis;
    if (!an) return track?.duration || 0;
    const isQuick = this.mode === "live" && this.mixes && cfg.segment === "quick";
    const tout = isQuick ? an.cueOutQuick : an.cueOutFull;
    if (!this.mixes) return an.audioEnd || track.duration;
    const bar = 4 * 60 / Math.max(40, an.bpm);
    const L = cfg.bars || 8;
    const startOffset = isQuick ? (an.cueIn || 0) : 0;
    return Math.max(startOffset + 4.0, tout - L * bar);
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

  setB4Mode(nextMode) {
    if (!["order", "random", "vote"].includes(nextMode)) return;
    this.b4Mode = nextMode;
    this.persistSettings();
    this.closeVote(false);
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
    if (!this.queue.length) return;
    const blk = this.getBlock(4);
    const cur = this.currentTrack;
    let pool = blk.trackIds
      .filter((id) => id !== cur.id && !this.playedB4.has(id))
      .map((id) => this.trackById.get(id))
      .filter(Boolean);
    if (!pool.length) {
      this.playedB4.clear();
      this.playedB4.add(cur.id);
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
      this.mixes &&
      track.kind !== "interlude" &&
      cfg?.segment === "quick"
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

    this.stopMonitor();
    this.closeVote(false);
    this.engine.abortAllLoads();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.preloadingKey = null;
    this.finishingBlockOut = false;
    this.eventFinished = false;

    if (!preserveQualitySwitch) {
      this.interludeReady = null;
    }
    this.activeInterludeTargetBlockId = interludeForBlockId;
    this.currentTrack = track;

    if (track.kind !== "interlude") {
      this.currentBlockId = track.block;
      if (track.block === 4) {
        this.playedB4.add(track.id);
      }
      if (resetQueue) {
        this.queue = this.buildInitialQueue(track.block, track.id);
        if (this.mode === "live" && track.block === 4 && this.b4Mode === "random" && this.queue.length) {
          this.pickRandomNextForB4();
        }
      }
      this.voteResolvedTrackId = null;
    }

    const cfg = this.getActiveTransitionConfig();
    const trimQuick = this.shouldTrimQuickFor(track, cfg);
    const defaultStart =
      startAtSec !== null
        ? startAtSec
        : track.kind === "interlude"
        ? track.analysis?.cueIn || 0
        : trimQuick
        ? track.analysis?.cueIn || 0
        : 0;

    // Clear playing state while loading
    this.engine.activeDeck?.pause();
    this.emitState();

    let deck = null;
    try {
      deck = await this.engine.loadDeck(track, {
        trimQuick,
        quickMixTail: (cfg.bars || 8) * (4 * 60 / Math.max(40, track.analysis?.bpm || 120)),
        fromGesture,
        emitProgress: true,
      });
    } catch (err) {
      if (err?.name !== "AbortError") {
        this.engine.onLoadError?.(err);
      }
      this.emitState();
      return null;
    }

    if (!deck || this.currentTrack.id !== track.id) return null;

    this.engine.activeDeck = deck;
    deck.pausedOffset = Math.max(deck.trimStart, Math.min(defaultStart, deck.effectiveDuration()));

    if (autoPlay) {
      const rate = this.mode === "practice" ? this.engine.playbackRate : 1.0;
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
    if (blockId === 4) this.playedB4.clear();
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
    const deck = this.engine.activeDeck;
    if (!deck || !deck.isLoaded(this.mode === "practice")) {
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
    const rate = this.mode === "practice" ? this.engine.playbackRate : 1.0;
    this.engine.playDeck(deck, deck.pausedOffset, rate, 0, this.mode === "live" ? cfg : null);
    this.startMonitor();
    this.emitState();
  }

  seekActive(sec) {
    const deck = this.engine.activeDeck;
    if (!deck) return;
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.finishingBlockOut = false;

    const wasPlaying = deck.isPlaying;
    const target = Math.max(deck.trimStart, Math.min(sec, Math.max(deck.trimStart, deck.effectiveDuration() - 0.05)));
    deck.pausedOffset = target;

    if (wasPlaying && deck.isLoaded()) {
      const cfg = this.getActiveTransitionConfig();
      const rate = this.mode === "practice" ? this.engine.playbackRate : deck.currentRate();
      this.engine.playDeck(deck, target, rate, 0, this.mode === "live" ? cfg : null);
      this.startMonitor();
      this.monitorTick();
    }
    this.emitState();
  }

  handleTransitionSwitch(inDeck) {
    const newTrack = inDeck.track;
    this.currentTrack = newTrack;

    if (this.activeInterludeTargetBlockId != null) {
      // Interlude finished mixing into Block N's first song
      const targetBlock = this.activeInterludeTargetBlockId;
      this.activeInterludeTargetBlockId = null;
      this.currentBlockId = targetBlock;
      if (targetBlock === 4) this.playedB4.clear();
      this.queue = this.buildInitialQueue(targetBlock, newTrack.id);
      if (targetBlock === 4) {
        this.playedB4.add(newTrack.id);
        if (this.b4Mode === "random" && this.queue.length) {
          this.pickRandomNextForB4();
        }
      }
    } else if (newTrack.kind !== "interlude") {
      this.currentBlockId = newTrack.block;
      this.queue = this.queue.filter((id) => id !== newTrack.id);
      if (newTrack.block === 4) {
        this.playedB4.add(newTrack.id);
        if (this.b4Mode === "random" && this.queue.length) {
          this.pickRandomNextForB4();
        }
      }
    }
    this.voteResolvedTrackId = null;
    this.emitState();
  }

  async prepareInterludeOrNextBlock(afterBlockId) {
    this.stopMonitor();
    this.engine.cancelTransitionTimers();
    this.transitionScheduledKey = null;
    this.finishingBlockOut = false;

    const nextBlkId = afterBlockId + 1;
    if (nextBlkId > 6) {
      this.eventFinished = true;
      this.engine.activeDeck?.pause();
      this.emitState();
      return;
    }

    const planItem = (this.catalog.interludePlan || []).find((x) => x.afterBlock === afterBlockId);
    const interlude = planItem ? this.trackById.get(planItem.interludeId) : null;
    if (interlude) {
      this.interludeReady = { interlude, nextBlockId: nextBlkId };
      this.currentTrack = interlude;
      this.activeInterludeTargetBlockId = nextBlkId;
      this.emitState();
      const deck = await this.engine.loadDeck(interlude, { trimQuick: false, emitProgress: false });
      if (deck && this.currentTrack.id === interlude.id) {
        this.engine.activeDeck = deck;
        deck.pausedOffset = interlude.analysis?.cueIn || 0;
      }
      this.emitState();
    } else {
      await this.selectBlockStart(nextBlkId, false);
    }
  }

  async handleNaturalEnd(deck) {
    if (this.finishingBlockOut || this.transitionScheduledKey) return;
    if (deck.track.kind === "interlude" && this.activeInterludeTargetBlockId != null) {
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

  async mixNow() {
    const outDeck = this.engine.activeDeck;
    if (!outDeck || !outDeck.isLoaded()) return;

    if (this.activeInterludeTargetBlockId == null && this.queue.length === 0) {
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }

    const nextTrack = this.getUpNextTrack();
    if (!nextTrack) {
      await this.prepareInterludeOrNextBlock(this.currentBlockId);
      return;
    }

    if (!outDeck.isPlaying) {
      await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
      return;
    }

    if (!this.mixes) {
      await this.selectTrack(nextTrack, { autoPlay: true, fromGesture: true, resetQueue: false });
      return;
    }

    const targetBlk =
      this.activeInterludeTargetBlockId != null
        ? this.getBlock(this.activeInterludeTargetBlockId)
        : this.getBlock(this.currentBlockId);
    const cfg = this.getActiveTransitionConfig();
    const inTrimQuick =
      this.activeInterludeTargetBlockId != null
        ? targetBlk.transition.segment === "quick" && this.mixes
        : this.shouldTrimQuickFor(nextTrack, targetBlk.transition);

    const inDeck = await this.engine.loadDeck(nextTrack, {
      trimQuick: inTrimQuick,
      quickMixTail: 16,
      fromGesture: true,
      keepOtherId: outDeck.key,
      emitProgress: false,
    });
    if (!inDeck || this.engine.activeDeck !== outDeck || !outDeck.isPlaying) return;

    this.transitionScheduledKey = nextTrack.id;
    const trCfg =
      this.activeInterludeTargetBlockId != null
        ? {
            style: "smooth",
            bars: 8,
            maxStretch: 0.0,
            segment: targetBlk.transition.segment,
            eqSwap: false,
            carryTempo: false,
            finalRamp: null,
          }
        : targetBlk.transition;

    this.engine.scheduleTransition(outDeck, inDeck, trCfg, { immediate: true });
    this.emitState();
  }

  async skipToNext(autoPlay = null) {
    if (this.interludeReady) {
      await this.playInterludeNow();
      return;
    }
    const shouldPlay = autoPlay === null ? Boolean(this.engine.activeDeck?.isPlaying) : autoPlay;
    const nextTrack = this.getUpNextTrack();
    if (!nextTrack) {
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
    let pool = blk.trackIds
      .filter((id) => id !== cur.id && !this.playedB4.has(id))
      .map((id) => this.trackById.get(id))
      .filter(Boolean);
    if (pool.length < 2) {
      pool = blk.trackIds
        .filter((id) => id !== cur.id)
        .map((id) => this.trackById.get(id))
        .filter(Boolean);
    }
    if (!pool.length) return;

    pool.sort((a, b) => compatibilityScore(cur, b) - compatibilityScore(cur, a));
    const top6 = pool.slice(0, Math.min(6, pool.length));
    // Shuffle top6
    for (let i = top6.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [top6[i], top6[j]] = [top6[j], top6[i]];
    }
    const picks = top6.slice(0, Math.min(4, top6.length));

    this.voteCandidates = picks.map((t) => {
      const score = compatibilityScore(cur, t);
      return {
        track: t,
        score,
        label: compatLabel(score),
        votes: 0,
      };
    });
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
    const trimQuick = this.shouldTrimQuickFor(nextTrack, nextBlk.transition);

    this.preloadingKey = nextTrack.id;
    try {
      await this.engine.loadDeck(nextTrack, {
        trimQuick,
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
    const deck = this.engine.activeDeck;
    if (!deck || !deck.isPlaying || this.engine.transition || this.finishingBlockOut) return;
    if (this.mode === "songbook") return;

    // Practice mode: simple sequential or loop
    if (this.mode === "practice" && !this.mixes) return;

    const track = deck.track;
    const an = track.analysis;
    if (!an) return;
    const cfg = this.getActiveTransitionConfig();
    const curPos = deck.currentSongTime();
    const rate = deck.currentRate();

    // Check vote auto-trigger 30s before Ts in Bloque 4
    const nextTrack = this.getUpNextTrack();
    const ts = this.getTransitionStartTime(track, cfg);
    const timeToTs = (ts - curPos) / Math.max(0.1, rate);

    if (
      this.mode === "live" &&
      this.currentBlockId === 4 &&
      track.kind !== "interlude" &&
      this.b4Mode === "vote" &&
      nextTrack &&
      !this.voteOpen &&
      !this.voteResolvedTrackId &&
      timeToTs <= 30 &&
      timeToTs > 1.5
    ) {
      this.openVote();
    }

    // Check end of block or end of Block 6 final song
    const isInterlude = track.kind === "interlude";
    if (!isInterlude && this.queue.length === 0) {
      const stopTarget = this.mode === "live" && this.mixes && cfg.segment === "quick" ? an.cueOutQuick : an.cueOutFull;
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

    // When Continuous is OFF -> fade cleanly at stop point and load next paused
    if (!this.continuous) {
      const stopTarget = this.mode === "live" && this.mixes && cfg.segment === "quick" ? an.cueOutQuick : an.cueOutFull;
      if (curPos >= stopTarget - 1.5) {
        this.finishingBlockOut = true;
        this.engine.scheduleOutroFadeOut(deck, 1.2, () => {
          this.selectTrack(nextTrack, { autoPlay: false, resetQueue: false });
        });
      }
      return;
    }

    if (!this.mixes) return;

    // Preload 45s ahead (so seek right to Ts - 2 immediately triggers load + mix)
    if (timeToTs <= 45) {
      this.preloadNext(nextTrack);
    }

    // Schedule transition once nextDeck is decoded and within 12s of Ts
    if (timeToTs <= 12 && this.transitionScheduledKey !== nextTrack.id) {
      const nextDeck = this.engine.decks.get(nextTrack.id);
      if (nextDeck && nextDeck.isLoaded()) {
        this.transitionScheduledKey = nextTrack.id;
        const trCfg = isInterlude
          ? {
              style: "smooth",
              bars: 8,
              maxStretch: 0,
              segment: this.getBlock(this.activeInterludeTargetBlockId).transition.segment,
              eqSwap: false,
              carryTempo: false,
              finalRamp: null,
            }
          : cfg;
        this.engine.scheduleTransition(deck, nextDeck, trCfg, { immediate: false });
      }
    }
  }
}
