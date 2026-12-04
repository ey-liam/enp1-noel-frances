// Procesador WSOLA (Key Lock / Master Tempo) en tiempo real para Decks de audio por pistas.
// Cambia la velocidad de reproduccion sin modificar el tono, sin asignaciones en process().

class NoelWsolaDeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.stems = null;
    this.nStems = 0;
    this.sr = 44100;
    this.length = 0;

    this.seqLen = 1940;
    this.ovLen = 617;
    this.hopOut = 1323;
    this.seekHalf = 353;

    this.winUp = new Float32Array(0);
    this.winDown = new Float32Array(0);
    this.refMono = new Float32Array(0);
    this.outL = [];
    this.outR = [];
    this.tailL = [];
    this.tailR = [];

    this.activeGen = 0;
    this.playing = false;
    this.disposed = false;
    this.startFrame = 0;
    this.stopFrame = Infinity;
    this.readPos = 0;
    this.nominalPos = 0;
    this.lastBestPos = 0;
    this.currentRate = 1.0;
    this.inBypass = true;

    this.wsolaPrimed = false;
    this.outAvail = 0;
    this.outIdx = 0;

    this.rateSteps = [];
    this.rateStepIdx = 0;

    this.port.onmessage = (e) => this.handleMessage(e.data);
  }

  initGeometry(sr, nStems) {
    this.sr = Math.max(8000, sr || 44100);
    this.nStems = nStems;
    this.seqLen = Math.max(256, Math.round(this.sr * 0.054));
    this.ovLen = Math.max(64, Math.round(this.sr * 0.020));
    const seekLen = Math.max(128, Math.round(this.sr * 0.020));
    this.seekHalf = seekLen >> 1;
    this.hopOut = Math.max(128, this.seqLen - this.ovLen);

    this.winUp = new Float32Array(this.ovLen);
    this.winDown = new Float32Array(this.ovLen);
    this.refMono = new Float32Array(this.ovLen);
    for (let i = 0; i < this.ovLen; i++) {
      const w = 0.5 * (1 - Math.cos((Math.PI * i) / this.ovLen));
      this.winUp[i] = w;
      this.winDown[i] = 1 - w;
    }

    this.outL = new Array(nStems);
    this.outR = new Array(nStems);
    this.tailL = new Array(nStems);
    this.tailR = new Array(nStems);
    for (let s = 0; s < nStems; s++) {
      this.outL[s] = new Float32Array(this.hopOut);
      this.outR[s] = new Float32Array(this.hopOut);
      this.tailL[s] = new Float32Array(this.ovLen);
      this.tailR[s] = new Float32Array(this.ovLen);
    }
  }

  clampRate(r) {
    if (!Number.isFinite(r)) return 1.0;
    return r < 0.4 ? 0.4 : r > 2.0 ? 2.0 : r;
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "load": {
        const raw = msg.stems || [];
        this.stems = raw.map((st) => ({
          l: st.l,
          r: st.r || st.l,
        }));
        this.length = msg.length || 0;
        this.initGeometry(msg.sampleRate || sampleRate, this.stems.length);
        this.playing = false;
        this.stopFrame = Infinity;
        this.outAvail = 0;
        this.outIdx = 0;
        this.wsolaPrimed = false;
        this.rateSteps = [];
        this.rateStepIdx = 0;
        break;
      }
      case "start": {
        this.activeGen = msg.gen || 0;
        this.startFrame = msg.startFrame || 0;
        this.stopFrame = Infinity;
        const off = Math.max(0, Math.min(msg.offsetSample || 0, Math.max(0, this.length - 1)));
        this.readPos = off;
        this.nominalPos = off;
        this.lastBestPos = off;
        this.currentRate = this.clampRate(msg.rate ?? 1.0);
        this.inBypass = Math.abs(this.currentRate - 1.0) < 0.0005;
        this.wsolaPrimed = false;
        this.outAvail = 0;
        this.outIdx = 0;
        this.rateSteps = [];
        this.rateStepIdx = 0;
        this.playing = Boolean(this.stems && this.length > 0);
        break;
      }
      case "steps": {
        if (msg.gen !== this.activeGen) return;
        const incoming = msg.steps || [];
        if (!incoming.length) return;
        const cutFrame = incoming[0].frame - 1;
        const kept = [];
        for (let i = this.rateStepIdx; i < this.rateSteps.length; i++) {
          if (this.rateSteps[i].frame < cutFrame) kept.push(this.rateSteps[i]);
        }
        for (let i = 0; i < incoming.length; i++) {
          kept.push({ frame: incoming[i].frame, rate: this.clampRate(incoming[i].rate) });
        }
        kept.sort((a, b) => a.frame - b.frame);
        this.rateSteps = kept;
        this.rateStepIdx = 0;
        break;
      }
      case "rate": {
        if (msg.gen !== this.activeGen) return;
        const f = msg.frame || 0;
        const kept = [];
        for (let i = this.rateStepIdx; i < this.rateSteps.length; i++) {
          if (this.rateSteps[i].frame < f - 1) kept.push(this.rateSteps[i]);
        }
        kept.push({ frame: f, rate: this.clampRate(msg.rate ?? 1.0) });
        kept.sort((a, b) => a.frame - b.frame);
        this.rateSteps = kept;
        this.rateStepIdx = 0;
        break;
      }
      case "stopAt": {
        if (msg.gen === this.activeGen) {
          this.stopFrame = Math.max(0, msg.frame || 0);
        }
        break;
      }
      case "stop": {
        this.playing = false;
        this.outAvail = 0;
        this.outIdx = 0;
        this.wsolaPrimed = false;
        this.rateSteps = [];
        this.rateStepIdx = 0;
        break;
      }
      case "dispose": {
        this.disposed = true;
        this.playing = false;
        this.stems = null;
        this.refMono = new Float32Array(0);
        this.outL = [];
        this.outR = [];
        this.tailL = [];
        this.tailR = [];
        break;
      }
    }
  }

  produceWsolaBlock() {
    const len = this.length;
    const hopOut = this.hopOut;
    const ovLen = this.ovLen;
    const nStems = this.nStems;
    const stems = this.stems;

    if (!this.wsolaPrimed) {
      let p0 = Math.round(this.nominalPos);
      if (p0 < 0) p0 = 0;
      if (p0 >= len) p0 = len - 1;
      for (let s = 0; s < nStems; s++) {
        const srcL = stems[s].l;
        const srcR = stems[s].r;
        const dstL = this.outL[s];
        const dstR = this.outR[s];
        const tlL = this.tailL[s];
        const tlR = this.tailR[s];
        for (let k = 0; k < hopOut; k++) {
          const p = p0 + k;
          if (p < len) {
            dstL[k] = srcL[p];
            dstR[k] = srcR[p];
          } else {
            dstL[k] = 0;
            dstR[k] = 0;
          }
        }
        for (let k = 0; k < ovLen; k++) {
          const p = p0 + hopOut + k;
          if (p < len) {
            tlL[k] = srcL[p];
            tlR[k] = srcR[p];
          } else {
            tlL[k] = 0;
            tlR[k] = 0;
          }
        }
      }
      this.lastBestPos = p0;
      this.nominalPos += hopOut * this.currentRate;
      this.wsolaPrimed = true;
      this.outIdx = 0;
      const rem = len - p0;
      this.outAvail = rem < hopOut ? (rem > 0 ? rem : 0) : hopOut;
      return;
    }

    const maxCand = len > this.seqLen ? len - this.seqLen : Math.max(0, len - ovLen - 1);
    const nomInt = Math.round(this.nominalPos);
    const tlL0 = this.tailL[0];
    const tlR0 = this.tailR[0];
    const refMono = this.refMono;
    for (let k = 0; k < ovLen; k++) {
      refMono[k] = (tlL0[k] + tlR0[k]) * 0.5;
    }
    const searchL = stems[0].l;
    const searchR = stems[0].r;
    const half = this.seekHalf;

    let bestDelta = 0;
    let bestScore = -1e30;

    // Busqueda gruesa cada 2 muestras sobre suma mono
    for (let d = -half; d <= half; d += 2) {
      let cand = nomInt + d;
      if (cand < 0) cand = 0;
      if (cand > maxCand) cand = maxCand;
      let dot = 0;
      let eCand = 1e-12;
      for (let k = 0; k < ovLen; k += 4) {
        const p = cand + k;
        const x = refMono[k];
        const y = p < len ? (searchL[p] + searchR[p]) * 0.5 : 0;
        dot += x * y;
        eCand += y * y;
      }
      const sc = dot / Math.sqrt(eCand);
      if (sc > bestScore) {
        bestScore = sc;
        bestDelta = cand - nomInt;
      }
    }

    // Refinamiento ±1 alrededor del optimo grueso
    const fineBase = bestDelta;
    for (let d = fineBase - 1; d <= fineBase + 1; d++) {
      if (d === fineBase) continue;
      let cand = nomInt + d;
      if (cand < 0) cand = 0;
      if (cand > maxCand) cand = maxCand;
      let dot = 0;
      let eCand = 1e-12;
      for (let k = 0; k < ovLen; k += 4) {
        const p = cand + k;
        const x = refMono[k];
        const y = p < len ? (searchL[p] + searchR[p]) * 0.5 : 0;
        dot += x * y;
        eCand += y * y;
      }
      const sc = dot / Math.sqrt(eCand);
      if (sc > bestScore) {
        bestScore = sc;
        bestDelta = cand - nomInt;
      }
    }

    let bestPos = nomInt + bestDelta;
    if (bestPos < 0) bestPos = 0;
    if (bestPos >= len) bestPos = len - 1;

    const winUp = this.winUp;
    const winDown = this.winDown;

    for (let s = 0; s < nStems; s++) {
      const srcL = stems[s].l;
      const srcR = stems[s].r;
      const dstL = this.outL[s];
      const dstR = this.outR[s];
      const tlL = this.tailL[s];
      const tlR = this.tailR[s];

      for (let k = 0; k < ovLen; k++) {
        const p = bestPos + k;
        const sL = p < len ? srcL[p] : 0;
        const sR = p < len ? srcR[p] : 0;
        dstL[k] = tlL[k] * winDown[k] + sL * winUp[k];
        dstR[k] = tlR[k] * winDown[k] + sR * winUp[k];
      }
      for (let k = ovLen; k < hopOut; k++) {
        const p = bestPos + k;
        if (p < len) {
          dstL[k] = srcL[p];
          dstR[k] = srcR[p];
        } else {
          dstL[k] = 0;
          dstR[k] = 0;
        }
      }
      for (let k = 0; k < ovLen; k++) {
        const p = bestPos + hopOut + k;
        if (p < len) {
          tlL[k] = srcL[p];
          tlR[k] = srcR[p];
        } else {
          tlL[k] = 0;
          tlR[k] = 0;
        }
      }
    }

    this.lastBestPos = bestPos;
    this.nominalPos += hopOut * this.currentRate;
    this.outIdx = 0;
    const rem = len - bestPos;
    this.outAvail = rem < hopOut ? (rem > 0 ? rem : 0) : hopOut;
  }

  process(_inputs, outputs) {
    if (this.disposed) return false;
    const out0 = outputs[0];
    const nFrames = out0 && out0[0] ? out0[0].length : 128;

    // Limpiar salidas por seguridad
    for (let s = 0; s < outputs.length; s++) {
      const chs = outputs[s];
      if (!chs) continue;
      for (let c = 0; c < chs.length; c++) chs[c].fill(0);
    }

    if (!this.playing || !this.stems || this.length <= 0) return true;
    const blockEndFrame = currentFrame + nFrames;
    if (blockEndFrame <= this.startFrame) return true;

    let i = currentFrame < this.startFrame ? this.startFrame - currentFrame : 0;
    const nOutStems = this.nStems < outputs.length ? this.nStems : outputs.length;

    while (i < nFrames && this.playing) {
      const fNow = currentFrame + i;
      if (fNow >= this.stopFrame) {
        this.playing = false;
        break;
      }
      while (this.rateStepIdx < this.rateSteps.length && this.rateSteps[this.rateStepIdx].frame <= fNow) {
        this.currentRate = this.rateSteps[this.rateStepIdx].rate;
        this.rateStepIdx++;
      }

      const wantBypass = Math.abs(this.currentRate - 1.0) < 0.0005;
      if (this.inBypass && !wantBypass) {
        this.inBypass = false;
        this.wsolaPrimed = false;
        this.nominalPos = this.readPos;
        this.outAvail = 0;
        this.outIdx = 0;
      }

      if (this.inBypass) {
        if (this.readPos >= this.length) {
          this.playing = false;
          this.port.postMessage({ type: "ended", gen: this.activeGen });
          break;
        }
        const p = this.readPos;
        for (let s = 0; s < nOutStems; s++) {
          const chs = outputs[s];
          const st = this.stems[s];
          if (chs[0]) chs[0][i] = st.l[p];
          if (chs[1]) chs[1][i] = st.r[p];
        }
        this.readPos++;
        i++;
      } else {
        if (this.outIdx >= this.outAvail) {
          if (wantBypass && this.wsolaPrimed) {
            this.readPos = Math.min(this.length, this.lastBestPos + this.hopOut);
            this.inBypass = true;
            this.wsolaPrimed = false;
            continue;
          }
          if (this.nominalPos >= this.length - 1) {
            this.playing = false;
            this.port.postMessage({ type: "ended", gen: this.activeGen });
            break;
          }
          this.produceWsolaBlock();
          if (this.outAvail <= 0) {
            this.playing = false;
            this.port.postMessage({ type: "ended", gen: this.activeGen });
            break;
          }
        }
        const idx = this.outIdx;
        for (let s = 0; s < nOutStems; s++) {
          const chs = outputs[s];
          if (chs[0]) chs[0][i] = this.outL[s][idx];
          if (chs[1]) chs[1][i] = this.outR[s][idx];
        }
        this.outIdx++;
        i++;
      }
    }

    return true;
  }
}

registerProcessor("noel-wsola-deck", NoelWsolaDeckProcessor);
