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
PARTY_DIR = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-party")
PARTY_BASE_URL = "https://ey-liam.github.io/enp1-noel-frances-party"
FEST_REWORK_FULL_DIR = r"C:\Users\liamc\Music\FEST REWORK"
FEST_REWORK_MAP_PATH = os.path.join(PROJECT_DIR, "data", "fest_rework_map.json")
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

SERVER_LOCAL_PY = r'''import argparse
import functools
import getpass
import hashlib
import hmac
import http.server
import json
import mimetypes
import os
import re
import secrets
import socket
import sys
import threading
import time
import urllib.parse
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
SERVER_PORT = 8787
SERVER_LAN_IP = "127.0.0.1"

AUDIO_MOUNTS = {
    "/local-audio/main-mp3/": r"__MAIN_MP3__",
    "/local-audio/main-hifi/": r"__MAIN_HIFI__",
    "/local-audio/ext-hifi/": r"__EXT_HIFI__",
    "/local-audio/ext-hifi-aac/": r"__EXT_HIFI_AAC__",
    "/local-audio/ext-party-aac/": r"__EXT_PARTY_AAC__",
    "/local-audio/fest-rework/": r"__FEST_REWORK__",
    "/local-audio/extras/": r"__EXTRAS__",
}

SYNC_LOCK = threading.Lock()
SYNC_ROOMS = {}
SYNC_TTL_SEC = 12 * 3600
SYNC_MAX_VOTERS_PER_ROUND = 2000
SYNC_CONTROL_SALT = ""
SYNC_CONTROL_HASH = ""
SYNC_CREATE_FAILS = 0
SYNC_CREATE_RESET_MS = 0
SYNC_ALLOWED_CMDS = {
    "playPause",
    "next",
    "prev",
    "mixNow",
    "seek",
    "seekDelta",
    "restartSong",
    "setMasterVolume",
    "toggleMasterMute",
    "setStemGain",
    "setSpeed",
    "setContinuous",
    "setMixes",
    "setInterludesEnabled",
    "setFxMode",
    "setAutoLevel",
    "setAudioQuality",
    "setAppMode",
    "togglePhonetics",
    "changeLrcOffset",
    "changeLyricSize",
    "toggleFullscreen",
    "openVote",
    "resolveVote",
    "triggerInterlude",
    "selectTrack",
    "selectBlock",
    "promoteNext",
    "setB4Mode",
    "setB4Length",
    "playInterlude",
    "skipInterlude",
}

mimetypes.add_type("audio/flac", ".flac")
mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("audio/midi", ".mid")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/ttml+xml", ".ttml")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def get_lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    return "127.0.0.1"


def normalize_room(raw):
    clean = re.sub(r"[^A-Z0-9]", "", str(raw or "").upper())[:12]
    return clean if len(clean) >= 4 else ""


def hash_sync_pin(pin, salt):
    return hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()


def purge_expired_rooms(now_ms):
    dead = [k for k, v in SYNC_ROOMS.items() if now_ms > v.get("expiresAt", 0)]
    for k in dead:
        SYNC_ROOMS.pop(k, None)


class LocalCabinHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        pass

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Host-Token")

    def send_json(self, obj, status=200):
        payload = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_cors_headers()
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > 2 * 1024 * 1024:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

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

    def handle_sync_get(self, parsed):
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        now_ms = int(time.time() * 1000)

        if path == "/api/sync/health":
            self.send_json({"ok": True, "service": "noel-enp1-local-sync", "serverNowMs": now_ms})
            return True

        if path == "/api/sync/info":
            lan_url = f"http://{SERVER_LAN_IP}:{SERVER_PORT}/index.html"
            self.send_json({
                "ok": True,
                "local": True,
                "lanIp": SERVER_LAN_IP,
                "port": SERVER_PORT,
                "lanOrigin": f"http://{SERVER_LAN_IP}:{SERVER_PORT}",
                "lanUrl": lan_url,
                "syncAvailable": bool(SYNC_CONTROL_HASH),
                "serverNowMs": now_ms,
            })
            return True

        if path == "/api/sync/state":
            room = normalize_room((qs.get("room") or [""])[0])
            if not room:
                self.send_json({"ok": False, "error": "Código de sala inválido"}, 400)
                return True
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                ent = SYNC_ROOMS.get(room)
                if not ent:
                    self.send_json({"ok": False, "error": "Sala no encontrada"}, 404)
                    return True
                self.send_json({
                    "ok": True,
                    "roomCode": room,
                    "state": ent["state"],
                    "voteRoundId": ent["state"].get("voteRoundId") or "",
                    "voteCounts": ent["voteLedger"]["counts"] if ent["voteLedger"]["roundId"] == ent["state"].get("voteRoundId") else {},
                    "lastSeq": ent["lastSeq"],
                    "serverNowMs": now_ms,
                })
            return True

        if path == "/api/sync/cmds":
            room = normalize_room((qs.get("room") or [""])[0])
            host_tok = self.headers.get("X-Host-Token") or (qs.get("hostToken") or [""])[0]
            try:
                since = int((qs.get("since") or ["0"])[0])
            except ValueError:
                since = 0
            if not room or not host_tok:
                self.send_json({"ok": False, "error": "Faltan parámetros"}, 400)
                return True
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                ent = SYNC_ROOMS.get(room)
                if not ent:
                    self.send_json({"ok": False, "error": "Sala no encontrada"}, 404)
                    return True
                if not hmac.compare_digest(str(host_tok), str(ent["hostToken"])):
                    self.send_json({"ok": False, "error": "Token inválido"}, 403)
                    return True
                cmds = [c for c in ent["cmds"] if c["seq"] > since]
                self.send_json({
                    "ok": True,
                    "commands": cmds,
                    "lastSeq": ent["lastSeq"],
                    "voteRoundId": ent["state"].get("voteRoundId") or "",
                    "voteCounts": ent["voteLedger"]["counts"] if ent["voteLedger"]["roundId"] == ent["state"].get("voteRoundId") else {},
                    "serverNowMs": now_ms,
                })
            return True

        return False

    def handle_sync_post(self, parsed):
        global SYNC_CREATE_FAILS, SYNC_CREATE_RESET_MS
        path = parsed.path
        if not path.startswith("/api/sync/"):
            return False
        data = self.read_json_body()
        qs = urllib.parse.parse_qs(parsed.query)
        now_ms = int(time.time() * 1000)

        if path == "/api/sync/vote":
            room = normalize_room(data.get("room"))
            round_id = str(data.get("roundId") or "")[:64]
            voter_id = str(data.get("voterId") or "")[:80]
            track_id = str(data.get("trackId") or "")[:80]
            if not room or not round_id or not voter_id or not track_id:
                self.send_json({"ok": False, "error": "Faltan los datos del voto"}, 400)
                return True
            if not re.fullmatch(r"[A-Za-z0-9_-]{20,80}", voter_id):
                self.send_json({"ok": False, "error": "Identificador de votante inválido"}, 400)
                return True
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                ent = SYNC_ROOMS.get(room)
                if not ent:
                    self.send_json({"ok": False, "error": "Sala no encontrada"}, 404)
                    return True
                state = ent["state"]
                if not state.get("voteOpen") or round_id != state.get("voteRoundId"):
                    self.send_json({"ok": False, "error": "La votación ya terminó"}, 409)
                    return True
                candidates = state.get("voteCandidates") if isinstance(state.get("voteCandidates"), list) else []
                if not any(c.get("trackId") == track_id for c in candidates if isinstance(c, dict)):
                    self.send_json({"ok": False, "error": "Esa canción no está entre las opciones"}, 400)
                    return True
                ledger = ent.get("voteLedger") or {"roundId": round_id, "voters": {}, "counts": {}}
                if ledger.get("roundId") != round_id:
                    ledger = {"roundId": round_id, "voters": {}, "counts": {}}
                previous = ledger["voters"].get(voter_id)
                if previous:
                    if previous != track_id:
                        self.send_json({"ok": False, "error": "Ya registraste un voto en esta ronda", "votedTrackId": previous}, 409)
                        return True
                    self.send_json({"ok": True, "alreadyVoted": True, "votedTrackId": previous, "voteCounts": ledger["counts"]})
                    return True
                if len(ledger["voters"]) >= SYNC_MAX_VOTERS_PER_ROUND:
                    self.send_json({"ok": False, "error": "La votación alcanzó su límite de participantes"}, 429)
                    return True
                ledger["voters"][voter_id] = track_id
                ledger["counts"][track_id] = int(ledger["counts"].get(track_id, 0)) + 1
                ent["voteLedger"] = ledger
                self.send_json({"ok": True, "votedTrackId": track_id, "voteCounts": ledger["counts"]})
            return True

        if path == "/api/sync/room":
            pin = str(data.get("pin") or "")
            if not SYNC_CONTROL_HASH:
                self.send_json({"ok": False, "error": "La sincronización local no tiene una clave configurada"}, 503)
                return True
            with SYNC_LOCK:
                if now_ms > SYNC_CREATE_RESET_MS:
                    SYNC_CREATE_FAILS = 0
                    SYNC_CREATE_RESET_MS = now_ms + 300000
                if SYNC_CREATE_FAILS >= 10:
                    self.send_json({"ok": False, "error": "Demasiados intentos; espera 5 minutos"}, 429)
                    return True
                valid_control = hmac.compare_digest(hash_sync_pin(pin, SYNC_CONTROL_SALT), SYNC_CONTROL_HASH)
                if not valid_control:
                    SYNC_CREATE_FAILS += 1
                else:
                    SYNC_CREATE_FAILS = 0
            if not valid_control:
                self.send_json({"ok": False, "error": "Clave de control incorrecta"}, 403)
                return True
            code = normalize_room(data.get("roomCode"))
            if code != "NOELP1":
                self.send_json({"ok": False, "error": "La sala local debe usar el código NOELP1"}, 400)
                return True
            host_tok = secrets.token_hex(16)
            init_state = data.get("state") if isinstance(data.get("state"), dict) else {}
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                SYNC_ROOMS[code] = {
                    "roomCode": code,
                    "adminPinSalt": SYNC_CONTROL_SALT,
                    "adminPinHash": SYNC_CONTROL_HASH,
                    "hostToken": host_tok,
                    "expiresAt": now_ms + SYNC_TTL_SEC * 1000,
                    "state": {**init_state, "updatedAtMs": init_state.get("updatedAtMs") or now_ms, "serverReceivedAtMs": now_ms},
                    "voteLedger": {"roundId": str(init_state.get("voteRoundId") or ""), "voters": {}, "counts": {}},
                    "lastSeq": 0,
                    "cmds": [],
                    "fails": 0,
                    "failReset": now_ms + 300000,
                }
            self.send_json({
                "ok": True,
                "roomCode": code,
                "hostToken": host_tok,
                "serverNowMs": now_ms,
            })
            return True

        if path == "/api/sync/state":
            room = normalize_room(data.get("room") or (qs.get("room") or [""])[0])
            host_tok = self.headers.get("X-Host-Token") or data.get("hostToken") or ""
            st = data.get("state") if isinstance(data.get("state"), dict) else {}
            if not room or not host_tok:
                self.send_json({"ok": False, "error": "Faltan room o hostToken"}, 400)
                return True
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                ent = SYNC_ROOMS.get(room)
                if not ent:
                    self.send_json({"ok": False, "error": "Sala no encontrada"}, 404)
                    return True
                if not hmac.compare_digest(str(host_tok), str(ent["hostToken"])):
                    self.send_json({"ok": False, "error": "Token inválido"}, 403)
                    return True
                ent["expiresAt"] = now_ms + SYNC_TTL_SEC * 1000
                previous_round = ent["state"].get("voteRoundId")
                next_round = st.get("voteRoundId")
                if next_round and next_round != previous_round:
                    ent["voteLedger"] = {"roundId": next_round, "voters": {}, "counts": {}}
                ent["state"] = {**st, "updatedAtMs": st.get("updatedAtMs") or now_ms, "serverReceivedAtMs": now_ms}
            self.send_json({"ok": True, "serverNowMs": now_ms})
            return True

        if path in ("/api/sync/verify-pin", "/api/sync/cmd"):
            room = normalize_room(data.get("room"))
            pin = str(data.get("pin") or "")
            if not room or not pin:
                self.send_json({"ok": False, "error": "Ingresa sala y PIN"}, 400)
                return True
            with SYNC_LOCK:
                purge_expired_rooms(now_ms)
                ent = SYNC_ROOMS.get(room)
                if not ent:
                    self.send_json({"ok": False, "error": "Sala no encontrada"}, 404)
                    return True
                if now_ms > ent["failReset"]:
                    ent["fails"] = 0
                    ent["failReset"] = now_ms + 300000
                if ent["fails"] >= 10:
                    self.send_json({"ok": False, "error": "Demasiados intentos; espera 5 minutos"}, 429)
                    return True
                if not hmac.compare_digest(hash_sync_pin(pin, ent["adminPinSalt"]), ent["adminPinHash"]):
                    ent["fails"] += 1
                    self.send_json({"ok": False, "error": "PIN incorrecto"}, 403)
                    return True
                ent["fails"] = 0
                if path == "/api/sync/verify-pin":
                    self.send_json({"ok": True, "roomCode": room, "serverNowMs": now_ms})
                    return True
                cmd = str(data.get("cmd") or "")
                if cmd not in SYNC_ALLOWED_CMDS:
                    self.send_json({"ok": False, "error": "Comando no permitido"}, 400)
                    return True
                ent["lastSeq"] += 1
                seq = ent["lastSeq"]
                payload = data.get("payload") if isinstance(data.get("payload"), dict) else {}
                ent["cmds"] = (ent["cmds"] + [{"seq": seq, "cmd": cmd, "payload": payload, "ts": now_ms}])[-40:]
                ent["expiresAt"] = now_ms + SYNC_TTL_SEC * 1000
            self.send_json({"ok": True, "seq": seq, "serverNowMs": now_ms})
            return True

        if path == "/api/sync/close":
            room = normalize_room(data.get("room") or (qs.get("room") or [""])[0])
            host_tok = self.headers.get("X-Host-Token") or data.get("hostToken") or (qs.get("hostToken") or [""])[0]
            with SYNC_LOCK:
                ent = SYNC_ROOMS.get(room)
                if ent and hmac.compare_digest(str(host_tok), str(ent["hostToken"])):
                    SYNC_ROOMS.pop(room, None)
                elif ent:
                    self.send_json({"ok": False, "error": "Token inválido"}, 403)
                    return True
            self.send_json({"ok": True})
            return True

        self.send_json({"ok": False, "error": "Ruta no encontrada"}, 404)
        return True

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

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.send_file(send_body=False)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/sync/") and self.handle_sync_get(parsed):
            return
        self.send_file(send_body=True)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if self.handle_sync_post(parsed):
            return
        self.send_error(404, "Not found")

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/sync/room":
            qs = urllib.parse.parse_qs(parsed.query)
            room = normalize_room((qs.get("room") or [""])[0])
            host_tok = self.headers.get("X-Host-Token") or (qs.get("hostToken") or [""])[0]
            with SYNC_LOCK:
                ent = SYNC_ROOMS.get(room)
                if ent and not hmac.compare_digest(str(host_tok), str(ent["hostToken"])):
                    self.send_json({"ok": False, "error": "Token inválido"}, 403)
                    return
                if ent:
                    SYNC_ROOMS.pop(room, None)
            self.send_json({"ok": True})
            return
        self.send_error(404, "Not found")


def pick_port(bind_host, preferred):
    if preferred == 0:
        with socket.socket() as s:
            s.bind((bind_host, 0))
            return s.getsockname()[1]
    for p in range(preferred, preferred + 20):
        with socket.socket() as s:
            try:
                s.bind((bind_host, p))
                return p
            except OSError:
                continue
    with socket.socket() as s:
        s.bind((bind_host, 0))
        return s.getsockname()[1]


def main():
    global SERVER_PORT, SERVER_LAN_IP, SYNC_CONTROL_SALT, SYNC_CONTROL_HASH
    parser = argparse.ArgumentParser(description="Servidor local sin conexion y sincronizacion para Noel ENP 1")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    control_pin = os.environ.get("NOEL_SYNC_CONTROL_CODE", "")
    if not control_pin and sys.stdin.isatty():
        control_pin = getpass.getpass("Clave privada de control (no se guarda): ").strip()
    if len(control_pin) >= 8:
        SYNC_CONTROL_SALT = secrets.token_hex(16)
        SYNC_CONTROL_HASH = hash_sync_pin(control_pin, SYNC_CONTROL_SALT)
        del control_pin
    else:
        print("Sin clave privada: la cabina local funcionará, pero la sincronización queda desactivada.")

    port = pick_port(args.host, args.port)
    lan_ip = get_lan_ip()
    SERVER_PORT = port
    SERVER_LAN_IP = lan_ip
    srv = http.server.ThreadingHTTPServer((args.host, port), LocalCabinHandler)
    local_url = f"http://127.0.0.1:{port}/index.html"
    lan_url = f"http://{lan_ip}:{port}/index.html"
    print("============================================================")
    print("  Noel ENP 1 - Cabina Local Sin Conexion (Hi-Fi FLAC)")
    print(f"  PC Local:  {local_url}")
    print(f"  Red Wi-Fi: {lan_url}")
    print("  Manten esta ventana abierta durante el evento.")
    print("  Presiona Ctrl+C o cierra la ventana al terminar.")
    print("============================================================", flush=True)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(local_url)).start()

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
2. Cuando la ventana lo pida, escribe tu clave privada de control. No se mostrara en pantalla ni se guardara en archivos. Si se configura la variable NOEL_SYNC_CONTROL_CODE, no la volvera a pedir.
3. Se abrira tu navegador en http://127.0.0.1:8787/index.html automaticamente.
4. Para compartir la letra en la misma red Wi-Fi, inicia una sala desde Sincronizacion, elige Red Wi-Fi local y comparte el QR. El codigo publico local es NOELP1.
5. En el telefono, conecta la misma red Wi-Fi y abre el QR. La vista publica es ligera, muestra la letra y fonetica sincronizadas y no reproduce audio.
6. En el Bloque 4, si la cabina abre una votacion, el publico puede elegir una de hasta seis canciones; la cabina recibe los conteos y pasa la ganadora a la cola.
7. La consola remota controla el volumen general y solo muestra volumenes individuales si la cancion tiene pistas separadas.
8. Para transmisiones por Internet, usa el modo Nube con el codigo NOEL1 y el Worker preparado en cloudflare-worker/README.md.
9. No necesitas internet para reproducir en cabina: las pistas Hi-Fi FLAC, 320k, portadas y letras se leen directo del disco duro.
10. No cierres la ventana negra mientras estes reproduciendo el evento.

Proyecto escolar de Francés - ENP 1 "Gabino Barreda" UNAM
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
        os.path.join("assets", "fonts"),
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
    # Remove stale covers from the retired Bloque 4 Daft Punk / Weeknd set.
    local_covers_dir = os.path.join(LOCAL_DIR, "assets", "covers")
    if os.path.isdir(local_covers_dir):
        for fn in os.listdir(local_covers_dir):
            if fn.startswith("b4-dp-") and fn.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                os.remove(os.path.join(local_covers_dir, fn))
    shutil.copy2(os.path.join(PROJECT_DIR, "data", "phonetics.json"), os.path.join(LOCAL_DIR, "data", "phonetics.json"))
    shutil.copy2(os.path.join(PROJECT_DIR, "data", "translations.json"), os.path.join(LOCAL_DIR, "data", "translations.json"))
    shutil.copy2(os.path.join(PROJECT_DIR, "data", "stories.json"), os.path.join(LOCAL_DIR, "data", "stories.json"))


def rewrite_web_entry_to_local(entry, extras_filename_by_id, rework_map):
    out = json.loads(json.dumps(entry))
    sid = out["id"]
    hifi_aac_pref = bv.HIFI_BASE_URL + "/assets/audio/aac/"
    party_aac_pref = PARTY_BASE_URL + "/assets/audio/aac/"
    for st in out.get("stems", []):
        raw_mp3 = st["src"].split("?")[0]
        if raw_mp3.startswith("assets/audio/mp3/"):
            rel_mp3 = raw_mp3[len("assets/audio/mp3/"):]
            st["src"] = f"/local-audio/main-mp3/{rel_mp3}"
        elif raw_mp3.startswith(hifi_aac_pref):
            rel_aac = raw_aac = raw_mp3[len(hifi_aac_pref):]
            st["src"] = f"/local-audio/ext-hifi-aac/{rel_aac}"
        elif raw_mp3.startswith(party_aac_pref):
            rel_aac = raw_mp3[len(party_aac_pref):]
            st["src"] = f"/local-audio/ext-party-aac/{rel_aac}"

        raw_hifi = (st.get("srcHifi") or "").split("?")[0]
        if sid in rework_map:
            rework_fname = rework_map[sid]
            rework_abs = os.path.join(FEST_REWORK_FULL_DIR, rework_fname)
            if os.path.isfile(rework_abs):
                st["srcHifi"] = f"/local-audio/fest-rework/{url_q(rework_fname)}"
                out["hasHifi"] = True
                out["sourceFormat"] = "FLAC Hi-Fi Local (FEST REWORK)"
            else:
                # Respaldo local a AAC 320k si la carpeta externa FEST REWORK ya no está en C:\Users\liamc\Music
                st["srcHifi"] = st["src"]
                out["hasHifi"] = True
        elif sid in extras_filename_by_id and os.path.isfile(os.path.join(EXTRAS_DIR, extras_filename_by_id[sid])):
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
            elif out.get("kind") == "interlude" and not raw_hifi:
                out["hasHifi"] = False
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
        "/local-audio/ext-hifi-aac/": os.path.join(HIFI_DIR, "assets", "audio", "aac"),
        "/local-audio/ext-party-aac/": os.path.join(PARTY_DIR, "assets", "audio", "aac"),
        "/local-audio/fest-rework/": FEST_REWORK_FULL_DIR,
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

    rework_map = {}
    if os.path.isfile(FEST_REWORK_MAP_PATH):
        with open(FEST_REWORK_MAP_PATH, "r", encoding="utf-8") as f:
            rework_map = json.load(f)

    tracks_by_id = {t["id"]: rewrite_web_entry_to_local(t, extras_filename_by_id, rework_map) for t in web_cat["tracks"]}
    interludes = [rewrite_web_entry_to_local(it, extras_filename_by_id, rework_map) for it in web_cat["interludes"]]

    added_extra = 0
    for isid, fname, role in EXTRA_LOCAL_INTERLUDES:
        if os.path.isfile(os.path.join(EXTRAS_DIR, fname)):
            it = build_local_flac_track(isid, fname, role, 0, "Intermedio Musical", cache, overrides, is_interlude=True)
            interludes.append(it)
            added_extra += 1
        else:
            print(f"Skipping optional extra interlude (not found on disk): {fname}")

    with open(cache_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(cache, f, ensure_ascii=False, indent=2)

    local_blocks = json.loads(json.dumps(web_cat["blocks"]))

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
    assert len(ordered_tracks) == len(web_cat["tracks"]), f"Expected {len(web_cat['tracks'])} local tracks, got {len(ordered_tracks)}"
    assert len(interludes) == len(web_cat["interludes"]) + added_extra, f"Unexpected interludes: {len(interludes)}"
    local_b4 = next(b for b in local_blocks if b["id"] == 4)
    local_b6 = next(b for b in local_blocks if b["id"] == 6)
    assert len(local_b4["trackIds"]) >= 110, f"Expected >=110 B4 tracks, got {len(local_b4['trackIds'])}"
    assert len(local_b6["trackIds"]) == 10, f"Expected 10 B6 tracks, got {len(local_b6['trackIds'])}"
    assert "b6-payaso-de-rodeo" in tracks_by_id and tracks_by_id["b6-payaso-de-rodeo"].get("playToEnd") is True, "b6-payaso-de-rodeo missing playToEnd"
    local_b1 = next(b for b in local_blocks if b["id"] == 1)
    assert local_b1["trackIds"] == ["01-nutcracker", "03-enfant-tambour", "02-vive-le-vent"], f"Unexpected B1: {local_b1['trackIds']}"
    local_b3 = next(b for b in local_blocks if b["id"] == 3)
    assert local_b3["trackIds"] == ["05-voila"], f"Unexpected B3: {local_b3['trackIds']}"
    local_b5 = next(b for b in local_blocks if b["id"] == 5)
    assert local_b5["trackIds"] == ["12-burrito-sabanero"], f"Unexpected B5: {local_b5['trackIds']}"
    local_b7 = next(b for b in local_blocks if b["id"] == 7)
    assert local_b7["trackIds"] == ["06-la-vie-en-rose"], f"Unexpected B7: {local_b7['trackIds']}"
    assert "b6-no-rompas-mas" not in tracks_by_id, "Removed track b6-no-rompas-mas present"
    assert "07-ces-mots-stupides" not in tracks_by_id, "Removed track 07-ces-mots-stupides present"
    assert "11-navidad-esquina" not in tracks_by_id, "Removed track 11-navidad-esquina present"
    assert "05-voila" in tracks_by_id, "Restored track 05-voila missing"
    assert "05-derniere-danse" in tracks_by_id, "Missing track 05-derniere-danse"
    assert all(it["id"] != "int-dp-nightvision" for it in interludes), "Removed interlude int-dp-nightvision present"
    assert tracks_by_id["06-la-vie-en-rose"].get("playToEnd") is True, "06-la-vie-en-rose missing playToEnd"
    midi_ids = sorted(item["id"] for item in ordered_tracks if item.get("midi"))
    assert midi_ids == [
        "02-vive-le-vent",
        "03-enfant-tambour",
        "04-je-veux",
        "05-derniere-danse",
        "05-voila",
        "06-la-vie-en-rose",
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
        if item.get("kind") != "interlude":
            assert item.get("hasHifi") is True, f"Expected hasHifi=True for {item['id']}"
        assert os.path.isfile(os.path.join(LOCAL_DIR, item["cover"])), f"Missing local cover: {item['cover']}"
        if item.get("lrc"):
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["lrc"])), f"Missing local lrc: {item['lrc']}"
        if item.get("midi") and not item["midi"].get("maintenance"):
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["midi"]["src"])), f"Missing local midi json: {item['midi']['src']}"
            assert os.path.isfile(os.path.join(LOCAL_DIR, item["midi"]["mid"])), f"Missing local mid file: {item['midi']['mid']}"
        for st in item["stems"]:
            p1 = resolve_local_audio_file(st["src"])
            assert p1 and os.path.isfile(p1), f"Missing local stem src {st['src']} -> {p1}"
            if item.get("hasHifi") and st.get("srcHifi"):
                p2 = resolve_local_audio_file(st["srcHifi"])
                assert p2 and os.path.isfile(p2), f"Missing local stem srcHifi {st['srcHifi']} -> {p2}"

    # Write server_local.py, .bat launcher, and instructions
    srv_code = (
        SERVER_LOCAL_PY
        .replace("__MAIN_MP3__", os.path.join(PROJECT_DIR, "assets", "audio", "mp3"))
        .replace("__MAIN_HIFI__", os.path.join(PROJECT_DIR, "assets", "audio", "hifi"))
        .replace("__EXT_HIFI__", os.path.join(HIFI_DIR, "assets", "audio", "hifi"))
        .replace("__EXT_HIFI_AAC__", os.path.join(HIFI_DIR, "assets", "audio", "aac"))
        .replace("__EXT_PARTY_AAC__", os.path.join(PARTY_DIR, "assets", "audio", "aac"))
        .replace("__FEST_REWORK__", FEST_REWORK_FULL_DIR)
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
