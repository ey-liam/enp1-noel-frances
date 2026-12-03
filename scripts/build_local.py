import json
import os
import shutil
import subprocess
import sys
import urllib.parse

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import build_v8 as bv
import optimize_covers

LOCAL_DIR = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-local")
HIFI_DIR = bv.HIFI_REPO_DIR
EXTRAS_DIR = bv.EXTRAS_DIR

EXTRA_LOCAL_INTERLUDES = [
    ("int-dp-daftendirekt", "01. Daft Punk - Daftendirekt.flac", "Break Francés · Intro Club"),
    ("int-dp-fresh", "06. Daft Punk - Fresh.flac", "Intermedio Francés · Chill"),
    ("int-dp-within", "04. Daft Punk - Within.flac", "Intermedio Francés · Piano"),
    ("int-dp-the-game-of-love", "02. Daft Punk - The Game of Love.flac", "Intermedio Francés · Suave"),
    ("int-dp-beyond", "09. Daft Punk - Beyond.flac", "Intermedio Francés · Orquestal"),
    ("int-dp-motherboard", "10. Daft Punk - Motherboard.flac", "Intermedio Instrumental"),
    ("int-dp-oh-yeah", "12. Daft Punk - Oh Yeah.flac", "Break Electro · Transición"),
    ("int-dp-short-circuit", "12. Daft Punk - Short Circuit.flac", "Break Electro · Pausa"),
]

EXTRA_LOCAL_B4 = [
    ("b4-dp-get-lucky", "08. Daft Punk - Get Lucky.flac", "French Disco · Baile"),
    ("b4-dp-around-the-world", "07. Daft Punk - Around The World.flac", "French Touch · Clásico"),
    ("b4-dp-da-funk", "04. Daft Punk - Da Funk.flac", "French Touch · Electro"),
    ("b4-dp-digital-love", "03. Daft Punk - Digital Love.flac", "French Touch · Synth"),
    ("b4-dp-lose-yourself", "06. Daft Punk - Lose Yourself to Dance.flac", "French Disco · Baile"),
    ("b4-dp-instant-crush", "05. Daft Punk - Instant Crush.flac", "French Pop · Baile"),
    ("b4-wk-rockin", "The Weeknd - Rockin’.flac", "Electro Pop · Baile"),
    ("b4-dp-give-life-back", "01. Daft Punk - Give Life Back to Music.flac", "French Disco · Apertura"),
    ("b4-dp-crescendolls", "05. Daft Punk - Crescendolls.flac", "French Touch · Fiesta"),
    ("b4-dp-superheroes", "07. Daft Punk - Superheroes.flac", "French Touch · Fiesta"),
    ("b4-dp-face-to-face", "13. Daft Punk - Face to Face.flac", "French Touch · Groove"),
    ("b4-dp-voyager", "10. Daft Punk - Voyager.flac", "French Touch · Groove"),
    ("b4-dp-fragments-of-time", "11. Daft Punk - Fragments of Time.flac", "French Pop · Baile"),
    ("b4-dp-doin-it-right", "12. Daft Punk - Doin' it Right.flac", "French Touch · Electro"),
    ("b4-dp-high-life", "08. Daft Punk - High Life.flac", "French Touch · Disco"),
    ("b4-dp-phoenix", "05. Daft Punk - Phoenix.flac", "French Touch · House"),
    ("b4-dp-revolution-909", "03. Daft Punk - Revolution 909.flac", "French Touch · House"),
    ("b4-dp-burnin", "13. Daft Punk - Burnin'.flac", "French Touch · House"),
    ("b4-dp-contact", "13. Daft Punk - Contact.flac", "French Touch · Clímax"),
    ("b4-dp-giorgio", "03. Daft Punk - Giorgio by Moroder.flac", "French Touch · Electro"),
    ("b4-dp-touch", "07. Daft Punk - Touch.flac", "French Pop · Especial"),
    ("b4-dp-high-fidelity", "10. Daft Punk - High Fidelity.flac", "French Touch · Groove"),
    ("b4-dp-indo-silver-club", "14. Daft Punk - Indo Silver Club.flac", "French Touch · Club"),
    ("b4-dp-too-long", "14. Daft Punk - Too Long.flac", "French Touch · House"),
    ("b4-dp-alive", "15. Daft Punk - Alive.flac", "French Touch · Club"),
    ("b4-dp-teachers", "09. Daft Punk - Teachers.flac", "French Touch · Break"),
    ("b4-dp-rollin-scratchin", "08. Daft Punk - Rollin' & Scratchin'.flac", "French Touch · Club"),
    ("b4-dp-rockn-roll", "11. Daft Punk - Rock'n Roll.flac", "French Touch · Club"),
]

SERVER_LOCAL_PY = r'''import argparse
import functools
import http.server
import mimetypes
import os
import re
import socket
import sys
import threading
import urllib.parse
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))

AUDIO_MOUNTS = {
    "/local-audio/main-mp3/": r"__MAIN_MP3__",
    "/local-audio/main-hifi/": r"__MAIN_HIFI__",
    "/local-audio/ext-hifi/": r"__EXT_HIFI__",
    "/local-audio/extras/": r"__EXTRAS__",
}

mimetypes.add_type("audio/flac", ".flac")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("audio/midi", ".mid")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class LocalCabinHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        pass

    def resolve_path(self, raw_path):
        clean_path = urllib.parse.unquote(raw_path.split("?", 1)[0])
        for prefix, base_dir in AUDIO_MOUNTS.items():
            if clean_path.startswith(prefix):
                rel = clean_path[len(prefix):].lstrip("/").replace("/", os.sep)
                target = os.path.normpath(os.path.join(base_dir, rel))
                base_norm = os.path.normpath(base_dir)
                if os.path.commonpath([base_norm, target]) != base_norm:
                    return None
                return target

        rel = clean_path.lstrip("/") or "index.html"
        target = os.path.normpath(os.path.join(ROOT, rel.replace("/", os.sep)))
        root_norm = os.path.normpath(ROOT)
        if os.path.commonpath([root_norm, target]) != root_norm:
            return None
        if os.path.isdir(target):
            target = os.path.join(target, "index.html")
        return target

    def send_file(self, send_body=True):
        target = self.resolve_path(self.path)
        if not target or not os.path.isfile(target):
            self.send_error(404, "Not found")
            return

        size = os.path.getsize(target)
        ctype, _ = mimetypes.guess_type(target)
        if not ctype:
            ctype = "application/octet-stream"

        rng_hdr = self.headers.get("Range")
        start, end = 0, size - 1
        status = 200
        if rng_hdr:
            m = re.match(r"bytes=(\d*)-(\d*)", rng_hdr.strip())
            if m:
                s_str, e_str = m.groups()
                if s_str:
                    start = int(s_str)
                    end = int(e_str) if e_str else size - 1
                elif e_str:
                    start = max(0, size - int(e_str))
                    end = size - 1
                if start >= size or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                end = min(end, size - 1)
                status = 206

        length = max(0, end - start + 1)
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()

        if not send_body or length == 0:
            return

        with open(target, "rb") as f:
            f.seek(start)
            rem = length
            while rem > 0:
                chunk = f.read(min(262144, rem))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
                rem -= len(chunk)

    def do_HEAD(self):
        self.send_file(send_body=False)

    def do_GET(self):
        self.send_file(send_body=True)


def pick_port(preferred):
    if preferred == 0:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]
    for p in range(preferred, preferred + 20):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    parser = argparse.ArgumentParser(description="Servidor local sin conexion para Noel ENP 1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    port = pick_port(args.port)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), LocalCabinHandler)
    url = f"http://127.0.0.1:{port}/index.html"
    print("============================================================")
    print("  Noel ENP 1 - Cabina Local Sin Conexion (Hi-Fi FLAC)")
    print(f"  Abriendo: {url}")
    print("  Manten esta ventana abierta durante el evento.")
    print("  Presiona Ctrl+C o cierra la ventana al terminar.")
    print("============================================================", flush=True)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
        srv.shutdown()


if __name__ == "__main__":
    main()
'''

BAT_CONTENT = r'''@echo off
title Noel ENP 1 - Cabina Local Sin Conexion
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
    python server_local.py
) else (
    py -3 server_local.py
)
if %errorlevel% neq 0 (
    echo.
    echo No se pudo iniciar Python. Verifica que Python 3 este instalado.
    pause
)
'''

README_LOCAL_TXT = '''NOEL ENP 1 - CABINA LOCAL SIN CONEXION PARA PC
================================================

1. Haz doble clic en "Abrir Noel ENP1 Local.bat".
2. Se abrira tu navegador en http://127.0.0.1:8787/index.html automaticamente.
3. No necesitas internet: todas las pistas Hi-Fi FLAC, 320k, portadas y letras se leen directo del disco duro.
4. Incluye todas las canciones del evento, los 13 intermedios musicales y la coleccion completa de Daft Punk en el Bloque 4.
5. No cierres la ventana negra mientras estes reproduciendo el evento.

Hecho por Liam Duran - Grupo 508 - ENP 1 "Gabino Barreda" UNAM
'''


def url_q(name):
    return urllib.parse.quote(name)


def ensure_local_voila_hifi():
    voila_hifi_dir = os.path.join(LOCAL_DIR, "assets", "audio", "hifi", "05-voila")
    os.makedirs(voila_hifi_dir, exist_ok=True)
    for stem_key in ("inst", "back", "lead"):
        out_p = os.path.join(voila_hifi_dir, f"{stem_key}.flac")
        if os.path.isfile(out_p) and os.path.getsize(out_p) > 4096:
            continue
        blob = subprocess.check_output(
            ["git", "-C", PROJECT_DIR, "show", f"87c252e:assets/audio/hifi/05-voila/{stem_key}.flac"]
        )
        with open(out_p, "wb") as f:
            f.write(blob)


def copy_static_tree():
    os.makedirs(LOCAL_DIR, exist_ok=True)
    for stale_dir in (
        os.path.join(LOCAL_DIR, "assets", "midi"),
        os.path.join(LOCAL_DIR, "data", "midi"),
    ):
        if os.path.isdir(stale_dir):
            shutil.rmtree(stale_dir)

    for fname in ("index.html", "styles.css", "sw.js", "manifest.webmanifest"):
        shutil.copy2(os.path.join(PROJECT_DIR, fname), os.path.join(LOCAL_DIR, fname))

    for sub in (
        "js",
        os.path.join("assets", "icons"),
        os.path.join("assets", "covers"),
        os.path.join("assets", "midi"),
        os.path.join("data", "lyrics"),
        os.path.join("data", "midi"),
    ):
        src_d = os.path.join(PROJECT_DIR, sub)
        dst_d = os.path.join(LOCAL_DIR, sub)
        if not os.path.isdir(src_d):
            continue
        os.makedirs(dst_d, exist_ok=True)
        for root, _, files in os.walk(src_d):
            rel = os.path.relpath(root, src_d)
            out_r = dst_d if rel == "." else os.path.join(dst_d, rel)
            os.makedirs(out_r, exist_ok=True)
            for fn in files:
                shutil.copy2(os.path.join(root, fn), os.path.join(out_r, fn))

    ensure_local_voila_hifi()
    shutil.copy2(os.path.join(PROJECT_DIR, "data", "phonetics.json"), os.path.join(LOCAL_DIR, "data", "phonetics.json"))


def rewrite_web_entry_to_local(entry, extras_filename_by_id):
    out = json.loads(json.dumps(entry))
    sid = out["id"]
    for st in out.get("stems", []):
        raw_mp3 = st["src"].split("?")[0]
        if raw_mp3.startswith("assets/audio/mp3/"):
            rel_mp3 = raw_mp3[len("assets/audio/mp3/"):]
            st["src"] = f"/local-audio/main-mp3/{rel_mp3}"

        raw_hifi = (st.get("srcHifi") or "").split("?")[0]
        if sid in extras_filename_by_id:
            flac_url = f"/local-audio/extras/{url_q(extras_filename_by_id[sid])}"
            st["srcHifi"] = flac_url
            out["hasHifi"] = True
        elif raw_hifi.startswith(bv.HIFI_BASE_URL + "/assets/audio/hifi/"):
            rel_hifi = raw_hifi[len(bv.HIFI_BASE_URL + "/assets/audio/hifi/"):]
            p_ext = os.path.join(HIFI_DIR, "assets", "audio", "hifi", rel_hifi.replace("/", os.sep))
            p_main = os.path.join(PROJECT_DIR, "assets", "audio", "hifi", rel_hifi.replace("/", os.sep))
            if os.path.isfile(p_ext):
                st["srcHifi"] = f"/local-audio/ext-hifi/{rel_hifi}"
            elif os.path.isfile(p_main):
                st["srcHifi"] = f"/local-audio/main-hifi/{rel_hifi}"
            else:
                raise FileNotFoundError(f"Missing HiFi for {sid}: {rel_hifi}")
            out["hasHifi"] = True
        elif raw_hifi.startswith("assets/audio/hifi/"):
            rel_hifi = raw_hifi[len("assets/audio/hifi/"):]
            st["srcHifi"] = f"/local-audio/main-hifi/{rel_hifi}"
            out["hasHifi"] = True
        else:
            local_rel_hifi = os.path.join(LOCAL_DIR, "assets", "audio", "hifi", sid, f"{st['key']}.flac")
            if os.path.isfile(local_rel_hifi):
                st["srcHifi"] = f"assets/audio/hifi/{sid}/{st['key']}.flac"
                out["hasHifi"] = True
            else:
                st["srcHifi"] = st["src"]
                out["hasHifi"] = True
    return out


def build_local_flac_track(sid, fname, role, block_id, block_title, cache, overrides, is_interlude=False):
    src_flac = os.path.join(EXTRAS_DIR, fname)
    if not os.path.isfile(src_flac):
        raise FileNotFoundError(f"Missing extras FLAC: {src_flac}")

    st_stat = os.stat(src_flac)
    cache_key = f"{fname}|{st_stat.st_size}|{st_stat.st_mtime_ns}"
    info, tags, pic_bytes = bv.pa.parse_flac_metadata(src_flac)

    cover_path = os.path.join(LOCAL_DIR, "assets", "covers", f"{sid}.jpg")
    if cache_key in cache and os.path.isfile(cover_path):
        cached = cache[cache_key]
        accent = cached["accent"]
        analysis = dict(cached["analysis"])
        dur_s = cached["duration"]
    else:
        accent = bv.extract_cover_hq(pic_bytes, cover_path)
        analysis, _ = bv.analyze_track_audio(src_flac, [src_flac], [], block_id, sid)
        dur_s = round(info.get("dur") or bv.pa.probe_duration(src_flac) or 0.0, 3)
        cache[cache_key] = {
            "accent": accent,
            "analysis": analysis,
            "duration": dur_s,
        }

    title = ", ".join(tags.get("TITLE", [sid]))
    artist = ", ".join(tags.get("ARTIST", [""]))
    album = ", ".join(tags.get("ALBUM", [""]))
    date_raw = ", ".join(tags.get("DATE", tags.get("YEAR", [""])))
    year = date_raw[:4] if len(date_raw) >= 4 else date_raw
    label = ", ".join(tags.get("LABEL", [""]))
    copyright_txt = ", ".join(tags.get("COPYRIGHT", [""]))

    credits = []
    seen = set()
    for raw_k, label_es in bv.pa.CREDIT_KEYS:
        if raw_k in tags:
            val = ", ".join(dict.fromkeys(tags[raw_k]))
            if (label_es, val) not in seen:
                seen.add((label_es, val))
                credits.append({"role": label_es, "name": val})

    local_url = f"/local-audio/extras/{url_q(fname)}"
    entry = {
        "id": sid,
        "kind": "interlude" if is_interlude else "song",
        "order": 0,
        "block": block_id,
        "blockTitle": block_title,
        "role": role,
        "title": title,
        "artist": artist,
        "album": album,
        "year": year,
        "date": date_raw,
        "label": label,
        "copyright": copyright_txt,
        "bpm": str(int(round(analysis["bpm"]))),
        "key": analysis["keyName"],
        "metronome": None,
        "sourceFormat": f"{info['sr'] / 1000:.1f} kHz · {info['bps']}-bit FLAC".replace(".0 ", " "),
        "duration": dur_s,
        "accent": accent,
        "cover": f"assets/covers/{sid}.jpg",
        "lrc": None,
        "hasPhonetics": False,
        "hasHifi": True,
        "credits": credits,
        "defaultPreset": {"mix": 100},
        "stems": [
            {
                "key": "mix",
                "label": "Pista completa",
                "src": local_url,
                "srcHifi": local_url,
                "defaultGain": 100,
            }
        ],
        "analysis": analysis,
    }
    bv.apply_overrides(entry, overrides)
    return entry


def resolve_local_audio_file(url):
    mounts = {
        "/local-audio/main-mp3/": os.path.join(PROJECT_DIR, "assets", "audio", "mp3"),
        "/local-audio/main-hifi/": os.path.join(PROJECT_DIR, "assets", "audio", "hifi"),
        "/local-audio/ext-hifi/": os.path.join(HIFI_DIR, "assets", "audio", "hifi"),
        "/local-audio/extras/": EXTRAS_DIR,
    }
    clean = urllib.parse.unquote(url.split("?")[0])
    if clean.startswith("assets/audio/hifi/"):
        return os.path.join(LOCAL_DIR, clean.replace("/", os.sep))
    for pref, base in mounts.items():
        if clean.startswith(pref):
            return os.path.join(base, clean[len(pref):].lstrip("/").replace("/", os.sep))
    return None


def main():
    copy_static_tree()

    with open(bv.CATALOG_PATH, "r", encoding="utf-8") as f:
        web_cat = json.load(f)

    overrides = {}
    if os.path.isfile(bv.OVERRIDES_PATH):
        with open(bv.OVERRIDES_PATH, "r", encoding="utf-8") as f:
            overrides = json.load(f)

    cache_path = os.path.join(LOCAL_DIR, "data", "extras_analysis_cache.json")
    cache = {}
    if os.path.isfile(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                cache = json.load(f)
        except Exception:
            cache = {}

    extras_filename_by_id = {}
    for sid, fname, _ in bv.WEB_DP_B4_TRACKS:
        extras_filename_by_id[sid] = fname
    for sid, fname, _, _ in bv.WEB_DP_INTERLUDES:
        extras_filename_by_id[sid] = fname

    tracks_by_id = {t["id"]: rewrite_web_entry_to_local(t, extras_filename_by_id) for t in web_cat["tracks"]}
    interludes = [rewrite_web_entry_to_local(it, extras_filename_by_id) for it in web_cat["interludes"]]

    b4_block = next(b for b in web_cat["blocks"] if b["id"] == 4)
    b4_title = f"Bloque 4 · {b4_block['title']}"

    print(f"Analyzing {len(EXTRA_LOCAL_B4)} additional Bloque 4 Daft Punk/Weeknd FLACs for local cabin...")
    dp_extra_tracks = []
    for sid, fname, role in EXTRA_LOCAL_B4:
        t = build_local_flac_track(sid, fname, role, 4, b4_title, cache, overrides, is_interlude=False)
        dp_extra_tracks.append(t)
        tracks_by_id[sid] = t

    print(f"Analyzing {len(EXTRA_LOCAL_INTERLUDES)} additional Daft Punk interludes for local cabin...")
    for isid, fname, role in EXTRA_LOCAL_INTERLUDES:
        it = build_local_flac_track(isid, fname, role, 0, "Intermedio Musical", cache, overrides, is_interlude=True)
        interludes.append(it)

    with open(cache_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(cache, f, ensure_ascii=False, indent=2)

    # Rebuild Bloque 4 order cleanly: 08 -> 09 -> chained all Daft Punk/Weeknd -> Cumbia A -> 10 -> Cumbia B
    web_b4_ids = b4_block["trackIds"]
    dp_web_ids = {sid for sid, _, _ in bv.WEB_DP_B4_TRACKS}
    a_ids = {sid for sid, _, _ in bv.B4_GROUP_A}
    b_ids = {sid for sid, _, _ in bv.B4_GROUP_B}

    pool_dp_all = [tracks_by_id[tid] for tid in web_b4_ids if tid in dp_web_ids] + dp_extra_tracks
    pool_a = [tracks_by_id[tid] for tid in web_b4_ids if tid in a_ids]
    pool_b = [tracks_by_id[tid] for tid in web_b4_ids if tid in b_ids]

    ordered_dp = bv.greedy_chain(tracks_by_id["09-de-groovy"], pool_dp_all)
    ordered_a = bv.greedy_chain(ordered_dp[-1], pool_a)
    ordered_b = bv.greedy_chain(tracks_by_id["10-voyage-voyage"], pool_b)

    local_blocks = json.loads(json.dumps(web_cat["blocks"]))
    for blk in local_blocks:
        if blk["id"] == 4:
            blk["trackIds"] = (
                ["08-de-noche", "09-de-groovy"]
                + [t["id"] for t in ordered_dp]
                + [t["id"] for t in ordered_a]
                + ["10-voyage-voyage"]
                + [t["id"] for t in ordered_b]
            )

    ordered_tracks = []
    order_num = 1
    for blk in local_blocks:
        for tid in blk["trackIds"]:
            t = tracks_by_id[tid]
            t["order"] = order_num
            order_num += 1
            ordered_tracks.append(t)

    local_catalog = {
        "version": web_cat["version"],
        "localMode": True,
        "eventTitle": web_cat.get("eventTitle", "Festival Navideño de Francés · ENP 1"),
        "eventDate": web_cat.get("eventDate", "Martes 8 de diciembre"),
        "blocks": local_blocks,
        "interludes": interludes,
        "interludePlan": web_cat["interludePlan"],
        "tracks": ordered_tracks,
    }

    local_cat_path = os.path.join(LOCAL_DIR, "data", "catalog.json")
    raw_json = json.dumps(local_catalog, ensure_ascii=False, indent=2)
    assert "https://ey-liam.github.io" not in raw_json, "External GitHub URL leaked into local catalog"
    with open(local_cat_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(raw_json)

    # Validate 100% of files and counts
    assert len(ordered_tracks) == 80, f"Expected 80 local tracks, got {len(ordered_tracks)}"
    assert len(interludes) == 13, f"Expected 13 local interludes, got {len(interludes)}"
    local_b4 = next(b for b in local_blocks if b["id"] == 4)
    assert len(local_b4["trackIds"]) == 66, f"Expected 66 B4 tracks, got {len(local_b4['trackIds'])}"
    local_b3 = next(b for b in local_blocks if b["id"] == 3)
    assert local_b3["trackIds"] == ["05-voila", "06-la-vie-en-rose", "07-ces-mots-stupides"], f"Unexpected B3: {local_b3['trackIds']}"
    assert "b6-no-rompas-mas" not in tracks_by_id, "Removed track b6-no-rompas-mas present"
    assert "05-voila" in tracks_by_id, "Restored track 05-voila missing"
    assert "05-derniere-danse" in tracks_by_id, "Missing track 05-derniere-danse"
    assert all(it["id"] != "int-dp-nightvision" for it in interludes), "Removed interlude int-dp-nightvision present"
    assert tracks_by_id["b6-payaso-de-rodeo"].get("playToEnd") is True, "b6-payaso-de-rodeo missing playToEnd"
    midi_ids = sorted(item["id"] for item in ordered_tracks if item.get("midi"))
    assert midi_ids == [
        "02-vive-le-vent",
        "03-enfant-tambour",
        "04-je-veux",
        "05-derniere-danse",
        "05-voila",
        "06-la-vie-en-rose",
        "07-ces-mots-stupides",
        "11-navidad-esquina",
        "12-burrito-sabanero",
    ], f"Unexpected local MIDI ids: {midi_ids}"
    assert not tracks_by_id["05-voila"]["midi"].get("maintenance"), "05-voila MIDI should be active"
    assert tracks_by_id["05-voila"]["midi"].get("src") == "data/midi/05-voila.json", "05-voila missing midi src"
    assert tracks_by_id["05-voila"]["midi"].get("mid") == "assets/midi/05-voila.mid", "05-voila missing midi file"
    assert all(
        tracks_by_id[tid]["midi"].get("maintenance") is True
        for tid in midi_ids
        if tid != "05-voila"
    ), "Other main MIDI slots must remain in maintenance mode"

    optimize_covers.optimize_covers_dir(os.path.join(LOCAL_DIR, "assets", "covers"))

    for item in ordered_tracks + interludes:
        assert item.get("hasHifi") is True, f"Expected hasHifi=True for {item['id']}"
        assert os.path.isfile(os.path.join(LOCAL_DIR, item["cover"])), f"Missing local cover: {item['cover']}"
        if item.get("lrc"):
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["lrc"])), f"Missing local lrc: {item['lrc']}"
        if item.get("midi") and not item["midi"].get("maintenance"):
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["midi"]["src"])), f"Missing local midi json: {item['midi']['src']}"
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["midi"]["mid"])), f"Missing local mid file: {item['midi']['mid']}"
        for st in item["stems"]:
            p1 = resolve_local_audio_file(st["src"])
            p2 = resolve_local_audio_file(st["srcHifi"])
            assert p1 and os.path.isfile(p1), f"Missing local stem src {st['src']} -> {p1}"
            assert p2 and os.path.isfile(p2), f"Missing local stem srcHifi {st['srcHifi']} -> {p2}"

    # Write server_local.py, .bat launcher, and instructions
    srv_code = (
        SERVER_LOCAL_PY
        .replace("__MAIN_MP3__", os.path.join(PROJECT_DIR, "assets", "audio", "mp3"))
        .replace("__MAIN_HIFI__", os.path.join(PROJECT_DIR, "assets", "audio", "hifi"))
        .replace("__EXT_HIFI__", os.path.join(HIFI_DIR, "assets", "audio", "hifi"))
        .replace("__EXTRAS__", EXTRAS_DIR)
    )
    with open(os.path.join(LOCAL_DIR, "server_local.py"), "w", encoding="utf-8", newline="\n") as f:
        f.write(srv_code)
    with open(os.path.join(LOCAL_DIR, "Abrir Noel ENP1 Local.bat"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(BAT_CONTENT)
    with open(os.path.join(LOCAL_DIR, "LEEME_LOCAL.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(README_LOCAL_TXT)

    print(f"\nLOCAL CABIN READY: {LOCAL_DIR}")
    print(f"Tracks: {len(ordered_tracks)} (Bloque 4: {len(local_b4['trackIds'])}) | Interludes: {len(interludes)} | All Hi-Fi verified offline!")


if __name__ == "__main__":
    main()
