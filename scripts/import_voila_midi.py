import json
import os
import subprocess
import numpy as np
import imageio_ffmpeg
import mido

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_MID = r"C:\Users\liamc\Music\Voilà (Live) Voice.mid"
LEAD_MP3 = os.path.join(PROJECT_DIR, "assets", "audio", "mp3", "05-voila", "lead.mp3")
CATALOG_PATH = os.path.join(PROJECT_DIR, "data", "catalog.json")
OUT_JSON = os.path.join(PROJECT_DIR, "data", "midi", "05-voila.json")
OUT_MID = os.path.join(PROJECT_DIR, "assets", "midi", "05-voila.mid")


def load_mono(path, sr=16000):
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    proc = subprocess.run(
        [ffmpeg, "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    )
    return np.frombuffer(proc.stdout, dtype=np.float32)


def analyze_vocals(sig, sr=16000):
    hop = 160  # 10 ms
    win = 1024
    nframes = (len(sig) - win) // hop
    rms = np.zeros(nframes, dtype=np.float32)
    f0_midi = np.full(nframes, np.nan, dtype=np.float32)
    f0_conf = np.zeros(nframes, dtype=np.float32)
    window = np.hanning(win).astype(np.float32)
    min_lag = int(sr / 1100)
    max_lag = int(sr / 80)

    for i in range(nframes):
        s = i * hop
        frame = sig[s : s + win]
        r = float(np.sqrt(np.mean(frame * frame)) + 1e-9)
        rms[i] = 20.0 * np.log10(r)
        if rms[i] < -48.0:
            continue
        fw = frame * window
        spec = np.fft.rfft(fw, n=2048)
        ac = np.fft.irfft(spec * np.conj(spec), n=2048)[: max_lag + 1]
        if ac[0] <= 1e-12:
            continue
        ac /= ac[0]
        seg = ac[min_lag : max_lag + 1]
        k = int(np.argmax(seg))
        conf = float(seg[k])
        if conf > 0.35:
            lag = float(k + min_lag)
            if 0 < k < len(seg) - 1:
                y0, y1, y2 = float(seg[k - 1]), float(seg[k]), float(seg[k + 1])
                denom = y0 - 2.0 * y1 + y2
                if abs(denom) > 1e-9:
                    lag += 0.5 * (y0 - y2) / denom
            freq = sr / lag
            f0_midi[i] = 69.0 + 12.0 * np.log2(freq / 440.0)
            f0_conf[i] = conf

    return rms, f0_midi, f0_conf, nframes


def extract_midi_notes(mid_path):
    mf = mido.MidiFile(mid_path)
    tpb = mf.ticks_per_beat

    # Collect tempo map across all tracks (typically Track 0 in Type 1)
    tempo_events = []
    for tr in mf.tracks:
        t_tick = 0
        for msg in tr:
            t_tick += msg.time
            if msg.type == "set_tempo":
                tempo_events.append((t_tick, msg.tempo))
    tempo_events.sort(key=lambda x: x[0])

    # Precompute cumulative seconds at each tempo change
    tempo_segments = []  # (tick, sec_at_tick, tempo_us)
    cur_tick = 0
    cur_sec = 0.0
    cur_tempo = 500000
    if not tempo_events or tempo_events[0][0] > 0:
        tempo_segments.append((0, 0.0, cur_tempo))
    for tk, tmp in tempo_events:
        if tk > cur_tick:
            cur_sec += mido.tick2second(tk - cur_tick, tpb, cur_tempo)
            cur_tick = tk
        cur_tempo = tmp
        if tempo_segments and tempo_segments[-1][0] == tk:
            tempo_segments[-1] = (tk, cur_sec, tmp)
        else:
            tempo_segments.append((tk, cur_sec, tmp))

    def tick_to_sec(abs_tick):
        seg = tempo_segments[0]
        for s in tempo_segments:
            if s[0] <= abs_tick:
                seg = s
            else:
                break
        return seg[1] + mido.tick2second(abs_tick - seg[0], tpb, seg[2])

    notes = []
    track_counts = {}
    for ti, tr in enumerate(mf.tracks):
        abs_tick = 0
        active = {}
        cnt = 0
        for msg in tr:
            abs_tick += msg.time
            if msg.type == "note_on" and msg.velocity > 0:
                active.setdefault(msg.note, []).append((tick_to_sec(abs_tick), msg.velocity))
            elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
                if active.get(msg.note):
                    st, vel = active[msg.note].pop(0)
                    en = tick_to_sec(abs_tick)
                    notes.append({
                        "track": ti,
                        "start": st,
                        "end": en,
                        "pitch": int(msg.note),
                        "vel": max(1, min(127, int(vel))),
                    })
                    cnt += 1
        track_counts[ti] = cnt

    notes.sort(key=lambda x: (x["start"], x["pitch"], x["end"]))
    return notes, track_counts


def note_metrics(st, en, pitch, rms, f0_midi, nframes):
    i0 = max(0, int(round(st * 100.0)))
    i1 = min(nframes, max(i0 + 1, int(round(en * 100.0))))
    rmss = rms[i0:i1]
    f0s = f0_midi[i0:i1]
    e_ok = float(np.mean(rmss > -42.0))
    valid = ~np.isnan(f0s)
    if np.any(valid):
        diff = np.abs(f0s[valid] - pitch)
        p_ok = float(np.mean(np.minimum(diff, np.abs(diff - 12.0)) <= 1.2))
    else:
        p_ok = 0.0
    return e_ok, p_ok


def eval_all(notes, rms, f0_midi, nframes):
    es, ps = [], []
    for n in notes:
        e, p = note_metrics(n["start"], n["end"], n["pitch"], rms, f0_midi, nframes)
        es.append(e)
        ps.append(p)
    return float(np.mean(es) * 100.0), float(np.mean(ps) * 100.0)


def write_clean_mid(path, notes):
    mf = mido.MidiFile(type=1, ticks_per_beat=480)
    tempo = 500000  # 120 BPM

    tr0 = mido.MidiTrack()
    tr0.append(mido.MetaMessage("track_name", name="Voilà (Live) · Guía vocal", time=0))
    tr0.append(mido.MetaMessage("set_tempo", tempo=tempo, time=0))
    tr0.append(mido.MetaMessage("end_of_track", time=0))
    mf.tracks.append(tr0)

    tr1 = mido.MidiTrack()
    tr1.append(mido.MetaMessage("track_name", name="Voz principal", time=0))
    tr1.append(mido.Message("program_change", channel=0, program=0, time=0))

    events = []
    for st, dur, pitch, vel in notes:
        t0 = int(round(mido.second2tick(st, mf.ticks_per_beat, tempo)))
        t1 = int(round(mido.second2tick(st + dur, mf.ticks_per_beat, tempo)))
        if t1 <= t0:
            t1 = t0 + 1
        events.append((t0, 1, "note_on", pitch, vel))
        events.append((t1, 0, "note_off", pitch, 0))

    # note_off before note_on at identical tick to avoid zero-gap clipping
    events.sort(key=lambda e: (e[0], e[1], e[3]))
    prev_tick = 0
    for tk, _, etype, pitch, vel in events:
        dt = max(0, tk - prev_tick)
        prev_tick = tk
        tr1.append(mido.Message(etype, channel=0, note=pitch, velocity=vel, time=dt))
    tr1.append(mido.MetaMessage("end_of_track", time=0))
    mf.tracks.append(tr1)

    os.makedirs(os.path.dirname(path), exist_ok=True)
    mf.save(path)


def main():
    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    track_entry = next(t for t in catalog["tracks"] if t["id"] == "05-voila")
    song_duration = float(track_entry["duration"])  # 298.24

    notes, track_counts = extract_midi_notes(SOURCE_MID)
    orig_pitches = sorted(n["pitch"] for n in notes)
    t2_merged = track_counts.get(2, 0)
    print(f"Loaded MIDI tracks: {track_counts} -> total notes: {len(notes)} (Track 2 merged: {t2_merged})")
    assert len(notes) == 525, f"Expected 525 notes, got {len(notes)}"

    sig = load_mono(LEAD_MP3, 16000)
    rms, f0_midi, f0_conf, nframes = analyze_vocals(sig, 16000)

    e_before, p_before = eval_all(notes, rms, f0_midi, nframes)
    print(f"Before polish -> active_energy: {e_before:.2f}%, pitch_match: {p_before:.2f}%")

    # Step 1: Global micro-shift (-20 ms, clamped >= 0.0)
    for n in notes:
        dur = max(0.05, n["end"] - n["start"])
        n["start"] = max(0.0, n["start"] - 0.020)
        n["end"] = min(song_duration, max(n["start"] + 0.05, n["start"] + dur))

    # Step 2: Accidental overlap & semitone-clash cleanup (preserving intentional consonant chords)
    micro_overlap_cleaned = 0
    semitone_clash_cleaned = 0
    for i in range(len(notes)):
        ni = notes[i]
        for j in range(i + 1, len(notes)):
            nj = notes[j]
            if nj["start"] >= ni["end"]:
                break
            overlap = ni["end"] - nj["start"]
            if overlap <= 0.0:
                continue
            dp = abs(ni["pitch"] - nj["pitch"])
            if overlap <= 0.055:
                new_end = max(ni["start"] + 0.05, nj["start"] - 0.005)
                if new_end < ni["end"] - 1e-6:
                    ni["end"] = new_end
                    micro_overlap_cleaned += 1
            elif dp <= 1:
                new_end = max(ni["start"] + 0.05, nj["start"] - 0.005)
                if new_end < ni["end"] - 1e-6:
                    ni["end"] = new_end
                    semitone_clash_cleaned += 1

    # Identify chord-participating notes (any remaining overlap > 0.055s) so they remain locked together
    is_chord_note = [False] * len(notes)
    for i in range(len(notes)):
        for j in range(i + 1, len(notes)):
            if notes[j]["start"] >= notes[i]["end"]:
                break
            if notes[i]["end"] - notes[j]["start"] > 0.055:
                is_chord_note[i] = True
                is_chord_note[j] = True

    # Step 3: Conservative bounded per-note micro-nudge ([-80 ms, +80 ms] in 10 ms steps)
    nudges_ms = []
    for i, n in enumerate(notes):
        if is_chord_note[i]:
            continue
        dur = n["end"] - n["start"]
        if dur < 0.05:
            continue

        min_start = 0.0
        if i > 0:
            # Must not overlap any preceding note whose end extends near n["start"]
            prev_end = max(notes[k]["end"] for k in range(max(0, i - 6), i))
            min_start = max(min_start, prev_end + 0.005)
        max_end = song_duration
        if i < len(notes) - 1:
            max_end = min(max_end, notes[i + 1]["start"] - 0.005)

        e0, p0 = note_metrics(n["start"], n["end"], n["pitch"], rms, f0_midi, nframes)
        s0 = 0.35 * e0 + 0.65 * p0

        best_sh = 0
        best_s = s0
        for sh_ms in range(-80, 81, 10):
            if sh_ms == 0:
                continue
            sh = sh_ms / 1000.0
            new_st = n["start"] + sh
            new_en = n["end"] + sh
            if new_st < min_start or new_en > max_end:
                continue
            e, p = note_metrics(new_st, new_en, n["pitch"], rms, f0_midi, nframes)
            sc = 0.35 * e + 0.65 * p
            if sc >= s0 + 0.08:
                if (sc > best_s + 1e-9) or (abs(sc - best_s) <= 1e-9 and abs(sh_ms) < abs(best_sh)):
                    best_s = sc
                    best_sh = sh_ms

        if best_sh != 0:
            n["start"] += best_sh / 1000.0
            n["end"] += best_sh / 1000.0
            nudges_ms.append(best_sh)

    # Quantize & clamp safely without creating rounded overlaps
    clean_notes = []
    for i, n in enumerate(notes):
        st = round(max(0.0, n["start"]), 3)
        en = round(min(song_duration, n["end"]), 3)
        dur = round(max(0.05, en - st), 3)
        if st + dur > song_duration:
            dur = round(max(0.05, song_duration - st), 3)
        clean_notes.append([st, dur, int(n["pitch"]), int(n["vel"])])

    # Guard rounding edge case so adjacent non-chord notes keep >= 0.002s gap if close
    for i in range(len(clean_notes)):
        if is_chord_note[i]:
            continue
        st_i, dur_i, pitch_i, _ = clean_notes[i]
        en_i = round(st_i + dur_i, 3)
        for j in range(i + 1, len(clean_notes)):
            st_j, dur_j, pitch_j, _ = clean_notes[j]
            if st_j >= en_i:
                break
            ov = round(en_i - st_j, 3)
            if ov > 0 and (ov <= 0.055 or abs(pitch_i - pitch_j) <= 1):
                new_dur = round(max(0.05, st_j - 0.005 - st_i), 3)
                if st_i + new_dur < st_j:
                    clean_notes[i][1] = new_dur
                    en_i = round(st_i + new_dur, 3)

    # Evaluate final quantized notes
    final_objs = [{"start": x[0], "end": x[0] + x[1], "pitch": x[2]} for x in clean_notes]
    e_after, p_after = eval_all(final_objs, rms, f0_midi, nframes)

    # Assertions
    assert len(clean_notes) == 525, f"Expected 525 notes, got {len(clean_notes)}"
    assert sorted(x[2] for x in clean_notes) == orig_pitches, "Pitches changed!"
    assert e_after >= e_before, f"active_energy regressed: {e_after:.2f}% < {e_before:.2f}%"
    assert p_after >= p_before, f"pitch_match regressed: {p_after:.2f}% < {p_before:.2f}%"

    for i in range(len(final_objs)):
        ni = final_objs[i]
        for j in range(i + 1, len(final_objs)):
            nj = final_objs[j]
            if nj["start"] >= ni["end"]:
                break
            ov = round(ni["end"] - nj["start"], 4)
            if ov > 0.0:
                assert ov > 0.055, f"Remaining micro-overlap {ov*1000:.1f}ms at {ni['start']}s"
                assert abs(ni["pitch"] - nj["pitch"]) > 1, (
                    f"Remaining semitone clash at {ni['start']}s ({ni['pitch']} vs {nj['pitch']})"
                )

    median_nudge = float(np.median(nudges_ms)) if nudges_ms else 0.0
    max_abs_nudge = int(max(abs(x) for x in nudges_ms)) if nudges_ms else 0

    print("=== VOILA MIDI POLISH REPORT ===")
    print(f"Total notes:            {len(clean_notes)}")
    print(f"Track 2 merged:         {t2_merged}")
    print(f"Overlaps cleaned:       {micro_overlap_cleaned}")
    print(f"Semitone clashes fixed: {semitone_clash_cleaned}")
    print(f"Chord notes preserved:  {sum(is_chord_note)}")
    print(f"Notes micro-nudged:     {len(nudges_ms)} (median={median_nudge:+.0f} ms, max_abs={max_abs_nudge} ms)")
    print(f"Active energy:          {e_before:.2f}% -> {e_after:.2f}%")
    print(f"Pitch match:            {p_before:.2f}% -> {p_after:.2f}%")

    # Write JSON
    midi_json = {
        "id": "05-voila",
        "title": "Voilà (Live)",
        "duration": song_duration,
        "voices": [
            {
                "key": "lead",
                "label": "Voz principal",
                "short": "Principal",
                "role": "lead",
                "color": "#f4f9ff",
                "pan": 0.0,
                "defaultGain": 100,
                "notes": clean_notes,
            }
        ],
    }
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8", newline="\n") as f:
        json.dump(midi_json, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    # Write clean .mid
    write_clean_mid(OUT_MID, clean_notes)

    # Update data/catalog.json
    catalog["version"] = 18
    track_entry["midi"] = {
        "src": "data/midi/05-voila.json",
        "mid": "assets/midi/05-voila.mid",
        "voiceCount": 1,
        "voices": [
            {
                "key": "lead",
                "label": "Voz principal",
                "short": "Principal",
                "role": "lead",
                "color": "#f4f9ff",
                "noteCount": len(clean_notes),
            }
        ],
    }
    with open(CATALOG_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"Wrote {OUT_JSON} ({os.path.getsize(OUT_JSON)} B)")
    print(f"Wrote {OUT_MID} ({os.path.getsize(OUT_MID)} B)")
    print(f"Updated {CATALOG_PATH} -> version 18")


if __name__ == "__main__":
    main()
