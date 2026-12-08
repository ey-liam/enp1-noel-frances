const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>([^<]*)/g;
const SECTION_ONLY_RE = /^\[([^\]]+)\]$/;

function parseTimeParts(mins, secs, fracStr) {
  const f = fracStr || "0";
  return parseInt(mins, 10) * 60 + parseInt(secs, 10) + parseInt(f, 10) / Math.pow(10, f.length);
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function formatSectionLabel(rawLabel) {
  const clean = String(rawLabel || "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  const low = clean.toLowerCase();
  let m;
  if (low === "intro" || low === "introduction") return "Intro";
  if ((m = low.match(/^(?:verse|verso|estrofa|couplet)\s*(\d*)$/))) {
    return m[1] ? `Verso ${m[1]}` : "Verso";
  }
  if ((m = low.match(/^(?:pre[- ]?chorus|pre[- ]?estribillo)\s*(\d*)$/))) {
    return m[1] ? `Pre-estribillo ${m[1]}` : "Pre-estribillo";
  }
  if ((m = low.match(/^(?:chorus|refrain|estribillo|coro)\s*(\d*)$/))) {
    return m[1] ? `Estribillo ${m[1]}` : "Estribillo";
  }
  if ((m = low.match(/^(?:bridge|puente|pont)\s*(\d*)$/))) {
    return m[1] ? `Puente ${m[1]}` : "Puente";
  }
  if (low === "outro" || low === "coda" || low === "final") return "Final";
  if (low === "interlude" || low === "intermedio" || low === "instrumental") return "Instrumental";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function parseTtmlTimestamp(rawStr) {
  const s = String(rawStr || "").trim();
  if (!s) return null;
  if (s.endsWith("ms")) {
    const ms = parseFloat(s.slice(0, -2));
    return Number.isFinite(ms) ? ms / 1000 : null;
  }
  const clean = s.endsWith("s") ? s.slice(0, -1) : s;
  const parts = clean.split(":");
  if (parts.length === 3) {
    const h = parseFloat(parts[0]);
    const m = parseFloat(parts[1]);
    const sec = parseFloat(parts[2]);
    return Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(sec) ? h * 3600 + m * 60 + sec : null;
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]);
    const sec = parseFloat(parts[1]);
    return Number.isFinite(m) && Number.isFinite(sec) ? m * 60 + sec : null;
  }
  const secOnly = parseFloat(clean);
  return Number.isFinite(secOnly) ? secOnly : null;
}

function extractTtmlParagraphs(raw) {
  if (typeof DOMParser === "function") {
    try {
      const doc = new DOMParser().parseFromString(raw, "application/xml");
      if (doc && !doc.querySelector("parsererror")) {
        const ps = Array.from(doc.getElementsByTagName("p"));
        return ps.map((p) => {
          const spans = Array.from(p.getElementsByTagName("span"))
            .map((sp) => ({
              begin: parseTtmlTimestamp(sp.getAttribute("begin")),
              end: parseTtmlTimestamp(sp.getAttribute("end")),
              text: sp.textContent?.trim() || "",
            }))
            .filter((sp) => sp.text && sp.begin !== null);
          return {
            begin: parseTtmlTimestamp(p.getAttribute("begin")),
            end: parseTtmlTimestamp(p.getAttribute("end")),
            text: (p.textContent || "").replace(/\s+/g, " ").trim(),
            spans,
          };
        });
      }
    } catch {}
  }

  // Fallback regex parser (used in Node/unit tests without DOMParser)
  const out = [];
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pm;
  while ((pm = pRe.exec(raw)) !== null) {
    const attrs = pm[1] || "";
    const inner = pm[2] || "";
    const bMatch = attrs.match(/\bbegin="([^"]+)"/i);
    const eMatch = attrs.match(/\bend="([^"]+)"/i);
    const spans = [];
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    let sm;
    while ((sm = spanRe.exec(inner)) !== null) {
      const sa = sm[1] || "";
      const sb = sa.match(/\bbegin="([^"]+)"/i);
      const se = sa.match(/\bend="([^"]+)"/i);
      const stxt = decodeXmlEntities(sm[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      const bt = parseTtmlTimestamp(sb?.[1]);
      if (stxt && bt !== null) {
        spans.push({ begin: bt, end: parseTtmlTimestamp(se?.[1]), text: stxt });
      }
    }
    const plain = decodeXmlEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    out.push({
      begin: parseTtmlTimestamp(bMatch?.[1]),
      end: parseTtmlTimestamp(eMatch?.[1]),
      text: plain,
      spans,
    });
  }
  return out;
}

export function parseTtml(raw) {
  const items = extractTtmlParagraphs(String(raw || ""));
  const entries = [];
  let phraseWords = [];
  let prevTokenEnd = null;

  const flushPhrase = () => {
    if (!phraseWords.length) return;
    const startT = phraseWords[0].s;
    const endT = phraseWords[phraseWords.length - 1].e;
    entries.push({
      time: startT,
      endTime: Math.max(startT + 0.4, endT),
      text: phraseWords.map((w) => w.text).join(" "),
      words: phraseWords,
      explicitWords: true,
    });
    phraseWords = [];
  };

  for (const item of items) {
    if (!item.text && !item.spans.length) continue;

    const secMatch = item.text.match(SECTION_ONLY_RE);
    if (secMatch) {
      flushPhrase();
      const secLabel = formatSectionLabel(secMatch[1]);
      const secTime = item.begin !== null ? item.begin : 0;
      if (secLabel) {
        entries.push({
          time: secTime,
          text: "",
          words: [],
          isSection: true,
          section: secLabel,
        });
      }
      prevTokenEnd = null;
      continue;
    }

    // Dialect 1: Apple Music / W3C line <p> containing word-level <span>s
    if (item.spans.length > 0 && item.begin !== null) {
      flushPhrase();
      const words = item.spans.map((sp) => {
        const s = sp.begin;
        const rawE = sp.end !== null && sp.end > s ? sp.end : s + 0.45;
        return { text: sp.text, s, e: Math.min(rawE, s + 6.0) };
      });
      const endT = item.end !== null && item.end > item.begin ? item.end : words[words.length - 1].e;
      entries.push({
        time: item.begin,
        endTime: Math.max(item.begin + 0.4, Math.min(endT, item.begin + 12.0)),
        text: words.map((w) => w.text).join(" "),
        words,
        explicitWords: true,
      });
      prevTokenEnd = endT;
      continue;
    }

    // Dialect 2: word-per-<p> token stream (grouped into musical lines)
    if (item.begin === null || !item.text) continue;
    const isMultiWord = /\s/.test(item.text);
    const gap = prevTokenEnd !== null ? item.begin - prevTokenEnd : 0;
    const midProperNoun = /^(?:Noël|Dieu|Paris|France|Chanel|Ritz|Eiffel|Neuchâtel)[,?!.;:]?$/i.test(item.text);
    const startsUpper = /^\p{Lu}/u.test(item.text) && !(midProperNoun && gap < 0.8);
    if (isMultiWord) {
      flushPhrase();
    } else if (phraseWords.length > 0 && (gap >= 2.2 || startsUpper)) {
      flushPhrase();
    }

    const s = item.begin;
    const rawE = item.end !== null && item.end > s ? item.end : s + 0.45;
    const clampedE = Math.min(rawE, s + 5.5);
    const wordTokens = item.text.split(/\s+/).filter(Boolean);
    if (wordTokens.length === 1) {
      phraseWords.push({ text: wordTokens[0], s, e: Math.max(s + 0.08, clampedE) });
    } else {
      const span = Math.max(0.35, clampedE - s);
      wordTokens.forEach((wt, wi) => {
        const f0 = wi / wordTokens.length;
        const f1 = (wi + 1) / wordTokens.length;
        phraseWords.push({ text: wt, s: s + f0 * span, e: s + f1 * span });
      });
    }
    prevTokenEnd = rawE;

    if (isMultiWord) {
      flushPhrase();
    }
  }
  flushPhrase();

  return entries;
}

/**
 * Parse LRC (standard / <mm:ss.xx> word-timed) or TTML XML lyrics.
 * Supports [Intro], [Verse 1], [Chorus], etc. as section markers.
 */
export function parseLrc(raw) {
  const src = String(raw || "");
  if (/<tt[\s>]/i.test(src)) {
    return parseTtml(src);
  }
  const entries = [];
  for (const rawLine of src.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(LINE_TAG_RE)];
    if (!matches.length) continue;
    const body = rawLine.replace(LINE_TAG_RE, "").trim();

    for (const m of matches) {
      const lineTime = parseTimeParts(m[1], m[2], m[3]);
      if (!body) {
        entries.push({ time: lineTime, text: "", words: [] });
        continue;
      }

      const secMatch = body.match(SECTION_ONLY_RE);
      if (secMatch) {
        const secLabel = formatSectionLabel(secMatch[1]);
        if (secLabel) {
          entries.push({ time: lineTime, text: "", words: [], isSection: true, section: secLabel });
        }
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

/**
 * Compute countdown info during pauses >= 2.0s before the next sung line.
 * Uses beat count when the track has a numeric fixed BPM, or seconds otherwise.
 */
export function computePauseCountdown(lyrics, adjSec, song = null) {
  if (!Array.isArray(lyrics) || !lyrics.length || !Number.isFinite(adjSec)) return null;

  let prevLine = null;
  let nextLine = null;
  let nextSection = null;
  for (let i = 0; i < lyrics.length; i++) {
    const it = lyrics[i];
    if (it.isSection || !it.text) continue;
    if (it.time > adjSec + 0.08) {
      nextLine = it;
      for (let j = i - 1; j >= 0; j--) {
        if (lyrics[j].isSection) {
          nextSection = lyrics[j].section;
          break;
        }
        if (lyrics[j].text) break;
      }
      break;
    }
    prevLine = it;
  }

  if (!nextLine) return null;

  let prevEnd = 0;
  if (prevLine) {
    if (Number.isFinite(prevLine.endTime)) {
      prevEnd = prevLine.endTime;
    } else if (prevLine.words?.length) {
      prevEnd = prevLine.words[prevLine.words.length - 1].e;
    } else {
      prevEnd = prevLine.time + 2.5;
    }
  }

  const gapTotal = nextLine.time - prevEnd;
  const remainingSec = nextLine.time - adjSec;
  if (gapTotal < 2.0 || remainingSec <= 0.12) return null;
  if (prevLine && adjSec < prevEnd - 0.12) return null;

  const metroBpm = Number(song?.metronome?.bpm);
  const rawBpmStr = String(song?.bpm || "").trim();
  const parsedBpm = /^\d+(?:\.\d+)?$/.test(rawBpmStr) ? parseFloat(rawBpmStr) : 0;
  const bpm = Number.isFinite(metroBpm) && metroBpm >= 45 && metroBpm <= 220
    ? metroBpm
    : parsedBpm >= 45 && parsedBpm <= 220
      ? parsedBpm
      : 0;

  let count;
  let unit;
  let mode;
  if (bpm > 0) {
    const beatSec = 60 / bpm;
    count = Math.max(1, Math.ceil(remainingSec / beatSec));
    unit = count === 1 ? "tiempo" : "tiempos";
    mode = "beats";
  } else {
    count = Math.max(1, Math.ceil(remainingSec));
    unit = "seg";
    mode = "seconds";
  }

  return {
    active: true,
    count,
    unit,
    mode,
    isLong: gapTotal >= 4.0,
    remainingSec,
    gapTotal,
    progress: Math.max(0, Math.min(1, 1 - remainingSec / Math.max(0.1, gapTotal))),
    nextSection: nextSection || "",
  };
}

export function lookupPhonetic(phoneticsMap, lineText) {
  if (!phoneticsMap || !lineText) return null;
  if (phoneticsMap[lineText]) return phoneticsMap[lineText];
  const norm = (s) =>
    s
      .trim()
      .toLowerCase()
      .replace(/œ/g, "oe")
      .replace(/[,?!.;:]+/g, "")
      .replace(/[-–—]/g, " ")
      .replace(/\s+/g, " ");
  const target = norm(lineText);
  for (const [k, v] of Object.entries(phoneticsMap)) {
    if (norm(k) === target) return v;
  }
  return null;
}

export function buildLyricsFragment(lyrics, options = {}) {
  const {
    phoneticsMap = null,
    translationsMap = null,
    lineClass = "lyric-line",
    pauseClass = "lyric-pause",
    sectionClass = "lyric-section-tag",
    onSeekLine = null,
  } = options;

  const frag = document.createDocumentFragment();
  lyrics.forEach((item, idx) => {
    if (item.isSection) {
      const secDiv = document.createElement("div");
      secDiv.className = sectionClass;
      secDiv.dataset.idx = String(idx);
      const pill = document.createElement("span");
      pill.textContent = item.section || "";
      secDiv.appendChild(pill);
      frag.appendChild(secDiv);
      return;
    }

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

    const transText = lookupPhonetic(translationsMap, item.text);
    if (transText) {
      const transSpan = document.createElement("span");
      transSpan.className = "lyric-translation";
      transSpan.textContent = transText;
      btn.appendChild(transSpan);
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

  const nowMs = Date.now();
  const androidLite = document.documentElement.classList.contains("is-android");
  const instantScroll =
    forceScroll ||
    androidLite ||
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  let idx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (lyrics[i].isSection) continue;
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

    let activeSecIdx = -1;
    if (idx >= 0) {
      for (let i = idx; i >= 0; i--) {
        if (lyrics[i]?.isSection) {
          activeSecIdx = i;
          break;
        }
      }
    }
    if (container._prevSectionIdx !== activeSecIdx || forceScroll) {
      if (
        container._prevSectionIdx >= 0 &&
        container._prevSectionIdx !== activeSecIdx &&
        nodes[container._prevSectionIdx]
      ) {
        nodes[container._prevSectionIdx].classList.remove("is-current");
      }
      if (activeSecIdx >= 0 && nodes[activeSecIdx]) {
        nodes[activeSecIdx].classList.add("is-current");
      }
      container._prevSectionIdx = activeSecIdx;
    }

    if (idx >= 0 && nodes[idx] && (forceScroll || Date.now() > manualScrollUntil)) {
      const targetNode = nodes[idx];
      if (container.clientHeight > 0) {
        const cRect = container.getBoundingClientRect();
        const tRect = targetNode.getBoundingClientRect();
        const delta = (tRect.top - cRect.top) - container.clientHeight * centerRatio + tRect.height * 0.5;
        const dest = Math.max(0, container.scrollTop + delta);
        if (instantScroll) {
          container.scrollTo({ top: dest, behavior: "instant" });
          if (Math.abs(container.scrollTop - dest) > 2) container.scrollTop = dest;
        } else {
          container.scrollTo({ top: dest, behavior: "smooth" });
        }
      }
    } else if (idx === -1 && forceScroll && Date.now() > manualScrollUntil && container.scrollTop > 0) {
      container.scrollTo({ top: 0, behavior: "instant" });
      container.scrollTop = 0;
    }
  }

  // Smooth word-by-word highlight update on active line (dirty-checked via cached refs)
  const wordPaintDue =
    !androidLite || nowMs - (container._lastWordPaintMs || 0) >= 110;
  if (wordPaintDue && idx >= 0 && nodes[idx]) {
    if (androidLite) container._lastWordPaintMs = nowMs;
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
