"""
Install 05-derniere-danse (Indila - Dernière danse) replacing 05-voila,
remove rejected auto-generated MIDI files, set MIDI maintenance mode on the
8 main vocal tracks, and update the event date in data/catalog.json.
"""
import colorsys
import io
import json
import os
import re
import shutil
import subprocess
import sys
import numpy as np
from PIL import Image, ImageOps

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import build_v8 as bv
import align_lyrics as al

MUSIC_DIR = r"C:\Users\liamc\Music"
REPO_DIR = os.path.join(MUSIC_DIR, "Repositorio (Inst+Acapella Lead&Back)")

ROOT_FLAC = os.path.join(MUSIC_DIR, "Indila - Dernière danse.flac")
STEM_SOURCES = [
    ("inst", "Instrumental", os.path.join(REPO_DIR, "Derniere Danse INST.flac"), 100),
    ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Derniere Danse A-Back.flac"), 75),
    ("lead", "Voz Principal", os.path.join(REPO_DIR, "Derniere Danse A-Lead.flac"), 15),
]

MAIN_VOCAL_MIDI_IDS = {
    "02-vive-le-vent",
    "03-enfant-tambour",
    "04-je-veux",
    "05-derniere-danse",
    "06-la-vie-en-rose",
    "07-ces-mots-stupides",
    "11-navidad-esquina",
    "12-burrito-sabanero",
}

TAG_LINE_RE = re.compile(r"^\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\](.*)$")


def measure_active_end_and_peak(path, sr=8000):
    raw = subprocess.run(
        [bv.pa.FFMPEG, "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    x = np.frombuffer(raw, dtype=np.float32)
    peak = max(float(np.max(np.abs(x))) if len(x) else 1e-6, 1e-6)
    peak_db = 20.0 * np.log10(peak)
    idx = np.where(np.abs(x) > 0.0056)[0]
    end_s = float(idx[-1] / sr) if len(idx) else float(len(x) / sr)
    return end_s, peak_db, float(len(x) / sr)


def save_cover_hq_always(pic_bytes, out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img = Image.open(io.BytesIO(pic_bytes)).convert("RGB")
    side = min(1000, min(img.size))
    cover = ImageOps.fit(img, (side, side), method=Image.Resampling.LANCZOS)
    cover.save(out_path, "JPEG", quality=92, subsampling=0, optimize=True, progressive=True)

    small = cover.resize((48, 48), Image.Resampling.BILINEAR)
    arr = np.asarray(small, dtype=np.float32).reshape(-1, 3) / 255.0
    best_score = -1.0
    best_rgb = (0.35, 0.55, 0.85)
    for px in arr[::3]:
        h, s, v = colorsys.rgb_to_hsv(float(px[0]), float(px[1]), float(px[2]))
        if 0.18 < v < 0.92 and s > 0.15:
            score = s * (1.0 - abs(v - 0.58))
            if score > best_score:
                best_score = score
                best_rgb = (float(px[0]), float(px[1]), float(px[2]))
    h, s, v = colorsys.rgb_to_hsv(*best_rgb)
    s = max(0.48, min(0.85, s))
    v = max(0.55, min(0.84, v))
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    return f"#{int(r*255):02x}{int(g*255):02x}{int(b*255):02x}"


def clean_embedded_lrc(raw_lrc, trim_end_s):
    parsed = []
    for raw in str(raw_lrc or "").splitlines():
        s = raw.strip()
        if not s:
            continue
        m = TAG_LINE_RE.match(s)
        if not m:
            continue
        ts = int(m.group(1)) * 60.0 + int(m.group(2)) + (
            int(m.group(3)) / (10 ** len(m.group(3))) if m.group(3) else 0.0
        )
        txt = m.group(4).strip()
        if txt in ("...", "…"):
            txt = ""
        # Standardize minor spelling variant in source LRC tag
        txt = txt.replace("offences", "offenses")
        parsed.append([ts, txt])

    parsed.sort(key=lambda x: x[0])

    # Keep only sung lines + real instrumental pauses >= 1.5s before next sung line
    sung = [item for item in parsed if item[1]]
    out = []
    # Optional leading instrumental gap marker if long bridge exists
    for idx, (ts, txt) in enumerate(sung):
        if ts >= trim_end_s - 0.5:
            continue
        out.append([ts, txt])
        # Check if there was a real pause gap after this line (>= 2.2s gap to next line)
        if idx + 1 < len(sung):
            nxt_ts = sung[idx + 1][0]
            # Find any blank spacer right after current line (after ~2-4s of singing)
            blanks_between = [t for t, btxt in parsed if not btxt and ts + 1.5 <= t <= nxt_ts - 1.5]
            if blanks_between and (nxt_ts - blanks_between[0]) >= 2.0:
                pause_t = round(blanks_between[0], 2)
                if pause_t > ts + 0.5 and pause_t < nxt_ts - 0.5:
                    out.append([pause_t, ""])

    # Add trailing instrumental fade marker after final sung line if audio continues
    last_t = out[-1][0]
    trailing_blanks = [t for t, btxt in parsed if not btxt and t > last_t + 1.0 and t < trim_end_s - 0.5]
    if trailing_blanks:
        out.append([round(trailing_blanks[-1], 2), ""])

    lines_str = []
    prev_t = -1.0
    for ts, txt in out:
        if ts <= prev_t:
            ts = round(prev_t + 0.05, 2)
        prev_t = ts
        lines_str.append(f"[{al.fmt_ts(ts)}] {txt}" if txt else f"[{al.fmt_ts(ts)}] ")
    return lines_str


def cleanup_deprecated_files():
    for rel_dir in (
        os.path.join("assets", "audio", "mp3", "05-voila"),
        os.path.join("assets", "audio", "hifi", "05-voila"),
        os.path.join("assets", "midi"),
        os.path.join("data", "midi"),
    ):
        p = os.path.join(PROJECT_DIR, rel_dir)
        if os.path.isdir(p):
            shutil.rmtree(p)
            print(f"Removed directory: {rel_dir}")

    for rel_file in (
        os.path.join("assets", "covers", "05-voila.jpg"),
        os.path.join("data", "lyrics", "05-voila.lrc"),
    ):
        p = os.path.join(PROJECT_DIR, rel_file)
        if os.path.isfile(p):
            os.remove(p)
            print(f"Removed file: {rel_file}")


def main():
    if not os.path.isfile(ROOT_FLAC):
        raise FileNotFoundError(f"Missing root FLAC: {ROOT_FLAC}")
    for _, _, sp, _ in STEM_SOURCES:
        if not os.path.isfile(sp):
            raise FileNotFoundError(f"Missing stem FLAC: {sp}")

    cleanup_deprecated_files()

    sid = "05-derniere-danse"
    info, tags, pic_bytes = bv.pa.parse_flac_metadata(ROOT_FLAC)

    cover_rel = f"assets/covers/{sid}.jpg"
    cover_path = os.path.join(PROJECT_DIR, cover_rel)
    accent = save_cover_hq_always(pic_bytes, cover_path)
    print(f"Cover extracted: {cover_rel} | accent={accent}")

    root_lufs, root_tp = bv.pa.measure_lufs_and_peak(ROOT_FLAC)
    stem_ends, stem_peaks, stem_raw_durs, stem_bps = [], [], [], []
    for _, _, sp, _ in STEM_SOURCES:
        s_info, _, _ = bv.pa.parse_flac_metadata(sp)
        stem_bps.append(s_info.get("bps", 16))
        end_s, pk_db, raw_dur = measure_active_end_and_peak(sp)
        stem_ends.append(end_s)
        stem_peaks.append(pk_db)
        stem_raw_durs.append(raw_dur)

    max_raw_dur = min(stem_raw_durs)
    trim_end_s = min(max_raw_dur, max(stem_ends) + 1.2)
    desired_gain_db = -14.0 - root_lufs
    max_safe_gain_db = -1.0 - max(stem_peaks)
    gain_db = min(desired_gain_db, max_safe_gain_db, 14.0)
    print(f"Loudness: root_lufs={root_lufs:.2f}, max_stem_peak={max(stem_peaks):.2f} dB -> gain={gain_db:+.2f} dB, trim_end={trim_end_s:.2f}s")

    mp3_dir = os.path.join(PROJECT_DIR, "assets", "audio", "mp3", sid)
    hifi_dir = os.path.join(PROJECT_DIR, "assets", "audio", "hifi", sid)
    os.makedirs(mp3_dir, exist_ok=True)
    os.makedirs(hifi_dir, exist_ok=True)

    stem_entries = []
    mp3_durs, hifi_durs = [], []
    af = f"atrim=start=0:end={trim_end_s:.3f},asetpts=PTS-STARTPTS,volume={gain_db:.3f}dB"

    for idx_s, (skey, slabel, spath, def_gain) in enumerate(STEM_SOURCES):
        out_mp3 = os.path.join(mp3_dir, f"{skey}.mp3")
        out_flac = os.path.join(hifi_dir, f"{skey}.flac")

        subprocess.run([
            bv.pa.FFMPEG, "-y", "-v", "error",
            "-i", spath, "-vn", "-map_metadata", "-1",
            "-af", af,
            "-c:a", "libmp3lame", "-b:a", "320k", "-q:a", "0", "-ac", "2",
            out_mp3,
        ], check=True)

        sfmt = ["-sample_fmt", "s16"] if stem_bps[idx_s] <= 16 else []
        subprocess.run([
            bv.pa.FFMPEG, "-y", "-v", "error",
            "-i", spath, "-vn", "-map_metadata", "-1",
            "-af", af,
            *sfmt,
            "-c:a", "flac", "-compression_level", "8", "-ac", "2",
            out_flac,
        ], check=True)

        d_m = bv.pa.probe_duration(out_mp3)
        d_f = bv.pa.probe_duration(out_flac)
        mp3_durs.append(d_m)
        hifi_durs.append(d_f)
        print(f"  {skey:5s} | MP3 {os.path.getsize(out_mp3)/(1024*1024):.2f} MB ({d_m:.3f}s) | FLAC {os.path.getsize(out_flac)/(1024*1024):.2f} MB ({d_f:.3f}s)")

        stem_entries.append({
            "key": skey,
            "label": slabel,
            "src": f"assets/audio/mp3/{sid}/{skey}.mp3?v=16",
            "srcHifi": f"assets/audio/hifi/{sid}/{skey}.flac?v=16",
            "defaultGain": def_gain,
        })

    if max(mp3_durs) - min(mp3_durs) > 0.08 or max(hifi_durs) - min(hifi_durs) > 0.08:
        raise RuntimeError(f"Stem sync spread too wide: mp3={mp3_durs}, hifi={hifi_durs}")

    # Extract & clean LRC
    raw_lrc = tags.get("LYRICS", [""])[0]
    if not raw_lrc.strip():
        raise RuntimeError("No embedded LYRICS found in Indila FLAC")
    lrc_lines_str = clean_embedded_lrc(raw_lrc, trim_end_s)
    lrc_rel = f"data/lyrics/{sid}.lrc"
    lrc_abs = os.path.join(PROJECT_DIR, lrc_rel)
    with open(lrc_abs, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lrc_lines_str) + "\n")

    # Word-align against real vocal stems
    lrc_tuples = bv.parse_lrc_lines(lrc_abs)
    rhythm_path = os.path.join(mp3_dir, "inst.mp3")
    stem_paths = [os.path.join(mp3_dir, f"{skey}.mp3") for skey, _, _, _ in STEM_SOURCES]
    analysis, dec_bpm = bv.analyze_track_audio(rhythm_path, stem_paths, lrc_tuples, 2, sid)

    bpm_val = analysis["bpm"]
    bpm_disp = str(int(round(bpm_val))) if abs(bpm_val - round(bpm_val)) < 0.08 else f"{bpm_val:.2f}".rstrip("0").rstrip(".")
    metro = (
        {"bpm": round(bpm_val, 2), "offset": round(analysis["beat0"], 3), "beatsPerBar": 4}
        if analysis.get("beatSync")
        else None
    )

    credits = []
    seen_c = set()
    for raw_k, label_es in bv.pa.CREDIT_KEYS:
        if raw_k in tags:
            val = ", ".join(dict.fromkeys(tags[raw_k]))
            if (label_es, val) not in seen_c:
                seen_c.add((label_es, val))
                credits.append({"role": label_es, "name": val})

    title = ", ".join(tags.get("TITLE", ["Dernière danse"]))
    artist = ", ".join(tags.get("ARTIST", ["Indila"]))
    album = ", ".join(tags.get("ALBUM", ["Mini World"]))
    date_raw = ", ".join(tags.get("DATE", tags.get("YEAR", ["2014-02-21"])))
    year = date_raw[:4] if len(date_raw) >= 4 else date_raw
    label = ", ".join(tags.get("LABEL", [""]))
    copyright_txt = ", ".join(tags.get("COPYRIGHT", [""]))

    new_track = {
        "id": sid,
        "order": 5,
        "block": 2,
        "blockTitle": "Bloque 2 · Solos de Azamar",
        "role": "Solo Azamar (Clímax)",
        "title": title,
        "artist": artist,
        "album": album,
        "year": year,
        "date": date_raw,
        "label": label,
        "copyright": copyright_txt,
        "bpm": bpm_disp,
        "key": analysis["keyName"],
        "metronome": metro,
        "sourceFormat": f"{info['sr'] / 1000:.1f} kHz · {info['bps']}-bit FLAC".replace(".0 ", " "),
        "duration": round(hifi_durs[0], 3),
        "accent": accent,
        "cover": cover_rel,
        "lrc": lrc_rel,
        "hasPhonetics": True,
        "credits": credits,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 15},
        "stems": stem_entries,
        "kind": "song",
        "hasHifi": True,
        "analysis": analysis,
        "midi": {"maintenance": True},
    }

    # Align word-by-word timestamps against Lead + Back stems
    al.align_song(new_track)
    # Re-read aligned LRC lines to inspect cues/analysis consistency
    lrc_tuples = bv.parse_lrc_lines(lrc_abs)
    analysis, _ = bv.analyze_track_audio(rhythm_path, stem_paths, lrc_tuples, 2, sid)
    new_track["analysis"] = analysis
    print(f"Track analysis: bpm={analysis['bpm']} (detected={dec_bpm}, beatSync={analysis['beatSync']}), key={analysis['keyName']}, cueIn={analysis['cueIn']}, cueOutFull={analysis['cueOutFull']}")

    # Update catalog.json
    cat_path = bv.CATALOG_PATH
    with open(cat_path, "r", encoding="utf-8") as f:
        cat = json.load(f)

    cat["version"] = 16
    cat["eventDate"] = "Martes 8 de diciembre"

    for blk in cat["blocks"]:
        if blk["id"] == 2:
            blk["trackIds"] = ["04-je-veux", "05-derniere-danse"]

    new_tracks = []
    replaced = False
    for t in cat["tracks"]:
        if t["id"] == "05-voila":
            new_tracks.append(new_track)
            replaced = True
        else:
            if t["id"] in MAIN_VOCAL_MIDI_IDS:
                t["midi"] = {"maintenance": True}
            else:
                t.pop("midi", None)
            new_tracks.append(t)

    if not replaced:
        raise RuntimeError("05-voila was not found in catalog.json tracks")
    cat["tracks"] = new_tracks

    for it in cat.get("interludes", []):
        it.pop("midi", None)

    with open(cat_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)

    print("Updated catalog.json -> v16, eventDate='Martes 8 de diciembre', 05-derniere-danse installed.")


if __name__ == "__main__":
    main()
