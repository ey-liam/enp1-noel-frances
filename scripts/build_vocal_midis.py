import json
import math
import os
import re
import subprocess
import numpy as np
import imageio_ffmpeg
import mido

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
HIFI_AUDIO_DIR = os.path.join(PROJECT_DIR, "assets", "audio", "hifi")
DATA_DIR = os.path.join(PROJECT_DIR, "data")
CATALOG_PATH = os.path.join(DATA_DIR, "catalog.json")
LYRICS_DIR = os.path.join(DATA_DIR, "lyrics")
MIDI_JSON_DIR = os.path.join(DATA_DIR, "midi")
MIDI_FILE_DIR = os.path.join(PROJECT_DIR, "assets", "midi")

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

SR = 22050
WIN = 2048
HOP = 256  # 11.61 ms resolution
N_FFT = 4096
FPS = SR / HOP

# Exact pitch grid: quarter-semitones from MIDI 36 (C2) to 84 (C6)
PITCH_MIN = 36
PITCH_MAX = 84
STEP_ST = 0.25
MIDI_GRID = np.arange(PITCH_MIN, PITCH_MAX + 0.01, STEP_ST, dtype=np.float32)
N_PITCH = len(MIDI_GRID)
F0_GRID = 440.0 * (2.0 ** ((MIDI_GRID - 69.0) / 12.0))

NOTE_LATIN = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"]
MAJOR_PC = [0, 2, 4, 5, 7, 9, 11]
MINOR_PC = [0, 2, 3, 5, 7, 8, 10]
KEY_ROOTS = {
    "Do": 0, "C": 0,
    "Do#": 1, "C#": 1, "Reb": 1, "Db": 1,
    "Re": 2, "D": 2,
    "Re#": 3, "D#": 3, "Mib": 3, "Eb": 3,
    "Mi": 4, "E": 4,
    "Fa": 5, "F": 5,
    "Fa#": 6, "F#": 6, "Solb": 6, "Gb": 6,
    "Sol": 7, "G": 7,
    "Sol#": 8, "G#": 8, "Lab": 8, "Ab": 8,
    "La": 9, "A": 9,
    "La#": 10, "A#": 10, "Sib": 10, "Bb": 10,
    "Si": 11, "B": 11,
}

# Song configurations for the 7 requested main vocal songs ONLY (05-voila intentionally excluded)
TARGET_CONFIGS = {
    "02-vive-le-vent": {
        "mode": "solo_choir2",
        "lead_range": (55, 77),
        "back_range": (48, 79),
        "voices": [
            {"key": "lead", "label": "Voz principal", "short": "Principal", "role": "lead", "color": "#b8243a", "pan": 0.0, "program": 4, "defaultGain": 100},
            {"key": "choir_high", "label": "Coro agudo", "short": "Coro ag.", "role": "harmony", "color": "#286ba6", "pan": 0.24, "program": 52, "defaultGain": 88},
            {"key": "choir_low", "label": "Coro grave", "short": "Coro gr.", "role": "harmony", "color": "#486487", "pan": -0.24, "program": 53, "defaultGain": 88},
        ],
    },
    "03-enfant-tambour": {
        "mode": "solo_satb",
        "lead_range": (58, 76),
        "back_range": (38, 77),
        "voices": [
            {"key": "lead", "label": "Voz principal", "short": "Principal", "role": "lead", "color": "#b8243a", "pan": 0.0, "program": 4, "defaultGain": 100},
            {"key": "soprano", "label": "Soprano", "short": "Soprano", "role": "harmony", "color": "#1d70b8", "pan": 0.30, "program": 52, "defaultGain": 86},
            {"key": "alto", "label": "Alto", "short": "Alto", "role": "harmony", "color": "#38789e", "pan": 0.14, "program": 52, "defaultGain": 86},
            {"key": "tenor", "label": "Tenor", "short": "Tenor", "role": "harmony", "color": "#516e8a", "pan": -0.14, "program": 53, "defaultGain": 86},
            {"key": "bajo", "label": "Bajo", "short": "Bajo", "role": "harmony", "color": "#2f4b6e", "pan": -0.30, "program": 54, "defaultGain": 88},
        ],
    },
    "04-je-veux": {
        "mode": "solo_choir2",
        "lead_range": (52, 79),
        "back_range": (48, 81),
        "voices": [
            {"key": "lead", "label": "Voz principal", "short": "Principal", "role": "lead", "color": "#b8243a", "pan": 0.0, "program": 4, "defaultGain": 100},
            {"key": "back_high", "label": "Armonía aguda", "short": "Arm. aguda", "role": "harmony", "color": "#286ba6", "pan": 0.24, "program": 52, "defaultGain": 88},
            {"key": "back_low", "label": "Armonía grave", "short": "Arm. grave", "role": "harmony", "color": "#486487", "pan": -0.24, "program": 53, "defaultGain": 88},
        ],
    },
    "06-la-vie-en-rose": {
        "mode": "duet_choir2",
        "lead_range": (45, 76),
        "back_range": (48, 79),
        "default_duet_split": 61.5,
        "voices": [
            {"key": "lead_high", "label": "Voz 1 (Aguda)", "short": "Voz 1", "role": "lead", "color": "#b8243a", "pan": 0.12, "program": 4, "defaultGain": 100},
            {"key": "lead_low", "label": "Voz 2 (Grave)", "short": "Voz 2", "role": "lead2", "color": "#8c3b5e", "pan": -0.12, "program": 5, "defaultGain": 100},
            {"key": "back_high", "label": "Armonía aguda", "short": "Arm. aguda", "role": "harmony", "color": "#286ba6", "pan": 0.28, "program": 52, "defaultGain": 86},
            {"key": "back_low", "label": "Armonía grave", "short": "Arm. grave", "role": "harmony", "color": "#486487", "pan": -0.28, "program": 53, "defaultGain": 86},
        ],
    },
    "07-ces-mots-stupides": {
        "mode": "duet_choir2",
        "lead_range": (42, 74),
        "back_range": (45, 76),
        "default_duet_split": 57.5,
        "voices": [
            {"key": "lead_high", "label": "Voz 1 (Aguda)", "short": "Voz 1", "role": "lead", "color": "#b8243a", "pan": 0.12, "program": 4, "defaultGain": 100},
            {"key": "lead_low", "label": "Voz 2 (Grave)", "short": "Voz 2", "role": "lead2", "color": "#8c3b5e", "pan": -0.12, "program": 5, "defaultGain": 100},
            {"key": "back_high", "label": "Armonía aguda", "short": "Arm. aguda", "role": "harmony", "color": "#286ba6", "pan": 0.28, "program": 52, "defaultGain": 86},
            {"key": "back_low", "label": "Armonía grave", "short": "Arm. grave", "role": "harmony", "role": "harmony", "color": "#486487", "pan": -0.28, "program": 53, "defaultGain": 86},
        ],
    },
    "11-navidad-esquina": {
        "mode": "duet_choir2",
        "lead_range": (50, 79),
        "back_range": (48, 80),
        "default_duet_split": 63.5,
        "voices": [
            {"key": "lead_high", "label": "Voz 1 (Aguda)", "short": "Voz 1", "role": "lead", "color": "#b8243a", "pan": 0.12, "program": 4, "defaultGain": 100},
            {"key": "lead_low", "label": "Voz 2 (Grave)", "short": "Voz 2", "role": "lead2", "color": "#8c3b5e", "pan": -0.12, "program": 5, "defaultGain": 100},
            {"key": "choir_high", "label": "Coro agudo", "short": "Coro ag.", "role": "harmony", "color": "#286ba6", "pan": 0.28, "program": 52, "defaultGain": 88},
            {"key": "choir_low", "label": "Coro grave", "short": "Coro gr.", "role": "harmony", "color": "#486487", "pan": -0.28, "program": 53, "defaultGain": 88},
        ],
    },
    "12-burrito-sabanero": {
        "mode": "solo_choir2",
        "lead_range": (55, 79),
        "back_range": (48, 79),
        "voices": [
            {"key": "lead", "label": "Voz principal", "short": "Principal", "role": "lead", "color": "#b8243a", "pan": 0.0, "program": 4, "defaultGain": 100},
            {"key": "choir_high", "label": "Coro agudo", "short": "Coro ag.", "role": "harmony", "color": "#286ba6", "pan": 0.24, "program": 52, "defaultGain": 88},
            {"key": "choir_low", "label": "Coro grave", "short": "Coro gr.", "role": "harmony", "color": "#486487", "pan": -0.24, "program": 53, "defaultGain": 88},
        ],
    },
}
# Fix duplicate dict key typo safely
TARGET_CONFIGS["07-ces-mots-stupides"]["voices"][3] = {
    "key": "back_low", "label": "Armonía grave", "short": "Arm. grave", "role": "harmony", "color": "#486487", "pan": -0.28, "program": 53, "defaultGain": 86
}


def decode_flac_stereo(path):
    cmd = [FFMPEG, "-v", "error", "-i", path, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw, dtype=np.float32)
    n_pairs = len(arr) // 2
    return np.ascontiguousarray(arr[: n_pairs * 2].reshape(n_pairs, 2))


def parse_key_scale_pcs(key_str):
    if not key_str:
        return None
    m = re.match(r"^\s*([A-Za-z#b]+)\s+(mayor|menor)\b", key_str, re.IGNORECASE)
    if not m:
        return None
    root_tok = m.group(1)
    mode_tok = m.group(2).lower()
    root_pc = KEY_ROOTS.get(root_tok)
    if root_pc is None:
        return None
    base = MAJOR_PC if mode_tok == "mayor" else MINOR_PC
    return {(root_pc + pc) % 12 for pc in base}


def parse_lrc_lines(path):
    if not path or not os.path.isfile(path):
        return []
    lines = []
    with open(path, "r", encoding="utf-8") as f:
        for ln in f:
            m = re.match(r"\[(\d{1,3}):(\d{2}(?:\.\d+)?)\](.*)", ln.strip())
            if not m:
                continue
            t = int(m.group(1)) * 60 + float(m.group(2))
            txt = re.sub(r"<\d+:\d+(?:\.\d+)?>", "", m.group(3)).strip()
            lines.append((t, txt))
    lines.sort(key=lambda x: x[0])
    return lines


def compute_whitened_salience(mono, scale_pcs=None):
    """Vectorized chunked STFT -> whitened harmonic salience (n_frames x N_PITCH) and frame RMS."""
    mono = np.ascontiguousarray(mono, dtype=np.float32)
    n_samples = len(mono)
    nf = max(0, (n_samples - WIN) // HOP + 1)
    if nf == 0:
        return np.zeros((0, N_PITCH), dtype=np.float32), np.zeros(0, dtype=np.float32), np.zeros(0, dtype=np.float32)

    frames = np.lib.stride_tricks.as_strided(mono, shape=(nf, WIN), strides=(4 * HOP, 4))
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    win_fn = np.hanning(WIN).astype(np.float32)[None, :]

    freqs = np.fft.rfftfreq(N_FFT, 1.0 / SR)
    n_bins = len(freqs)
    low_cut = freqs < 65.0
    hi_cut = freqs > 5200.0
    high_cut_cent = (freqs >= 220.0) & (freqs <= 4200.0)

    # Precompute harmonic bin offsets
    harmonics = [(1, 1.00), (2, 0.88), (3, 0.76), (4, 0.62), (5, 0.48), (6, 0.36)]
    h_bins = []
    for h, wh in harmonics:
        b = np.round(h * F0_GRID * N_FFT / SR).astype(np.int32)
        valid = b < (n_bins - 1)
        b_clip = np.clip(b, 1, n_bins - 2)
        h_bins.append((wh, b_clip, valid))

    b1 = np.clip(np.round(F0_GRID * N_FFT / SR).astype(np.int32), 1, n_bins - 2)
    b3 = np.clip(np.round(3.0 * F0_GRID * N_FFT / SR).astype(np.int32), 1, n_bins - 2)

    sal = np.zeros((nf, N_PITCH), dtype=np.float32)
    centroid = np.zeros(nf, dtype=np.float32)

    idx_bins = np.arange(n_bins)
    lo_env = np.maximum(0, idx_bins - 15)
    hi_env = np.minimum(n_bins, idx_bins + 16)
    win_len = (hi_env - lo_env).astype(np.float32)[None, :]

    chunk = 1500
    for s0 in range(0, nf, chunk):
        s1 = min(nf, s0 + chunk)
        w = frames[s0:s1] * win_fn
        sp = np.abs(np.fft.rfft(w, n=N_FFT, axis=1)).astype(np.float32)
        # Spectral centroid for duet voice characterization
        sp_c = sp[:, high_cut_cent]
        f_c = freqs[high_cut_cent][None, :]
        centroid[s0:s1] = np.sum(sp_c * f_c, axis=1) / (np.sum(sp_c, axis=1) + 1e-6)

        cs = np.pad(np.cumsum(sp, axis=1), ((0, 0), (1, 0)))
        env = (cs[:, hi_env] - cs[:, lo_env]) / win_len
        sp_w = np.maximum(0.0, sp - 0.88 * env)
        sp_w[:, low_cut] = 0.0
        sp_w[:, hi_cut] = 0.0

        sc = np.zeros((s1 - s0, N_PITCH), dtype=np.float32)
        for wh, b_clip, valid in h_bins:
            v = np.maximum.reduce([sp_w[:, b_clip - 1], sp_w[:, b_clip], sp_w[:, b_clip + 1]])
            sc[:, valid] += wh * v[:, valid]

        e1 = np.maximum.reduce([sp_w[:, b1 - 1], sp_w[:, b1], sp_w[:, b1 + 1]])
        e3 = np.maximum.reduce([sp_w[:, b3 - 1], sp_w[:, b3], sp_w[:, b3 + 1]])
        odd_ratio = (1.18 * e1 + 0.82 * e3) / (sc + 1e-6)
        sc *= np.clip(odd_ratio * 2.25, 0.14, 1.0)
        sal[s0:s1] = sc

    if scale_pcs:
        rounded_pc = (np.round(MIDI_GRID).astype(np.int32)) % 12
        in_scale = np.array([1.07 if pc in scale_pcs else 1.0 for pc in rounded_pc], dtype=np.float32)
        sal *= in_scale[None, :]

    return sal, rms, centroid


def viterbi_single_voice(sal, active_mask, pitch_range=(40, 80), jump_penalty_per_st=0.045, octave_penalty=0.35):
    """Smooth monophonic pitch tracker avoiding octave jumps across voiced runs."""
    nf = len(sal)
    lo_idx = int(round((pitch_range[0] - PITCH_MIN) / STEP_ST))
    hi_idx = int(round((pitch_range[1] - PITCH_MIN) / STEP_ST))
    lo_idx = max(0, lo_idx)
    hi_idx = min(N_PITCH - 1, hi_idx)

    sub_sal = sal[:, lo_idx : hi_idx + 1]
    n_states = sub_sal.shape[1]
    out_midi = np.full(nf, np.nan, dtype=np.float32)

    # Precompute transition penalty matrix (n_states x n_states)
    states = np.arange(n_states, dtype=np.float32) * STEP_ST
    diff = np.abs(states[:, None] - states[None, :])
    trans = diff * jump_penalty_per_st
    # Extra penalty on sudden large jumps (> 5 st) and octave flips (~12 st)
    trans[diff > 5.0] += 0.18
    oct_mask = np.abs(diff - 12.0) <= 1.25
    trans[oct_mask] += octave_penalty

    # Process contiguous active segments separately
    i = 0
    while i < nf:
        if not active_mask[i]:
            i += 1
            continue
        j = i
        while j < nf and active_mask[j]:
            j += 1
        # Viterbi on [i:j]
        seg_len = j - i
        seg = sub_sal[i:j]
        row_max = np.maximum(np.max(seg, axis=1, keepdims=True), 1e-6)
        obs = seg / row_max

        if seg_len == 1:
            best_s = int(np.argmax(obs[0]))
            out_midi[i] = MIDI_GRID[lo_idx + best_s]
            i = j
            continue

        dp = np.zeros((seg_len, n_states), dtype=np.float32)
        back = np.zeros((seg_len, n_states), dtype=np.int16)
        dp[0] = obs[0]
        for t in range(1, seg_len):
            scores = dp[t - 1][:, None] - trans
            best_prev = np.argmax(scores, axis=0)
            dp[t] = scores[best_prev, np.arange(n_states)] + obs[t]
            back[t] = best_prev

        path = np.zeros(seg_len, dtype=np.int16)
        path[-1] = int(np.argmax(dp[-1]))
        for t in range(seg_len - 2, -1, -1):
            path[t] = back[t + 1, path[t + 1]]

        out_midi[i:j] = MIDI_GRID[lo_idx + path]
        i = j

    return out_midi


def peel_harmonics_from_sal(sal_row, pitch_midi, radius_st=1.0):
    """Attenuate pitch_midi and its octaves/suboctaves in salience vector so next simultaneous voice stands out."""
    out = sal_row.copy()
    for center in (pitch_midi, pitch_midi + 12.0, pitch_midi - 12.0, pitch_midi + 19.0):
        idx = np.abs(MIDI_GRID - center) <= radius_st
        out[idx] *= 0.08
    return out


def otsu_threshold_weighted(values):
    """Find optimal bimodal split threshold for alternating duet solo phrases."""
    if len(values) < 4:
        return float(np.median(values)) if len(values) else 60.0
    v = np.sort(values)
    best_t = float(np.median(v))
    best_var = -1.0
    for k in range(1, len(v)):
        if v[k] == v[k - 1]:
            continue
        t = 0.5 * (v[k - 1] + v[k])
        w0 = k / len(v)
        w1 = 1.0 - w0
        m0 = np.mean(v[:k])
        m1 = np.mean(v[k:])
        var_b = w0 * w1 * (m0 - m1) ** 2
        if var_b > best_var:
            best_var = var_b
            best_t = float(t)
    return best_t


def segment_notes_from_track(pitch_arr, rms_arr, song_dur, min_note_dur=0.09, merge_gap_sec=0.055):
    """Convert frame pitch trajectory + vocal RMS envelope into clean discrete [start, dur, midi, vel] notes."""
    nf = len(pitch_arr)
    if nf == 0:
        return []
    frame_sec = HOP / SR

    # 1) Smooth continuous runs with 5-frame median filter (~58ms) to kill consonant pitch scoops
    p_clean = pitch_arr.copy()
    i = 0
    while i < nf:
        if np.isnan(p_clean[i]):
            i += 1
            continue
        j = i
        while j < nf and not np.isnan(p_clean[j]):
            j += 1
        if j - i >= 5:
            raw_seg = p_clean[i:j].copy()
            for k in range(j - i):
                a = max(0, k - 2)
                b = min(j - i, k + 3)
                p_clean[i + k] = float(np.median(raw_seg[a:b]))
        i = j

    # 2) Compute vocal RMS onsets for syllable re-articulation on repeated notes (pa-ram-pam-pam, tuki-tuki)
    rms_db = 20.0 * np.log10(np.maximum(rms_arr, 1e-6))
    # Smooth RMS dB ~35ms (3 frames)
    k_sm = np.ones(3, dtype=np.float32) / 3.0
    rms_sm = np.convolve(rms_db, k_sm, mode="same")
    # Local dip followed by sharp rise (> 4.5 dB over 70ms) indicates re-articulated syllable
    rise_frames = max(3, int(round(0.065 / frame_sec)))
    reartic = np.zeros(nf, dtype=bool)
    for t in range(rise_frames + 1, nf - 2):
        if np.isnan(p_clean[t]):
            continue
        prev_min = np.min(rms_sm[max(0, t - rise_frames) : t + 1])
        next_max = np.max(rms_sm[t + 1 : min(nf, t + rise_frames + 1)])
        if next_max - prev_min >= 4.8 and rms_sm[t] <= prev_min + 1.2:
            # Ensure at least ~140ms since last reartic
            min_sep = int(round(0.14 / frame_sec))
            if not np.any(reartic[max(0, t - min_sep) : t]):
                reartic[t] = True

    # 3) Hysteresis note grouping
    notes = []
    cur_midi = None
    start_f = -1
    dev_count = 0
    dev_target = None

    def flush_note(end_f):
        nonlocal cur_midi, start_f
        if cur_midi is None or end_f <= start_f:
            cur_midi = None
            start_f = -1
            return
        t0 = max(0.0, start_f * frame_sec)
        t1 = min(song_dur, end_f * frame_sec)
        dur = t1 - t0
        if dur >= min_note_dur:
            seg_rms = float(np.percentile(rms_arr[start_f:end_f], 80))
            notes.append([t0, t1, int(cur_midi), seg_rms])
        cur_midi = None
        start_f = -1

    for t in range(nf):
        pt = p_clean[t]
        if np.isnan(pt):
            if cur_midi is not None:
                # Allow 1-2 frame tiny dropout if pitch resumes cleanly
                look = min(nf, t + 4)
                has_resume = False
                for k in range(t + 1, look):
                    if not np.isnan(p_clean[k]) and abs(p_clean[k] - cur_midi) <= 0.75:
                        has_resume = True
                        break
                if not has_resume:
                    flush_note(t)
                    dev_count = 0
                    dev_target = None
            continue

        if cur_midi is None:
            cur_midi = int(round(float(pt)))
            start_f = t
            dev_count = 0
            dev_target = None
            continue

        if reartic[t] and (t - start_f) * frame_sec >= 0.14:
            flush_note(t)
            cur_midi = int(round(float(pt)))
            start_f = t
            dev_count = 0
            dev_target = None
            continue

        if abs(float(pt) - cur_midi) > 0.68:
            cand = int(round(float(pt)))
            if dev_target is None or abs(cand - dev_target) <= 1:
                dev_target = cand if dev_target is None else dev_target
                dev_count += 1
            else:
                dev_target = cand
                dev_count = 1
            if dev_count >= 5:  # ~58ms sustained pitch change -> new note
                cut_f = max(start_f + 1, t - dev_count + 1)
                flush_note(cut_f)
                cur_midi = int(round(float(pt)))
                start_f = cut_f
                dev_count = 0
                dev_target = None
        else:
            dev_count = 0
            dev_target = None

    if cur_midi is not None:
        flush_note(nf)

    if not notes:
        return []

    # 4) Merge tiny gaps of the exact same MIDI note without rearticulation
    merged = [notes[0]]
    for n in notes[1:]:
        prev = merged[-1]
        gap = n[0] - prev[1]
        if n[2] == prev[2] and 0.0 <= gap <= merge_gap_sec:
            prev[1] = n[1]
            prev[3] = max(prev[3], n[3])
        else:
            merged.append(n)

    # 5) Map RMS dynamically to velocity 52..114
    rms_vals = np.array([n[3] for n in merged], dtype=np.float32)
    r_lo = float(np.percentile(rms_vals, 10))
    r_hi = max(r_lo + 1e-5, float(np.percentile(rms_vals, 95)))
    clean_notes = []
    for t0, t1, midi_val, r_val in merged:
        norm_v = (math.log10(max(r_val, 1e-6)) - math.log10(max(r_lo, 1e-6))) / (
            math.log10(r_hi) - math.log10(max(r_lo, 1e-6)) + 1e-6
        )
        vel = int(round(56 + max(0.0, min(1.0, norm_v)) * 56))
        s_r = round(float(t0), 3)
        d_r = round(float(t1 - t0), 3)
        if d_r >= 0.085 and PITCH_MIN <= midi_val <= PITCH_MAX:
            clean_notes.append([s_r, d_r, midi_val, vel])
    return clean_notes


def extract_duet_lead_tracks(lead_stereo, sal_back, rms_back, track_cfg, scale_pcs, lrc_lines):
    lead_mid = 0.5 * (lead_stereo[:, 0] + lead_stereo[:, 1])
    sal_l, rms_l, cent_l = compute_whitened_salience(lead_mid, scale_pcs)
    nf = len(rms_l)
    r95 = float(np.percentile(rms_l, 95)) if nf else 0.05
    act_thr = max(0.009, 0.095 * r95)
    act_l = rms_l >= act_thr

    # Trim isolated micro noise spikes (< 70ms)
    # Primary monophonic pitch tracker
    p_lo, p_hi = track_cfg["lead_range"]
    p1 = viterbi_single_voice(sal_l, act_l, pitch_range=(p_lo, p_hi))

    # Secondary simultaneous vocal check (harmonic peeling inside lead + strong partner in back Mid)
    p2 = np.full(nf, np.nan, dtype=np.float32)
    lo_idx = max(0, int(round((p_lo - PITCH_MIN) / STEP_ST)))
    hi_idx = min(N_PITCH - 1, int(round((p_hi - PITCH_MIN) / STEP_ST)))
    b95 = float(np.percentile(rms_back, 95)) if len(rms_back) else 0.02

    for t in range(nf):
        if np.isnan(p1[t]):
            continue
        m1 = float(p1[t])
        s1_idx = int(round((m1 - PITCH_MIN) / STEP_ST))
        s1_val = float(sal_l[t, s1_idx]) if 0 <= s1_idx < N_PITCH else 1.0

        peeled = peel_harmonics_from_sal(sal_l[t], m1, radius_st=1.2)
        sub = peeled[lo_idx : hi_idx + 1]
        j2 = int(np.argmax(sub))
        m2 = float(MIDI_GRID[lo_idx + j2])
        diff = abs(m2 - m1)
        if sub[j2] >= 0.44 * s1_val and diff >= 3.0 and abs(diff - 12.0) >= 1.5:
            p2[t] = m2
        elif t < len(rms_back) and rms_back[t] >= max(0.014, 0.35 * rms_l[t], 0.25 * b95):
            # Duet partner singing in back stem in close harmony (3rd..6th)
            peeled_b = peel_harmonics_from_sal(sal_back[t], m1, radius_st=1.2)
            sub_b = peeled_b[lo_idx : hi_idx + 1]
            jb = int(np.argmax(sub_b))
            mb = float(MIDI_GRID[lo_idx + jb])
            b_max = max(float(np.max(sal_back[t])), 1e-6)
            if sub_b[jb] >= 0.55 * b_max and 2.8 <= abs(mb - m1) <= 9.5:
                p2[t] = mb

    # Keep p2 only when continuously present for >= 120ms (~10 frames) to avoid isolated artifacts
    i = 0
    while i < nf:
        if np.isnan(p2[i]):
            i += 1
            continue
        j = i
        while j < nf and not np.isnan(p2[j]):
            j += 1
        if j - i < 10:
            p2[i:j] = np.nan
        i = j

    # Phrase segmentation using rests >= 180ms OR LRC boundaries to assign solo phrases cleanly to Voz 1 vs Voz 2
    gap_frames = int(round(0.20 / (HOP / SR)))
    lrc_breaks = set(int(round(t0 * FPS)) for t0, txt in lrc_lines if txt)

    # Identify solo regions where p2 is mostly NaN
    phrases = []
    cur_start = None
    last_act = -999
    for t in range(nf):
        if not np.isnan(p1[t]):
            if cur_start is None:
                cur_start = t
            elif (t - last_act > gap_frames) or (t in lrc_breaks and t - cur_start >= 15):
                phrases.append((cur_start, last_act + 1))
                cur_start = t
            last_act = t
    if cur_start is not None:
        phrases.append((cur_start, last_act + 1))

    phrase_meds = []
    for a, b in phrases:
        vals = p1[a:b]
        valid = vals[~np.isnan(vals)]
        has_sim = np.sum(~np.isnan(p2[a:b])) >= 0.35 * max(1, len(valid))
        if len(valid) >= 4 and not has_sim:
            phrase_meds.append(float(np.median(valid)))

    split_pitch = otsu_threshold_weighted(phrase_meds) if len(phrase_meds) >= 6 else track_cfg["default_duet_split"]
    split_pitch = max(track_cfg["default_duet_split"] - 4.0, min(track_cfg["default_duet_split"] + 4.0, split_pitch))

    high_arr = np.full(nf, np.nan, dtype=np.float32)
    low_arr = np.full(nf, np.nan, dtype=np.float32)

    for a, b in phrases:
        vals1 = p1[a:b]
        vals2 = p2[a:b]
        sim_mask = ~np.isnan(vals1) & ~np.isnan(vals2)
        if np.sum(sim_mask) >= 10:
            for t in range(a, b):
                if not np.isnan(p1[t]) and not np.isnan(p2[t]):
                    high_arr[t] = max(p1[t], p2[t])
                    low_arr[t] = min(p1[t], p2[t])
                elif not np.isnan(p1[t]):
                    if p1[t] >= split_pitch:
                        high_arr[t] = p1[t]
                    else:
                        low_arr[t] = p1[t]
        else:
            valid = vals1[~np.isnan(vals1)]
            if len(valid) == 0:
                continue
            med = float(np.median(valid))
            if med >= split_pitch:
                high_arr[a:b] = p1[a:b]
            else:
                low_arr[a:b] = p1[a:b]

    return high_arr, low_arr, rms_l, p1


def extract_backing_salience(back_stereo, scale_pcs):
    b_l = back_stereo[:, 0]
    b_r = back_stereo[:, 1]
    b_mid = 0.5 * (b_l + b_r)
    b_side = 0.5 * (b_l - b_r)

    sal_l, rms_l, _ = compute_whitened_salience(b_l, scale_pcs)
    sal_r, rms_r, _ = compute_whitened_salience(b_r, scale_pcs)
    sal_m, rms_m, _ = compute_whitened_salience(b_mid, scale_pcs)
    sal_s, _, _ = compute_whitened_salience(b_side, scale_pcs)

    sal_comb = np.maximum.reduce([sal_l, sal_r, sal_m, 0.92 * sal_s])
    rms_comb = np.sqrt(0.5 * (rms_l ** 2 + rms_r ** 2))
    return sal_comb, rms_comb


def extract_poly_band(sal_back, rms_back, lead_p1, lead_rms, pitch_range, k_max, suppress_lead_bleed=True):
    """Extract up to k_max simultaneous backing vocal candidates per active frame."""
    nf = len(rms_back)
    b95 = float(np.percentile(rms_back, 95)) if nf else 0.02
    rms_thr = max(0.0045, 0.14 * b95)
    lo_idx = max(0, int(round((pitch_range[0] - PITCH_MIN) / STEP_ST)))
    hi_idx = min(N_PITCH - 1, int(round((pitch_range[1] - PITCH_MIN) / STEP_ST)))

    frame_pitches = []
    for t in range(nf):
        if rms_back[t] < rms_thr:
            frame_pitches.append([])
            continue
        row = sal_back[t].copy()
        row[:lo_idx] = 0.0
        row[hi_idx + 1 :] = 0.0

        # Gently suppress weak exact-unison lead bleed unless backing choir is genuinely strong at that instant
        if suppress_lead_bleed and t < len(lead_p1) and not np.isnan(lead_p1[t]):
            lr = float(lead_rms[t])
            if rms_back[t] < 0.22 * max(lr, 1e-4):
                m_lead = float(lead_p1[t])
                idx_u = np.abs(MIDI_GRID - m_lead) <= 0.75
                row[idx_u] *= 0.35

        row_max = float(np.max(row))
        if row_max <= 1e-5:
            frame_pitches.append([])
            continue

        peaks = []
        work = row.copy()
        for pk_i in range(k_max):
            idx_pk = int(np.argmax(work))
            val = float(work[idx_pk])
            thresh = 0.34 * row_max if pk_i > 0 else 0.0
            if val <= thresh or val <= 1e-5:
                break
            m = float(MIDI_GRID[idx_pk])
            if all(abs(m - pm) >= 2.75 for pm in peaks):
                peaks.append(m)
            # Zero local neighborhood + octaves in work copy for iterative peeling
            work = peel_harmonics_from_sal(work, m, radius_st=1.4)
            work[max(0, idx_pk - 10) : min(N_PITCH, idx_pk + 11)] = 0.0

        peaks.sort()
        frame_pitches.append(peaks)
    return frame_pitches


def assign_satb_voices(frame_pitches, rms_back):
    """Assign backing chords on L'Enfant Au Tambour cleanly to Bajo, Tenor, Alto, Soprano."""
    nf = len(frame_pitches)
    # Ranges & comfortable centers per choir section
    bands = [
        ("bajo", 38.0, 53.5, 45.5),
        ("tenor", 48.0, 60.5, 54.0),
        ("alto", 55.5, 67.5, 61.5),
        ("soprano", 62.5, 78.0, 69.0),
    ]
    tracks = {b[0]: np.full(nf, np.nan, dtype=np.float32) for b in bands}
    prev_val = {b[0]: b[3] for b in bands}

    for t in range(nf):
        pks = frame_pitches[t]
        if not pks:
            continue
        # Match sorted pks strictly ascending to ordered bands maximizing closeness to band range + temporal continuity
        used_bands = set()
        # Sort candidates by clearest fit
        assignments = {}
        # Enumerate valid ordered subsets of 4 bands for len(pks) <= 4
        from itertools import combinations
        k = min(len(pks), 4)
        best_cost = 1e9
        best_map = None
        for comb in combinations(range(4), k):
            cost = 0.0
            for pi, bi in enumerate(comb):
                bname, blo, bhi, bmid = bands[bi]
                m = pks[pi]
                out_pen = 0.0
                if m < blo:
                    out_pen = (blo - m) * 4.0
                elif m > bhi:
                    out_pen = (m - bhi) * 4.0
                cont_pen = min(8.0, abs(m - prev_val[bname])) * 0.35
                mid_pen = abs(m - bmid) * 0.12
                cost += out_pen + cont_pen + mid_pen
            if cost < best_cost:
                best_cost = cost
                best_map = comb
        if best_map is not None:
            for pi, bi in enumerate(best_map):
                bname = bands[bi][0]
                tracks[bname][t] = pks[pi]
                prev_val[bname] = 0.7 * pks[pi] + 0.3 * prev_val[bname]
    return tracks


def assign_two_choir_voices(frame_pitches, rms_back):
    """Assign 1-2 backing harmonies into High and Low choir parts with continuity."""
    nf = len(frame_pitches)
    all_pts = [p for pks in frame_pitches for p in pks]
    med_split = float(np.median(all_pts)) if all_pts else 63.0
    hi_arr = np.full(nf, np.nan, dtype=np.float32)
    lo_arr = np.full(nf, np.nan, dtype=np.float32)
    prev_hi = med_split + 3.0
    prev_lo = med_split - 3.0

    for t in range(nf):
        pks = frame_pitches[t]
        if not pks:
            continue
        if len(pks) >= 2:
            # Lowest and highest distinct voices
            p_lo_v = pks[0]
            p_hi_v = pks[-1]
            lo_arr[t] = p_lo_v
            hi_arr[t] = p_hi_v
            prev_lo = 0.65 * p_lo_v + 0.35 * prev_lo
            prev_hi = 0.65 * p_hi_v + 0.35 * prev_hi
        else:
            m = pks[0]
            if m >= med_split + 1.5:
                hi_arr[t] = m
                prev_hi = 0.65 * m + 0.35 * prev_hi
            elif m <= med_split - 1.5:
                lo_arr[t] = m
                prev_lo = 0.65 * m + 0.35 * prev_lo
            elif abs(m - prev_hi) <= abs(m - prev_lo):
                hi_arr[t] = m
                prev_hi = 0.65 * m + 0.35 * prev_hi
            else:
                lo_arr[t] = m
                prev_lo = 0.65 * m + 0.35 * prev_lo
    return hi_arr, lo_arr


def write_standard_midi_file(out_mid_path, track_title, bpm, voices_data):
    """Export Format 1 .mid file with sample-accurate tempo mapping matching audio t=0."""
    tpb = 480
    safe_bpm = max(45.0, min(200.0, float(bpm or 100.0)))
    tempo_us = mido.bpm2tempo(safe_bpm)

    mid = mido.MidiFile(type=1, ticks_per_beat=tpb)
    meta_tr = mido.MidiTrack()
    meta_tr.append(mido.MetaMessage("track_name", name=track_title[:64], time=0))
    meta_tr.append(mido.MetaMessage("set_tempo", tempo=tempo_us, time=0))
    meta_tr.append(mido.MetaMessage("time_signature", numerator=4, denominator=4, time=0))
    meta_tr.append(mido.MetaMessage("end_of_track", time=0))
    mid.tracks.append(meta_tr)

    for ch_idx, v in enumerate(voices_data):
        ch = ch_idx if ch_idx < 9 else ch_idx + 1  # skip GM drum ch 9
        tr = mido.MidiTrack()
        tr.append(mido.MetaMessage("track_name", name=v["label"][:48], time=0))
        tr.append(mido.Message("program_change", channel=ch, program=int(v["program"]), time=0))

        events = []
        for s_sec, d_sec, pitch, vel in v["notes"]:
            t_on = int(round(mido.second2tick(s_sec, tpb, tempo_us)))
            t_off = int(round(mido.second2tick(s_sec + d_sec, tpb, tempo_us)))
            if t_off <= t_on:
                t_off = t_on + 12
            events.append((t_on, 1, pitch, vel))
            events.append((t_off, 0, pitch, 0))
        events.sort(key=lambda e: (e[0], e[1]))

        cur_tick = 0
        for abs_t, is_on, pitch, vel in events:
            delta = max(0, abs_t - cur_tick)
            cur_tick += delta
            if is_on:
                tr.append(mido.Message("note_on", channel=ch, note=int(pitch), velocity=int(vel), time=delta))
            else:
                tr.append(mido.Message("note_off", channel=ch, note=int(pitch), velocity=0, time=delta))
        tr.append(mido.MetaMessage("end_of_track", time=0))
        mid.tracks.append(tr)

    mid.save(out_mid_path)


def format_note_name(midi):
    return f"{NOTE_LATIN[int(midi) % 12]}{int(midi) // 12 - 1}"


def process_song(track_entry, cfg):
    tid = track_entry["id"]
    hifi_dir = os.path.join(HIFI_AUDIO_DIR, tid)
    lead_path = os.path.join(hifi_dir, "lead.flac")
    back_path = os.path.join(hifi_dir, "back.flac")
    if not os.path.isfile(lead_path) or not os.path.isfile(back_path):
        raise FileNotFoundError(f"Missing lossless stems for {tid}: {hifi_dir}")

    lead_st = decode_flac_stereo(lead_path)
    back_st = decode_flac_stereo(back_path)
    song_dur = float(track_entry.get("duration") or len(lead_st) / SR)
    scale_pcs = parse_key_scale_pcs(track_entry.get("key"))
    lrc_lines = parse_lrc_lines(os.path.join(PROJECT_DIR, track_entry["lrc"])) if track_entry.get("lrc") else []

    sal_back, rms_back = extract_backing_salience(back_st, scale_pcs)
    mode = cfg["mode"]

    voices_notes = {}
    if mode.startswith("solo"):
        lead_mono = 0.5 * (lead_st[:, 0] + lead_st[:, 1])
        sal_l, rms_l, _ = compute_whitened_salience(lead_mono, scale_pcs)
        r95 = float(np.percentile(rms_l, 95)) if len(rms_l) else 0.05
        act_l = rms_l >= max(0.009, 0.095 * r95)
        p_lead = viterbi_single_voice(sal_l, act_l, pitch_range=cfg["lead_range"])
        voices_notes["lead"] = segment_notes_from_track(p_lead, rms_l, song_dur)
        ref_lead_p = p_lead
        ref_lead_rms = rms_l
    else:
        p_hi, p_lo, rms_l, ref_lead_p = extract_duet_lead_tracks(
            lead_st, sal_back, rms_back, cfg, scale_pcs, lrc_lines
        )
        ref_lead_rms = rms_l
        hi_key = cfg["voices"][0]["key"]
        lo_key = cfg["voices"][1]["key"]
        voices_notes[hi_key] = segment_notes_from_track(p_hi, rms_l, song_dur)
        voices_notes[lo_key] = segment_notes_from_track(p_lo, rms_l, song_dur)

    if mode == "solo_satb":
        poly_pks = extract_poly_band(
            sal_back, rms_back, ref_lead_p, ref_lead_rms, cfg["back_range"], k_max=4, suppress_lead_bleed=False
        )
        satb = assign_satb_voices(poly_pks, rms_back)
        for vkey in ("soprano", "alto", "tenor", "bajo"):
            voices_notes[vkey] = segment_notes_from_track(satb[vkey], rms_back, song_dur)
    else:
        poly_pks = extract_poly_band(
            sal_back, rms_back, ref_lead_p, ref_lead_rms, cfg["back_range"], k_max=2, suppress_lead_bleed=True
        )
        b_hi, b_lo = assign_two_choir_voices(poly_pks, rms_back)
        b_hi_key = cfg["voices"][-2]["key"]
        b_lo_key = cfg["voices"][-1]["key"]
        voices_notes[b_hi_key] = segment_notes_from_track(b_hi, rms_back, song_dur)
        voices_notes[b_lo_key] = segment_notes_from_track(b_lo, rms_back, song_dur)

    voices_out = []
    for vdef in cfg["voices"]:
        notes = voices_notes.get(vdef["key"], [])
        if len(notes) < 20:
            raise RuntimeError(f"Insufficient notes ({len(notes)}) extracted for {tid}:{vdef['key']}")
        voices_out.append({
            "key": vdef["key"],
            "label": vdef["label"],
            "short": vdef["short"],
            "role": vdef["role"],
            "color": vdef["color"],
            "pan": vdef["pan"],
            "program": vdef["program"],
            "defaultGain": vdef["defaultGain"],
            "notes": notes,
        })

    # Write .mid and .json
    mid_rel = f"assets/midi/{tid}.mid"
    json_rel = f"data/midi/{tid}.json"
    write_standard_midi_file(
        os.path.join(PROJECT_DIR, mid_rel),
        track_entry["title"],
        track_entry.get("analysis", {}).get("bpm") or 100.0,
        voices_out,
    )

    json_payload = {
        "id": tid,
        "title": track_entry["title"],
        "bpm": track_entry.get("analysis", {}).get("bpm") or 100.0,
        "key": track_entry.get("key") or "",
        "midFile": mid_rel,
        "voices": [
            {
                "key": v["key"],
                "label": v["label"],
                "short": v["short"],
                "role": v["role"],
                "color": v["color"],
                "pan": v["pan"],
                "defaultGain": v["defaultGain"],
                "notes": v["notes"],
            }
            for v in voices_out
        ],
    }
    with open(os.path.join(PROJECT_DIR, json_rel), "w", encoding="utf-8", newline="\n") as f:
        json.dump(json_payload, f, ensure_ascii=False, separators=(",", ":"))

    catalog_meta = {
        "src": json_rel,
        "mid": mid_rel,
        "voiceCount": len(voices_out),
        "voices": [
            {
                "key": v["key"],
                "label": v["label"],
                "short": v["short"],
                "role": v["role"],
                "color": v["color"],
                "noteCount": len(v["notes"]),
            }
            for v in voices_out
        ],
    }
    return catalog_meta, voices_out


def main():
    os.makedirs(MIDI_JSON_DIR, exist_ok=True)
    os.makedirs(MIDI_FILE_DIR, exist_ok=True)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    track_map = {t["id"]: t for t in catalog["tracks"]}

    print("Extracting synchronized multi-voice vocal & harmony MIDI guides for 7 songs (excluding 05-voila)...")
    for tid in catalog["tracks"]:
        if tid["id"] not in TARGET_CONFIGS:
            tid.pop("midi", None)
    for it in catalog.get("interludes", []):
        it.pop("midi", None)

    summary_rows = []
    for tid, cfg in TARGET_CONFIGS.items():
        if tid not in track_map:
            raise KeyError(f"Track {tid} missing in catalog.json")
        entry = track_map[tid]
        cat_meta, voices_out = process_song(entry, cfg)
        entry["midi"] = cat_meta
        voice_stats = ", ".join(
            f"{v['label']}={len(v['notes'])}({format_note_name(min(n[2] for n in v['notes']))}..{format_note_name(max(n[2] for n in v['notes']))})"
            for v in voices_out
        )
        summary_rows.append(f"  {tid:22s} | voices={len(voices_out)} | {voice_stats}")
        print(summary_rows[-1], flush=True)

    # Ensure 05-voila strictly has no midi metadata
    assert "midi" not in track_map["05-voila"], "05-voila must remain excluded from MIDI generation"

    with open(CATALOG_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)

    print("\nCompleted 7 vocal & harmony MIDI guides + updated data/catalog.json cleanly!")


if __name__ == "__main__":
    main()
