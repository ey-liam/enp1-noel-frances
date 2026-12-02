"""
Align LRC line and word-level timestamps (<mm:ss.xx>) against actual vocal stems (lead + back).
Covers the 10 multi-stem vocal songs (02, 03, 04, 05, 06, 07, 08, 10, 11, 12).
"""
import json
import os
import re
import subprocess
import sys
import numpy as np

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import build_v8 as bv

FFMPEG = bv.pa.FFMPEG
LINE_RE = re.compile(r"^\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\](.*)$")
WORD_RE = re.compile(r"<\d{1,3}:\d{2}(?:\.\d{1,3})?>")


def fmt_ts(sec):
    sec = max(0.0, float(sec))
    cs = int(round(sec * 100.0))
    mins = cs // 6000
    cs %= 6000
    secs = cs // 100
    rem = cs % 100
    return f"{mins:02d}:{secs:02d}.{rem:02d}"


def decode_env_10ms(path, sr=8000):
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    y = np.frombuffer(raw, dtype=np.float32)
    hop = sr // 100
    n = len(y) // hop
    if n <= 0:
        return np.array([-80.0]), 0.01
    rms = np.sqrt(np.mean(y[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    return 20.0 * np.log10(rms), 0.01


def extract_bursts(comb, gate, i0, i1, dt):
    act = comb[i0:i1] > gate
    bursts = []
    in_b = False
    b0 = 0
    for k, v in enumerate(act):
        if v and not in_b:
            in_b = True
            b0 = k
        elif not v and in_b:
            in_b = False
            if (k - b0) * dt >= 0.08:
                ta, tb = (i0 + b0) * dt, (i0 + k) * dt
                if bursts and ta - bursts[-1][1] < 0.14:
                    bursts[-1] = (bursts[-1][0], tb)
                else:
                    bursts.append((ta, tb))
    if in_b and (len(act) - b0) * dt >= 0.08:
        ta, tb = (i0 + b0) * dt, i1 * dt
        if bursts and ta - bursts[-1][1] < 0.14:
            bursts[-1] = (bursts[-1][0], tb)
        else:
            bursts.append((ta, tb))
    return bursts


def distribute_words_across_bursts(tokens, bursts, win_start, win_end):
    if not tokens:
        return []
    if not bursts:
        est = max(0.7, min(4.8, len(" ".join(tokens)) * 0.085))
        b_start = win_start
        b_end = min(win_end, b_start + est)
        bursts = [(b_start, max(b_start + 0.5, b_end))]

    # Map total active duration across bursts, skipping inter-burst silences!
    total_act = sum(max(0.12, b - a) for a, b in bursts)
    weights = [max(1.5, len(re.sub(r"[^\w]", "", w)) + 0.8) for w in tokens]
    total_w = sum(weights) or 1.0

    def map_pos(frac):
        target = max(0.0, min(total_act, frac * total_act))
        acc = 0.0
        for a, b in bursts:
            d = max(0.12, b - a)
            if acc + d >= target or (a, b) == bursts[-1]:
                return min(b, a + (target - acc))
            acc += d
        return bursts[-1][1]

    out = []
    w_acc = 0.0
    for i, tok in enumerate(tokens):
        t0 = map_pos(w_acc / total_w)
        if i > 0 and t0 < out[-1][1] + 0.03:
            t0 = min(win_end - 0.05, out[-1][1] + 0.03)
        w_acc += weights[i]
        out.append((tok, t0))
    return out


def align_song(track):
    lrc_rel = track.get("lrc")
    if not lrc_rel:
        return
    lrc_path = os.path.join(PROJECT_DIR, lrc_rel)
    if not os.path.isfile(lrc_path):
        return

    stems = {s["key"]: os.path.join(PROJECT_DIR, s["src"].split("?")[0]) for s in track.get("stems", [])}
    if "lead" not in stems:
        return

    db_l, dt = decode_env_10ms(stems["lead"])
    if "back" in stems and os.path.isfile(stems["back"]):
        db_b, _ = decode_env_10ms(stems["back"])
        L = min(len(db_l), len(db_b))
        comb = np.maximum(db_l[:L], db_b[:L])
    else:
        L = len(db_l)
        comb = db_l

    loud = comb[comb > -46.0]
    p75 = float(np.percentile(loud, 75)) if len(loud) else -20.0
    gate = max(-42.0, p75 - 19.0)
    dur_s = L * dt

    # Read idempotently (strip prior <...> tags)
    entries = []
    with open(lrc_path, "r", encoding="utf-8-sig") as f:
        for raw in f:
            s = raw.strip()
            if not s:
                continue
            m = LINE_RE.match(s)
            if not m:
                continue
            ts = int(m.group(1)) * 60.0 + int(m.group(2)) + (int(m.group(3)) / (10 ** len(m.group(3))) if m.group(3) else 0.0)
            txt = WORD_RE.sub("", m.group(4)).strip()
            entries.append([ts, txt])
    entries.sort(key=lambda x: x[0])

    # Snap line starts to real vocal onset within [-0.30s, +0.60s] when starting after silence
    aligned_starts = [e[0] for e in entries]
    for i, (ts, txt) in enumerate(entries):
        if not txt:
            continue
        prev_bound = (aligned_starts[i - 1] + 0.35) if i > 0 else 0.0
        next_bound = (entries[i + 1][0] - 0.35) if i + 1 < len(entries) else dur_s
        i_ts = min(L - 1, max(0, int(round(ts / dt))))
        if comb[i_ts] <= gate:
            # Look forward first up to +0.60s for clean vocal entrance
            win_fwd = min(L, int((min(next_bound, ts + 0.60)) / dt))
            found = None
            for k in range(i_ts, win_fwd):
                if comb[k] > gate:
                    found = k * dt
                    break
            if found is None:
                # Look slightly back [-0.30s, 0] for an earlier onset after pause
                win_bwd = max(0, int(max(prev_bound, ts - 0.30) / dt))
                for k in range(i_ts, win_bwd, -1):
                    if comb[k] > gate and (k == 0 or comb[k - 1] <= gate):
                        found = k * dt
                        break
            if found is not None and prev_bound <= found <= next_bound:
                aligned_starts[i] = round(found, 2)

    out_lines = []
    for i, (_, txt) in enumerate(entries):
        ts = aligned_starts[i]
        if not txt:
            out_lines.append(f"[{fmt_ts(ts)}] ")
            continue
        nxt = aligned_starts[i + 1] if i + 1 < len(entries) else min(dur_s, ts + 6.0)
        win_end = max(ts + 0.45, nxt - 0.05)
        i0 = min(L - 1, max(0, int(ts / dt)))
        i1 = min(L, max(i0 + 1, int(win_end / dt)))
        bursts = extract_bursts(comb, gate, i0, i1, dt)

        # Keep bursts realistic relative to text length + instrumental rests
        tokens = txt.split()
        tagged = distribute_words_across_bursts(tokens, bursts, ts, win_end)
        line_t = round(tagged[0][1], 2) if bursts and tagged[0][1] > ts else round(ts, 2)
        if i > 0 and line_t < aligned_starts[i - 1] + 0.25:
            line_t = round(ts, 2)
        aligned_starts[i] = line_t
        if tagged and tagged[0][1] < line_t:
            tagged[0] = (tagged[0][0], line_t)
        body = " ".join(f"<{fmt_ts(wt)}>{tok}" for tok, wt in tagged)
        out_lines.append(f"[{fmt_ts(line_t)}] {body}")

    with open(lrc_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out_lines) + "\n")
    print(f"Aligned {track['id']:22s} ({len(out_lines)} lines)")


def main():
    cat_path = os.path.join(PROJECT_DIR, "data", "catalog.json")
    with open(cat_path, "r", encoding="utf-8") as f:
        cat = json.load(f)
    for t in cat["tracks"]:
        if t["id"][:2].isdigit() and t["id"] != "01-nutcracker" and t.get("lrc"):
            align_song(t)


if __name__ == "__main__":
    main()
