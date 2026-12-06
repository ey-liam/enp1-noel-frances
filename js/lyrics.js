const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>([^<]*)/g;

function parseTimeParts(mins, secs, fracStr) {
  const f = fracStr || "0";
  return parseInt(mins, 10) * 60 + parseInt(secs, 10) + parseInt(f, 10) / Math.pow(10, f.length);
}

/**
 * Parse standard LRC and optional <mm:ss.xx> enhanced word-timed LRC.
 * Computes estimated word timings proportional to word length (+1 space) when explicit tags are absent.
 */
export function parseLrc(raw) {
  const entries = [];
  for (const rawLine of String(raw || "").split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(LINE_TAG_RE)];
    if (!matches.length) continue;
    const body = rawLine.replace(LINE_TAG_RE, "").trim();

    for (const m of matches) {
      const lineTime = parseTimeParts(m[1], m[2], m[3]);
      if (!body) {
        entries.push({ time: lineTime, text: "", words: [] });
        continue;
      }

      const wordMatches = [...body.matchAll(WORD_TAG_RE)];
      if (wordMatches.length > 0) {
        const words = [];
        const cleanParts = [];
        for (let i = 0; i < wordMatches.length; i++) {
          const wm = wordMatches[i];
          const tStart = parseTimeParts(wm[1], wm[2], wm[3]);
          const txt = wm[4].trim();
          if (!txt) continue;
          cleanParts.push(txt);
          words.push({ text: txt, s: tStart, e: tStart + 0.4 });
        }
        for (let i = 0; i < words.length - 1; i++) {
          words[i].e = Math.max(words[i].s + 0.08, words[i + 1].s);
        }
        entries.push({
          time: lineTime,
          text: cleanParts.join(" "),
          words,
          explicitWords: true,
        });
      } else {
        entries.push({ time: lineTime, text: body, words: [], explicitWords: false });
      }
    }
  }

  entries.sort((a, b) => a.time - b.time);

  // Fill estimated word intervals capped to realistic singing speed when explicit tags are absent
  for (let i = 0; i < entries.length; i++) {
    const cur = entries[i];
    if (!cur.text) continue;
    const next = entries[i + 1];
    const rawDur = next ? Math.max(0.5, next.time - cur.time) : 4.5;
    if (cur.explicitWords && cur.words.length > 0) {
      const lastW = cur.words[cur.words.length - 1];
      cur.endTime = Math.max(cur.time + 0.5, Math.min(cur.time + rawDur, lastW.e));
      continue;
    }

    const tokens = cur.text.split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const cleanChars = cur.text.replace(/\s+/g, "").length;
    const estDur = Math.max(0.85, Math.min(4.8, cleanChars * 0.09 + tokens.length * 0.16));
    const lineDur = Math.min(estDur, Math.max(0.5, rawDur - 0.12));
    cur.endTime = cur.time + lineDur;
    const weights = tokens.map((w) => w.length + 1);
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    cur.words = tokens.map((w, idx) => {
      const f0 = acc / totalW;
      acc += weights[idx];
      const f1 = acc / totalW;
      return {
        text: w,
        s: cur.time + f0 * lineDur,
        e: cur.time + f1 * lineDur,
      };
    });
  }

  return entries;
}

function lookupPhonetic(phoneticsMap, lineText) {
  if (!phoneticsMap || !lineText) return null;
  if (phoneticsMap[lineText]) return phoneticsMap[lineText];
  const norm = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const target = norm(lineText);
  for (const [k, v] of Object.entries(phoneticsMap)) {
    if (norm(k) === target) return v;
  }
  return null;
}

export function buildLyricsFragment(lyrics, options = {}) {
  const {
    phoneticsMap = null,
    lineClass = "lyric-line",
    pauseClass = "lyric-pause",
    onSeekLine = null,
  } = options;

  const frag = document.createDocumentFragment();
  lyrics.forEach((item, idx) => {
    if (!item.text) {
      const div = document.createElement("div");
      div.className = pauseClass;
      div.dataset.idx = String(idx);
      div.textContent = "· · ·";
      frag.appendChild(div);
      return;
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = lineClass;
    btn.dataset.idx = String(idx);
    btn.style.setProperty("--d", `${Math.min(idx, 10) * 20}ms`);

    const origSpan = document.createElement("span");
    origSpan.className = "lyric-orig";
    const lwCache = [];
    item.words.forEach((w, wIdx) => {
      if (wIdx > 0) origSpan.appendChild(document.createTextNode(" "));
      const wSpan = document.createElement("span");
      wSpan.className = "lw";
      wSpan.dataset.s = w.s.toFixed(3);
      wSpan.dataset.e = w.e.toFixed(3);
      wSpan.textContent = w.text;
      origSpan.appendChild(wSpan);
      lwCache.push({ el: wSpan, s: w.s, e: w.e, st: 0, pct: -1 });
    });
    btn.appendChild(origSpan);
    btn._lwCache = lwCache;

    const phonText = lookupPhonetic(phoneticsMap, item.text);
    if (phonText) {
      const phonSpan = document.createElement("span");
      phonSpan.className = "lyric-phonetic";
      phonSpan.textContent = phonText;
      btn.appendChild(phonSpan);
    }

    if (onSeekLine) {
      btn.addEventListener("click", () => onSeekLine(item, idx));
    }
    frag.appendChild(btn);
  });
  return frag;
}

function setLineWordsStatic(node, isPastLine) {
  if (!node) return;
  const targetSt = isPastLine ? 2 : 0;
  const cache = node._lwCache;
  if (cache) {
    const pctVal = isPastLine ? "100%" : "0%";
    const pctNum = isPastLine ? 100 : 0;
    for (let i = 0; i < cache.length; i++) {
      const item = cache[i];
      if (item.st === targetSt && item.pct === pctNum) continue;
      item.st = targetSt;
      item.pct = pctNum;
      item.el.classList.toggle("done", isPastLine);
      item.el.classList.remove("cur");
      item.el.style.setProperty("--p", pctVal);
    }
    return;
  }
  const words = node.querySelectorAll(".lw");
  for (const ws of words) {
    ws.classList.toggle("done", isPastLine);
    ws.classList.remove("cur");
    ws.style.setProperty("--p", isPastLine ? "100%" : "0%");
  }
}

export function updateLyricsView(container, lyrics, adjSec, options = {}) {
  const {
    isPlaying = false,
    forceScroll = false,
    manualScrollUntil = 0,
    prevActiveIdx = -1,
    centerRatio = 0.36,
    lineClass = "lyric-line",
  } = options;

  if (!lyrics.length) return -1;

  let idx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (lyrics[i].time <= adjSec + 0.20) idx = i;
    else break;
  }

  const readMode = !isPlaying && idx < 0;
  if (container._lastReadMode !== readMode) {
    container._lastReadMode = readMode;
    container.classList.toggle("reading-mode", readMode);
  }
  const nodes = container.children;

  if (idx !== prevActiveIdx || forceScroll) {
    let nextLineIdx = -1;
    for (let i = Math.max(0, idx + 1); i < nodes.length; i++) {
      if (nodes[i].classList.contains(lineClass)) {
        nextLineIdx = i;
        break;
      }
    }

    const canIncremental =
      !forceScroll &&
      prevActiveIdx >= 0 &&
      idx === prevActiveIdx + 1 &&
      prevActiveIdx < nodes.length;

    if (canIncremental) {
      const prevNode = nodes[prevActiveIdx];
      if (prevNode?.classList.contains(lineClass)) {
        prevNode.classList.remove("active", "next");
        prevNode.classList.add("past");
        setLineWordsStatic(prevNode, true);
      }
      if (container._prevNextIdx >= 0 && container._prevNextIdx < nodes.length) {
        const oldNext = nodes[container._prevNextIdx];
        if (oldNext && container._prevNextIdx !== idx) oldNext.classList.remove("next");
      }
      const curNode = nodes[idx];
      if (curNode?.classList.contains(lineClass)) {
        curNode.classList.remove("past", "next");
        curNode.classList.add("active");
      }
      if (nextLineIdx >= 0 && nodes[nextLineIdx]) {
        nodes[nextLineIdx].classList.remove("past", "active");
        nodes[nextLineIdx].classList.add("next");
      }
    } else {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (!node.classList.contains(lineClass)) continue;
        const isAct = i === idx;
        const isPastLine = idx >= 0 && i < idx;
        node.classList.toggle("active", isAct);
        node.classList.toggle("past", isPastLine);
        node.classList.toggle("next", idx >= 0 && i === nextLineIdx);
        if (!isAct) setLineWordsStatic(node, isPastLine);
      }
    }
    container._prevNextIdx = nextLineIdx;

    if (idx >= 0 && nodes[idx] && (forceScroll || Date.now() > manualScrollUntil)) {
      const targetNode = nodes[idx];
      if (container.clientHeight > 0) {
        const cRect = container.getBoundingClientRect();
        const tRect = targetNode.getBoundingClientRect();
        const delta = (tRect.top - cRect.top) - container.clientHeight * centerRatio + tRect.height * 0.5;
        const dest = Math.max(0, container.scrollTop + delta);
        if (forceScroll) {
          container.scrollTo({ top: dest, behavior: "instant" });
          if (Math.abs(container.scrollTop - dest) > 2) container.scrollTop = dest;
        } else {
          container.scrollTo({ top: dest, behavior: "smooth" });
        }
      }
    }
  }

  // Smooth word-by-word highlight update on active line (dirty-checked via cached refs)
  if (idx >= 0 && nodes[idx]) {
    const cache = nodes[idx]._lwCache;
    if (cache) {
      for (let i = 0; i < cache.length; i++) {
        const item = cache[i];
        if (adjSec >= item.e) {
          if (item.st !== 2) {
            item.st = 2;
            item.pct = 100;
            item.el.classList.add("done");
            item.el.classList.remove("cur");
            item.el.style.setProperty("--p", "100%");
          }
        } else if (adjSec <= item.s) {
          if (item.st !== 0) {
            item.st = 0;
            item.pct = 0;
            item.el.classList.remove("done", "cur");
            item.el.style.setProperty("--p", "0%");
          }
        } else {
          const pctInt = Math.max(0, Math.min(100, Math.round(((adjSec - item.s) / Math.max(0.05, item.e - item.s)) * 100)));
          if (item.st !== 1) {
            item.st = 1;
            item.el.classList.remove("done");
            item.el.classList.add("cur");
          }
          if (item.pct !== pctInt) {
            item.pct = pctInt;
            item.el.style.setProperty("--p", `${pctInt}%`);
          }
        }
      }
    } else {
      const words = nodes[idx].querySelectorAll(".lw");
      for (const ws of words) {
        const s = parseFloat(ws.dataset.s || "0");
        const e = parseFloat(ws.dataset.e || "0");
        if (adjSec >= e) {
          ws.classList.add("done");
          ws.classList.remove("cur");
          ws.style.setProperty("--p", "100%");
        } else if (adjSec <= s) {
          ws.classList.remove("done", "cur");
          ws.style.setProperty("--p", "0%");
        } else {
          const pct = Math.max(0, Math.min(100, ((adjSec - s) / Math.max(0.05, e - s)) * 100));
          ws.classList.remove("done");
          ws.classList.add("cur");
          ws.style.setProperty("--p", `${pct.toFixed(0)}%`);
        }
      }
    }
  }

  return idx;
}
