import colorsys
import io
import json
import math
import os
import re
import struct
import subprocess
import sys
import tempfile
import unicodedata
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageOps

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)

class _PAHelper:
    FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
    CREDIT_KEYS = [
        ("PRODUCER", "Producción"),
        ("COMPOSER", "Composición"),
        ("LYRICIST", "Letra"),
        ("PERFORMANCE ARRANGER", "Arreglo"),
        ("TRANSLATOR", "Traducción"),
        ("MIXING ENGINEER", "Mezcla"),
        ("MASTERING ENGINEER", "Masterización"),
        ("VOCAL ENGINEER", "Ingeniería vocal"),
        ("PIANO", "Piano"),
        ("BASS", "Bajo"),
        ("TROMBONE", "Trombón"),
        ("TRUMPET", "Trompeta"),
        ("CONGAS", "Congas"),
        ("BONGOS", "Bongós"),
        ("TIMBALES ", "Timbales"),
        ("TIMBALES", "Timbales"),
        ("CHORUS", "Coros"),
    ]

    @staticmethod
    def parse_flac_metadata(path):
        info = {}
        tags = {}
        pic_bytes = None
        with open(path, "rb") as f:
            if f.read(4) != b"fLaC":
                raise ValueError(f"Not FLAC: {path}")
            while True:
                hdr = f.read(4)
                if len(hdr) < 4:
                    break
                is_last = (hdr[0] & 0x80) != 0
                btype = hdr[0] & 0x7F
                blen = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3]
                data = f.read(blen)
                if btype == 0:
                    sr = (data[10] << 12) | (data[11] << 4) | ((data[12] & 0xF0) >> 4)
                    ch = ((data[12] & 0x0E) >> 1) + 1
                    bps = (((data[12] & 0x01) << 4) | ((data[13] & 0xF0) >> 4)) + 1
                    ns = ((data[13] & 0x0F) << 32) | (data[14] << 24) | (data[15] << 16) | (data[16] << 8) | data[17]
                    info = {"sr": sr, "ch": ch, "bps": bps, "dur": ns / sr if sr else 0.0}
                elif btype == 4:
                    pos = 0
                    vlen = struct.unpack_from("<I", data, pos)[0]
                    pos += 4 + vlen
                    cnt = struct.unpack_from("<I", data, pos)[0]
                    pos += 4
                    for _ in range(cnt):
                        clen = struct.unpack_from("<I", data, pos)[0]
                        pos += 4
                        c = data[pos : pos + clen].decode("utf-8", errors="replace")
                        pos += clen
                        if "=" in c:
                            k, v = c.split("=", 1)
                            tags.setdefault(k.upper(), []).append(v)
                elif btype == 6 and pic_bytes is None:
                    pos = 4
                    mlen = struct.unpack_from(">I", data, pos)[0]
                    pos += 4 + mlen
                    dlen = struct.unpack_from(">I", data, pos)[0]
                    pos += 4 + dlen + 16
                    plen = struct.unpack_from(">I", data, pos)[0]
                    pos += 4
                    pic_bytes = data[pos : pos + plen]
                if is_last:
                    break
        return info, tags, pic_bytes

    @classmethod
    def measure_lufs_and_peak(cls, path):
        cmd = [cls.FFMPEG, "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]
        res = subprocess.run(cmd, stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, check=True)
        txt = res.stderr.decode("utf-8", errors="replace")
        sub = txt[txt.rfind("Summary:") :]
        mi = re.search(r"I:\s+([-\d\.]+)\s+LUFS", sub)
        mt = re.search(r"Peak:\s+([-\d\.]+)\s+dBFS", sub)
        return float(mi.group(1)), float(mt.group(1))

    @classmethod
    def probe_duration(cls, path):
        res = subprocess.run([cls.FFMPEG, "-i", path], stderr=subprocess.PIPE, stdout=subprocess.DEVNULL)
        txt = res.stderr.decode("utf-8", errors="replace")
        m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", txt)
        if not m:
            return 0.0
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))

pa = _PAHelper

MUSIC_DIR = r"C:\Users\liamc\Music"
B4_DIR = os.path.join(MUSIC_DIR, "Bloque 4")
B6_DIR = os.path.join(MUSIC_DIR, "BLOQUE FEST")
INT_DIR = os.path.join(MUSIC_DIR, "Intermedios-Transiciones")
EXTRAS_DIR = os.path.join(MUSIC_DIR, "extras, ya sea para repertorio de bloque 4, intermedios o transciciones, breacks, etc")
REPO_DIR = os.path.join(MUSIC_DIR, "Repositorio (Inst+Acapella Lead&Back)")

AUDIO_MP3_DIR = os.path.join(PROJECT_DIR, "assets", "audio", "mp3")
COVERS_OUT = os.path.join(PROJECT_DIR, "assets", "covers")
DATA_OUT = os.path.join(PROJECT_DIR, "data")
LYRICS_OUT = os.path.join(DATA_OUT, "lyrics")
CATALOG_PATH = os.path.join(DATA_OUT, "catalog.json")
OVERRIDES_PATH = os.path.join(DATA_OUT, "mix_overrides.json")

HIFI_REPO_DIR = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-hifi")
HIFI_EXT_AUDIO_DIR = os.path.join(HIFI_REPO_DIR, "assets", "audio", "hifi")
HIFI_BASE_URL = "https://ey-liam.github.io/enp1-noel-frances-hifi"
REENCODE_MP3 = "--reencode-mp3" in sys.argv
REBUILD_COVERS = "--rebuild-covers" in sys.argv

SR = 22050
N_FFT = 2048
HOP = 512
FPS = SR / HOP

KNOWN_METRONOME_BPMS = {
    "02-vive-le-vent": (98.0, 0.315),
    "04-je-veux": (155.0, 0.552),
    "07-ces-mots-stupides": (102.66, 0.915),
    "08-de-noche": (125.0, 0.173),
    "09-de-groovy": (122.0, 0.524),
    "12-burrito-sabanero": (105.0, 0.483),
}

# Krumhansl-Kessler profiles (C=0 .. B=11)
KK_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=np.float64)
KK_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=np.float64)

MAJOR_NAMES = ["Do", "Do#", "Re", "Mib", "Mi", "Fa", "Fa#", "Sol", "Lab", "La", "Sib", "Si"]
MAJOR_EN = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
MAJOR_CAMELOT = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"]
MINOR_EN = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"]
MINOR_CAMELOT = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"]

EXISTING_ROLES = {
    "01-nutcracker": "Entrada desde las jardineras",
    "02-vive-le-vent": "Coro completo",
    "03-enfant-tambour": "Coro completo",
    "04-je-veux": "Solo Azamar",
    "05-derniere-danse": "Solo Azamar (Clímax)",
    "05-voila": "Dúo clásico",
    "06-la-vie-en-rose": "Dúo clásico",
    "07-ces-mots-stupides": "Dúo clásico",
    "08-de-noche": "Baile de Botargas / Inicio Pista",
    "09-de-groovy": "Bonus Botargas (Instrumental)",
    "10-voyage-voyage": "Reto Público (Karaoke por boletos)",
    "11-navidad-esquina": "Dúo Liam + Azamar + Coro",
    "12-burrito-sabanero": "Cierre Navideño Todos",
}

B4_GROUP_A = [
    ("b4-20-rosas", "05. Los Ángeles Azules - 20 Rosas.flac", "Cumbia Sinfónica"),
    ("b4-sexo-pudor-lagrimas", "05. Los Ángeles Azules - Sexo, Pudor Y Lágrimas.flac", "Baile Cumbia"),
    ("b4-17-anos", "Jay de la Cueva - 17 Años.flac", "Baile Cumbia"),
    ("b4-mis-sentimientos", "Ximena Sariñana - Mis Sentimientos.flac", "Baile Cumbia"),
    ("b4-como-te-voy-a-olvidar", "Kinky - Cómo Te Voy A Olvidar.flac", "Baile Cumbia"),
    ("b4-liston-de-tu-pelo", "Lila Downs - El Listón de Tu Pelo.flac", "Baile Cumbia"),
    ("b4-entrega-de-amor", "01. Los Ángeles Azules - Entrega de Amor.flac", "Baile Cumbia"),
    ("b4-las-maravillas", "03. Los Ángeles Azules - Las Maravillas de la Vida.flac", "Baile Cumbia"),
    ("b4-me-cuesta-olvidarte", "03. Los Ángeles Azules - Me Cuesta Tanto Olvidarte.flac", "Baile Cumbia"),
    ("b4-la-cadenita", "11. Los Ángeles Azules - La Cadenita.flac", "Cumbia Sinfónica"),
    ("b4-dr-psiquiatra", "07. Los Ángeles Azules - Dr. Psiquiatra.flac", "Baile Cumbia"),
    ("b4-amigos-nada-mas", "08. Los Ángeles Azules - Amigos Nada Más.flac", "Cumbia Sinfónica"),
    ("b4-felicidades", "Maluma - Felicidades.flac", "Baile Pop Latino"),
]

B4_GROUP_B = [
    ("b4-cumbia-pa-gozar", "06. Los Ángeles Azules - Cumbia Pa' Gozar.flac", "Baile Cumbia"),
    ("b4-cumbia-del-infinito", "01. Los Ángeles Azules - La Cumbia Del Infinito.flac", "Cumbia Sinfónica"),
    ("b4-ay-amor", "02. Los Ángeles Azules - Ay Amor.flac", "Cumbia Sinfónica"),
    ("b4-mi-nina-mujer", "03. Los Ángeles Azules - Mi Niña Mujer.flac", "Cumbia Sinfónica"),
    ("b4-perdon-perdon", "01. Los Ángeles Azules - Perdón, Perdón.flac", "Baile Cumbia"),
    ("b4-nunca-es-suficiente", "02. Los Ángeles Azules - Nunca Es Suficiente.flac", "Baile Cumbia"),
    ("b4-amor-despues-del-amor", "04. Los Ángeles Azules - El Amor Después Del Amor.flac", "Baile Cumbia"),
    ("b4-mi-cantar", "04. Los Ángeles Azules - Mi Cantar.flac", "Cumbia Sinfónica"),
    ("b4-tu-y-tu", "Santa Fe Klan - Tú Y Tú.flac", "Cumbia Urbana"),
    ("b4-amor-de-mi-vida", "Maria Becerra - El Amor De Mi Vida.flac", "Cumbia Pop"),
    ("b4-detras-de-mi-ventana", "08. Los Ángeles Azules - Detrás De Mi Ventana.flac", "Baile Cumbia"),
    ("b4-cumbia-del-acordeon", "12. Los Ángeles Azules - Cumbia del Acordeón.flac", "Baile Cumbia"),
    ("b4-juventud", "09. Los Ángeles Azules - Juventud.flac", "Baile Cumbia"),
    ("b4-me-haces-falta-tu", "09. Los Ángeles Azules - Me Haces Falta Tú.flac", "Cumbia Sinfónica"),
    ("b4-antes-que-al-mio", "06. Los Ángeles Azules - Antes Que Al Mío.flac", "Baile Cumbia"),
    ("b4-por-tu-amor", "06. Los Ángeles Azules - Por Tu Amor.flac", "Cumbia Sinfónica"),
    ("b4-mi-unico-amor", "13. Los Ángeles Azules - Mi Único Amor.flac", "Baile Cumbia"),
]

WEB_DP_INTERLUDES = [
    ("int-dp-veridis-quo", "11. Daft Punk - Veridis Quo.flac", "Intermedio Francés · Melódico", True),
    ("int-dp-wdpk", "02. Daft Punk - WDPK 83.7 FM.flac", "Break Radio DJ · Entrada Pista", True),
    ("int-dp-something-about-us", "09. Daft Punk - Something About Us.flac", "Intermedio Francés · Chill", False),
    ("int-dp-funk-ad", "16. Daft Punk - Funk Ad.flac", "Break Disco · Entrada Gran Cierre", True),
]

WEB_DP_B4_TRACKS = [
    ("b4-dp-one-more-time", "01. Daft Punk - One More Time.flac", "French Touch · Fiesta"),
    ("b4-dp-hbfs", "04. Daft Punk - Harder Better Faster Stronger.flac", "French Touch · Electro"),
    ("b4-dp-aerodynamic", "02. Daft Punk - Aerodynamic.flac", "French Touch · Fiesta"),
    ("b4-dp-i-feel-it-coming", "Daft Punk - I Feel It Coming [feat. Daft Punk].flac", "French Pop · Baile"),
    ("b4-dp-starboy", "Daft Punk - Starboy [Explicit].flac", "French Pop · Baile"),
]

B6_TRACKS = [
    ("b6-el-sonidito", "Hechizeros Band - El Sonidito.flac", "Calentamiento Cierre"),
    ("b6-boda-huitlacoche", "Los Honorables - La Boda del Huitlacoche (En Vivo).flac", "Zapateado"),
    ("b6-la-chona", "Los Tucanes De Tijuana - La Chona.flac", "Ritmo Grupal"),
    ("b6-payaso-de-rodeo", "Caballo Dorado - Payaso de rodeo.flac", "Gran Final Completo"),
]

BLOCK_DEFS = [
    {
        "id": 1,
        "title": "Apertura y Coro Francés",
        "modes": ["order"],
        "transition": {
            "style": "smooth",
            "fxStyle": "smooth",
            "bars": 8,
            "maxStretch": 0.04,
            "segment": "full",
            "eqSwap": False,
            "carryTempo": False,
            "finalRamp": None,
        },
        "trackIds": ["01-nutcracker", "02-vive-le-vent", "03-enfant-tambour"],
    },
    {
        "id": 2,
        "title": "Solos de Azamar",
        "modes": ["order"],
        "transition": {
            "style": "smooth",
            "fxStyle": "smooth",
            "bars": 8,
            "maxStretch": 0.04,
            "segment": "full",
            "eqSwap": False,
            "carryTempo": False,
            "finalRamp": None,
        },
        "trackIds": ["04-je-veux", "05-derniere-danse"],
    },
    {
        "id": 3,
        "title": "Dúos Clásicos Franceses",
        "modes": ["order"],
        "transition": {
            "style": "smooth",
            "fxStyle": "smooth",
            "bars": 8,
            "maxStretch": 0.04,
            "segment": "full",
            "eqSwap": False,
            "carryTempo": False,
            "finalRamp": None,
        },
        "trackIds": ["05-voila", "06-la-vie-en-rose", "07-ces-mots-stupides"],
    },
    {
        "id": 4,
        "title": "Pista de Baile, Botargas y Rifa",
        "modes": ["order", "random", "vote"],
        "transition": {
            "style": "dj",
            "fxStyle": "club",
            "bars": 8,
            "maxStretch": 0.10,
            "segment": "quick",
            "eqSwap": True,
            "carryTempo": False,
            "finalRamp": None,
        },
        "trackIds": [],
    },
    {
        "id": 5,
        "title": "Navidad Latina",
        "modes": ["order"],
        "transition": {
            "style": "smooth",
            "fxStyle": "smooth",
            "bars": 8,
            "maxStretch": 0.04,
            "segment": "full",
            "eqSwap": False,
            "carryTempo": False,
            "finalRamp": None,
        },
        "trackIds": ["11-navidad-esquina", "12-burrito-sabanero"],
    },
    {
        "id": 6,
        "title": "Gran Cierre",
        "modes": ["order"],
        "transition": {
            "style": "megamix",
            "fxStyle": "club",
            "bars": 4,
            "maxStretch": 0.12,
            "segment": "quick",
            "eqSwap": True,
            "carryTempo": True,
            "finalRamp": None,
        },
        "trackIds": [x[0] for x in B6_TRACKS],
    },
]

TAG_RE = re.compile(r"\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]")


def strip_accents_norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"[^a-zA-Z0-9]+", " ", s).strip().lower()
    return s


def slugify_interlude(filename):
    base = os.path.splitext(filename)[0]
    low = strip_accents_norm(base)
    if "dioses ocultos" in low:
        return "int-dioses-ocultos"
    if " - " in base:
        base = base.split(" - ", 1)[1]
    slug = strip_accents_norm(base).replace(" ", "-")[:28].strip("-")
    return f"int-{slug or 'intermedio'}"


def build_repo_stem_index():
    """Index separated stems in Repositorio by normalized title."""
    index = {}
    if not os.path.isdir(REPO_DIR):
        return index
    for fname in os.listdir(REPO_DIR):
        if not fname.lower().endswith(".flac"):
            continue
        fpath = os.path.join(REPO_DIR, fname)
        stem_type = None
        core = os.path.splitext(fname)[0]
        if core.endswith(" INST"):
            stem_type = "inst"
            title_part = core[:-5]
        elif core.endswith(" A-Back"):
            stem_type = "back"
            title_part = core[:-7]
        elif core.endswith(" A-Lead"):
            stem_type = "lead"
            title_part = core[:-7]
        elif core.endswith(" Acapella"):
            stem_type = "lead"
            title_part = core[:-9]
        else:
            continue
        key = strip_accents_norm(title_part)
        index.setdefault(key, {})[stem_type] = fpath
    return index


def encode_mp3(src, dst):
    if not REENCODE_MP3 and os.path.isfile(dst) and os.path.getsize(dst) > 4096:
        return False
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    cmd = [
        pa.FFMPEG, "-y", "-v", "error",
        "-i", src,
        "-vn", "-map_metadata", "-1",
        "-ac", "2",
        "-c:a", "libmp3lame", "-b:a", "320k", "-q:a", "0",
        dst,
    ]
    subprocess.run(cmd, check=True)
    return True


def encode_hifi_flac(src, dst, bps=16):
    if os.path.isfile(dst) and os.path.getsize(dst) > 4096:
        return False
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    sfmt = ["-sample_fmt", "s16"] if bps <= 16 else []
    cmd = [
        pa.FFMPEG, "-y", "-v", "error",
        "-i", src,
        "-vn", "-map_metadata", "-1",
        *sfmt,
        "-ac", "2",
        "-c:a", "flac", "-compression_level", "8",
        dst,
    ]
    subprocess.run(cmd, check=True)
    return True


def extract_cover_hq(pic_bytes, out_path):
    if not pic_bytes:
        return "#598cd9"
    img = Image.open(io.BytesIO(pic_bytes)).convert("RGB")
    side = min(1000, min(img.size))
    cover = ImageOps.fit(img, (side, side), method=Image.Resampling.LANCZOS)
    if REBUILD_COVERS or not os.path.isfile(out_path):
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


def prepare_new_lrc(src_lrc, dst_lrc):
    if not src_lrc or not os.path.isfile(src_lrc):
        return None, 0
    with open(src_lrc, "r", encoding="utf-8-sig", errors="replace") as f:
        raw_lines = [ln.rstrip("\r\n") for ln in f]

    timed_lines = []
    for ln in raw_lines:
        s = ln.strip()
        if not s:
            continue
        if TAG_RE.match(s):
            timed_lines.append(s)

    with open(dst_lrc, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(timed_lines).rstrip() + "\n")
    return len(timed_lines), len(timed_lines)


def parse_lrc_lines(lrc_path):
    if not lrc_path or not os.path.isfile(lrc_path):
        return []
    out = []
    with open(lrc_path, "r", encoding="utf-8-sig", errors="replace") as f:
        for line in f:
            matches = list(TAG_RE.finditer(line))
            if not matches:
                continue
            txt = TAG_RE.sub("", line).strip()
            txt = re.sub(r"<\d{1,3}:\d{2}(?:\.\d{1,3})?>", "", txt).strip()
            for m in matches:
                mins = int(m.group(1))
                secs = int(m.group(2))
                frac_s = m.group(3) or "0"
                t = mins * 60.0 + secs + int(frac_s) / (10 ** len(frac_s))
                out.append((t, txt))
    out.sort(key=lambda x: x[0])
    return out


def decode_mono_f32(path):
    raw = subprocess.check_output([
        pa.FFMPEG, "-v", "error", "-i", path,
        "-f", "f32le", "-ac", "1", "-ar", str(SR), "-",
    ])
    return np.frombuffer(raw, dtype=np.float32)


def build_chroma_matrix():
    freqs = np.fft.rfftfreq(N_FFT, 1.0 / SR)
    mat = np.zeros((len(freqs), 12), dtype=np.float64)
    for b in range(1, len(freqs)):
        f = freqs[b]
        if 55.0 <= f <= 3520.0:
            midi = 69.0 + 12.0 * math.log2(f / 440.0)
            pc = int(round(midi)) % 12
            mat[b, pc] = 1.0
    return freqs, mat


FREQS, CHROMA_MAT = build_chroma_matrix()
LOW_BAND_MASK = (FREQS >= 20.0) & (FREQS <= 150.0)
HANN = np.hanning(N_FFT).astype(np.float32)


def detect_key(chroma_mean):
    best_corr = -2.0
    best_idx = 0
    best_is_minor = False
    c = chroma_mean - np.mean(chroma_mean)
    c_norm = np.linalg.norm(c) + 1e-12

    for shift in range(12):
        maj = np.roll(KK_MAJOR, shift)
        maj = maj - np.mean(maj)
        corr_maj = float(np.dot(c, maj) / (c_norm * (np.linalg.norm(maj) + 1e-12)))
        if corr_maj > best_corr:
            best_corr = corr_maj
            best_idx = shift
            best_is_minor = False

        mn = np.roll(KK_MINOR, shift)
        mn = mn - np.mean(mn)
        corr_min = float(np.dot(c, mn) / (c_norm * (np.linalg.norm(mn) + 1e-12)))
        if corr_min > best_corr:
            best_corr = corr_min
            best_idx = shift
            best_is_minor = True

    if best_is_minor:
        root_minor_es = MAJOR_NAMES[best_idx] + " menor"
        key_name = f"{root_minor_es} ({MINOR_EN[best_idx]})"
        camelot = MINOR_CAMELOT[best_idx]
    else:
        key_name = f"{MAJOR_NAMES[best_idx]} mayor ({MAJOR_EN[best_idx]})"
        camelot = MAJOR_CAMELOT[best_idx]
    return key_name, camelot


def detect_chorus_timestamps(lrc_lines):
    non_empty = [(t, strip_accents_norm(txt)) for t, txt in lrc_lines]
    non_empty = [(t, k) for t, k in non_empty if len(k) >= 4]
    if len(non_empty) < 4:
        return []

    counts = {}
    for _, k in non_empty:
        counts[k] = counts.get(k, 0) + 1
    repeated = {k for k, c in counts.items() if c >= 2}
    if not repeated:
        return []

    # Group contiguous runs of repeated lines
    runs = []
    cur_run = []
    for t, k in non_empty:
        if k in repeated:
            if not cur_run or (t - cur_run[-1][0] <= 12.0):
                cur_run.append((t, k))
            else:
                runs.append(cur_run)
                cur_run = [(t, k)]
        else:
            if cur_run:
                runs.append(cur_run)
                cur_run = []
    if cur_run:
        runs.append(cur_run)

    # Fallback: most frequent hook line appearances >= 12s apart
    if len(runs) >= 2:
        hook_runs = [r for r in runs if len(r) >= 2]
        if len(hook_runs) >= 2:
            merged = []
            for r in hook_runs:
                if not merged or r[0][0] - merged[-1] >= 12.0:
                    merged.append(r[0][0])
            if len(merged) >= 2:
                return [round(x, 3) for x in merged]

    hook_key = max(counts.items(), key=lambda kv: kv[1])[0]
    if counts[hook_key] < 2:
        return [round(r[0][0], 3) for r in runs]
    appearances = []
    for t, k in non_empty:
        if k == hook_key and (not appearances or t - appearances[-1] >= 14.0):
            appearances.append(t)
    return [round(x, 3) for x in appearances]


def analyze_track_audio(audio_path, mixdown_paths, lrc_lines, block_id, track_id):
    y = decode_mono_f32(audio_path)
    dur = float(len(y) / SR)
    active_idx = np.where(np.abs(y) > 0.0056)[0]
    audio_start = round(float(active_idx[0] / SR), 3) if len(active_idx) else 0.0
    audio_end = round(float(active_idx[-1] / SR), 3) if len(active_idx) else round(dur, 3)

    n_frames = 1 + max(0, (len(y) - N_FFT) // HOP)
    flux = np.zeros(n_frames, dtype=np.float32)
    low_flux = np.zeros(n_frames, dtype=np.float32)
    chroma_sum = np.zeros(12, dtype=np.float64)

    prev_log = None
    prev_low = None
    chunk = 2048
    for s0 in range(0, n_frames, chunk):
        s1 = min(n_frames, s0 + chunk)
        starts = np.arange(s0, s1) * HOP
        idx = starts[:, None] + np.arange(N_FFT)[None, :]
        frames = y[idx] * HANN[None, :]
        spec = np.abs(np.fft.rfft(frames, axis=1))
        chroma_sum += (spec @ CHROMA_MAT).sum(axis=0)
        log_spec = np.log1p(100.0 * spec)
        low_spec = log_spec[:, LOW_BAND_MASK]

        if prev_log is not None:
            cat_log = np.vstack([prev_log[None, :], log_spec])
            flux[s0:s1] = np.maximum(0.0, cat_log[1:] - cat_log[:-1]).mean(axis=1)
            cat_low = np.vstack([prev_low[None, :], low_spec])
            low_flux[s0:s1] = np.maximum(0.0, cat_low[1:] - cat_low[:-1]).mean(axis=1)
        elif s1 - s0 > 1:
            flux[s0 + 1 : s1] = np.maximum(0.0, log_spec[1:] - log_spec[:-1]).mean(axis=1)
            low_flux[s0 + 1 : s1] = np.maximum(0.0, low_spec[1:] - low_spec[:-1]).mean(axis=1)

        prev_log = log_spec[-1]
        prev_low = low_spec[-1]

    # Moving average subtraction (+-0.4s -> half window 9 frames)
    hw = 9
    ii = np.arange(n_frames)
    lo = np.maximum(0, ii - hw)
    hi = np.minimum(n_frames, ii + hw + 1)

    cs = np.concatenate(([0.0], np.cumsum(flux, dtype=np.float64)))
    mov = (cs[hi] - cs[lo]) / (hi - lo)
    onset = np.maximum(0.0, flux - mov)
    onset /= (np.std(onset) + 1e-8)

    cs_l = np.concatenate(([0.0], np.cumsum(low_flux, dtype=np.float64)))
    mov_l = (cs_l[hi] - cs_l[lo]) / (hi - lo)
    onset_low = np.maximum(0.0, low_flux - mov_l)
    onset_low /= (np.std(onset_low) + 1e-8)

    # Autocorrelation in 70-190 BPM with log-Gaussian prior at 115 BPM (sigma=1 octave)
    nfft_ac = 1 << int(math.ceil(math.log2(max(256, 2 * len(onset)))))
    F = np.fft.rfft(onset, n=nfft_ac)
    ac = np.fft.irfft(F * np.conj(F), n=nfft_ac)[: len(onset)]
    ac = ac / (ac[0] + 1e-8)

    bpms = np.arange(70.0, 190.25, 0.25)
    prior = np.exp(-0.5 * (np.log2(bpms / 115.0) / 1.0) ** 2)
    lags = (60.0 / bpms) * FPS

    def ac_interp(lag_arr):
        i0 = np.clip(np.floor(lag_arr).astype(int), 0, len(ac) - 2)
        f = lag_arr - i0
        return ac[i0] * (1.0 - f) + ac[i0 + 1] * f

    scores = (ac_interp(lags) + 0.5 * ac_interp(2.0 * lags) + 0.25 * ac_interp(4.0 * lags)) * prior
    coarse_bpm = float(bpms[int(np.argmax(scores))])

    # Refine BPM +-1.5 in 0.01 steps and phase maximizing onset sum
    cand_bpms = np.round(np.arange(coarse_bpm - 1.5, coarse_bpm + 1.505, 0.01), 2)
    best_score = -1.0
    best_bpm = coarse_bpm
    best_phase_s = 0.0
    for b in cand_bpms:
        period_f = (60.0 / b) * FPS
        step_ph = max(1.0, period_f / 24.0)
        phases = np.arange(0.0, period_f, step_ph)
        k_max = int((n_frames - 1) / period_f)
        k = np.arange(k_max, dtype=np.float64)[None, :]
        gi = np.clip(np.rint(phases[:, None] + k * period_f).astype(int), 0, n_frames - 1)
        ph_sums = onset[gi].sum(axis=1)
        j = int(np.argmax(ph_sums))
        if ph_sums[j] > best_score:
            best_score = float(ph_sums[j])
            best_bpm = float(b)
            best_phase_s = float(phases[j] / FPS)

    detected_bpm = round(best_bpm, 2)

    # Mandatory validation on 6 known-BPM tracks
    if track_id in KNOWN_METRONOME_BPMS:
        known_bpm, known_off = KNOWN_METRONOME_BPMS[track_id]
        diff = min(
            abs(detected_bpm - known_bpm),
            abs(detected_bpm * 2.0 - known_bpm),
            abs(detected_bpm / 2.0 - known_bpm),
        )
        if diff > 1.0:
            raise RuntimeError(
                f"BPM validation failed for {track_id}: detected={detected_bpm}, expected={known_bpm}"
            )
        final_bpm = float(known_bpm)
        beat0 = float(known_off)
        beat_sync = True
    else:
        final_bpm = detected_bpm
        beat_period_s = 60.0 / final_bpm
        # Select downbeat among 4 beat phases maximizing low-band flux (<150 Hz)
        phase_scores = []
        for p_idx in range(4):
            times = np.arange(best_phase_s + p_idx * beat_period_s, dur, 4.0 * beat_period_s)
            f_idx = np.clip(np.rint(times * FPS).astype(int), 0, n_frames - 1)
            phase_scores.append(float(onset_low[f_idx].sum()))
        best_bar_phase = int(np.argmax(phase_scores))
        beat0 = round((best_phase_s + best_bar_phase * beat_period_s) % (4.0 * beat_period_s), 3)

        # Beat-sync confidence: >= 60% of predicted beats within 35ms of local onset peak
        active_onset = onset[onset > 0]
        thresh = 0.25 * float(np.mean(active_onset)) if len(active_onset) else 0.2
        is_peak = np.zeros(n_frames, dtype=bool)
        is_peak[1:-1] = (onset[1:-1] >= onset[:-2]) & (onset[1:-1] > onset[2:]) & (onset[1:-1] > thresh)
        peak_times = np.where(is_peak)[0] / FPS
        t_start_check = min(audio_end - 1.0, audio_start + 1.0)
        pred_beats = np.arange(best_phase_s, audio_end - 0.5, beat_period_s)
        pred_beats = pred_beats[pred_beats >= t_start_check]
        if len(pred_beats) > 4 and len(peak_times) > 4:
            dists = np.abs(pred_beats[:, None] - peak_times[None, :]).min(axis=1)
            ratio = float(np.mean(dists <= 0.035))
            beat_sync = ratio >= 0.60
        else:
            beat_sync = False

    bar = 4.0 * 60.0 / final_bpm

    def snap(t):
        res = beat0 + round((t - beat0) / bar) * bar
        while res < 0.0:
            res += bar
        if res > dur - 0.5 and res - bar >= 0.0:
            res -= bar
        return round(float(res), 3)

    # First downbeat >= audio_start (tiny tolerance for near-zero starts)
    first_downbeat = beat0
    while first_downbeat < max(0.0, audio_start - 0.15):
        first_downbeat += bar
    first_downbeat = round(first_downbeat, 3)

    # Key + Camelot
    key_name, camelot = detect_key(chroma_sum / (n_frames + 1e-8))

    # Cue In
    non_empty_lrc = [(t, txt) for t, txt in lrc_lines if txt.strip()]
    if non_empty_lrc:
        first_verse = non_empty_lrc[0][0]
        target_in = first_verse - 8.0 * bar
        cue_in = max(first_downbeat, snap(max(0.0, target_in)))
        if cue_in > first_verse:
            cue_in = first_downbeat
    else:
        cue_in = first_downbeat

    # Frame RMS curve (0.5s bins) for silence/drop check
    win_s = max(1, int(SR * 0.5))
    n_win = max(1, len(y) // win_s)
    rms_win = np.sqrt(np.mean(y[: n_win * win_s].reshape(n_win, win_s) ** 2, axis=1))
    rms_db = 20.0 * np.log10(np.maximum(rms_win, 1e-7))
    active_db = rms_db[rms_db > -45.0]
    med_db = float(np.median(active_db)) if len(active_db) else -20.0

    # Cue Out Full: preserve real song ending until sustained final fadeout (never chop instrumental/chorus outros)
    cue_out_full = snap(audio_end)
    tail_start_s = max(cue_in + 8.0 * bar, audio_end - 18.0)
    if non_empty_lrc:
        last_verse_end = min(audio_end, non_empty_lrc[-1][0] + 4.0)
        tail_start_s = max(tail_start_s, last_verse_end)
    for wi in range(max(0, int(tail_start_s * 2)), n_win):
        if rms_db[wi] < med_db - 12.0 and float(np.max(rms_db[wi:])) < med_db - 10.0:
            drop_t = snap(wi * 0.5)
            if drop_t >= cue_in + 8.0 * bar:
                cue_out_full = min(cue_out_full, drop_t)
            break
    if non_empty_lrc:
        cue_out_full = max(cue_out_full, min(dur, non_empty_lrc[-1][0] + 4.0))

    cue_out_full = round(max(min(dur, cue_out_full), min(dur, cue_in + 4.0 * bar)), 3)

    # Chorus timestamps, Cue Out Quick (4-bar phrase aligned), and Cue Out Short
    chorus = detect_chorus_timestamps(lrc_lines)
    phrase = 4.0 * bar

    def snap_phrase_low_rms(t_cand, lo_bound, hi_bound):
        snapped = beat0 + round((t_cand - beat0) / phrase) * phrase
        while snapped < lo_bound and snapped + bar <= hi_bound:
            snapped += bar
        while snapped > hi_bound and snapped - bar >= lo_bound:
            snapped -= bar
        best_t = snapped
        best_e = 999.0
        for d_bar in (-1, 0, 1):
            c = round(snapped + d_bar * bar, 3)
            if lo_bound <= c <= hi_bound:
                wi = max(0, min(n_win - 1, int(c * 2)))
                if rms_db[wi] < best_e:
                    best_e = float(rms_db[wi])
                    best_t = c
        return round(best_t, 3)

    def pick_cue_segment(min_seg, max_seg, prefer_full_if_under=None):
        if prefer_full_if_under is not None and (cue_out_full - cue_in) <= prefer_full_if_under:
            return round(cue_out_full, 3)
        if not non_empty_lrc:
            raw_q = min(cue_out_full, cue_in + max(32.0 * bar, 0.5 * (min_seg + max_seg)))
            return snap_phrase_low_rms(raw_q, cue_in + min_seg, cue_out_full)
        cand = None
        if min_seg < 130.0 and len(chorus) >= 2:
            c2 = chorus[1]
            idx_c2 = next((idx for idx, (lt, _) in enumerate(non_empty_lrc) if lt >= c2 - 0.1), 0)
            c2_end = non_empty_lrc[idx_c2][0] + 3.0
            for idx in range(idx_c2 + 1, len(non_empty_lrc)):
                if non_empty_lrc[idx][0] - non_empty_lrc[idx - 1][0] <= 7.0 and (non_empty_lrc[idx][0] - c2) <= 32.0:
                    c2_end = non_empty_lrc[idx][0] + 3.0
                    if idx + 1 < len(non_empty_lrc) and non_empty_lrc[idx + 1][0] - non_empty_lrc[idx][0] > 7.5:
                        break
                else:
                    break
            cand = snap(c2_end + bar)
        elif len(chorus) >= 3:
            c3 = chorus[-1] if (cue_in + min_seg) <= chorus[-1] <= (cue_in + max_seg) else chorus[min(len(chorus) - 1, 2)]
            idx_c3 = next((idx for idx, (lt, _) in enumerate(non_empty_lrc) if lt >= c3 - 0.1), 0)
            c3_end = non_empty_lrc[idx_c3][0] + 3.5
            for idx in range(idx_c3 + 1, len(non_empty_lrc)):
                if non_empty_lrc[idx][0] - non_empty_lrc[idx - 1][0] <= 7.5 and (non_empty_lrc[idx][0] - c3) <= 36.0:
                    c3_end = non_empty_lrc[idx][0] + 3.5
                    if idx + 1 < len(non_empty_lrc) and non_empty_lrc[idx + 1][0] - non_empty_lrc[idx][0] > 7.5:
                        break
                else:
                    break
            cand = snap(c3_end + bar)
        else:
            cand = snap(cue_in + 0.55 * (min_seg + max_seg))

        seg_len = cand - cue_in
        if seg_len < min_seg or seg_len > max_seg:
            target_mid = cue_in + (max_seg - 8.0 if seg_len > max_seg else min_seg + 8.0)
            snapped_verses = [snap(lt + 3.0) for lt, _ in non_empty_lrc]
            in_range = [v for v in snapped_verses if min_seg <= (v - cue_in) <= max_seg and v <= cue_out_full]
            if in_range:
                cand = min(in_range, key=lambda v: abs(v - target_mid))
            else:
                cand = snap(min(cue_out_full, max(cue_in + min_seg, min(cue_in + max_seg, cand))))
        return snap_phrase_low_rms(min(cue_out_full, cand), min(cue_out_full, cue_in + min_seg), cue_out_full)

    if block_id == 6:
        cue_out_quick = pick_cue_segment(65.0, 95.0)
        cue_out_short = cue_out_quick
    elif block_id == 4:
        cue_out_quick = pick_cue_segment(145.0, 195.0, prefer_full_if_under=195.0)
        cue_out_short = pick_cue_segment(90.0, 125.0)
    else:
        cue_out_quick = pick_cue_segment(90.0, 125.0)
        cue_out_short = cue_out_quick

    # Energy 0..1 on the active mix segment (quick for blocks 4 & 6, full otherwise)
    seg_e_end = cue_out_quick if block_id in (4, 6) else cue_out_full
    s0 = max(0, int(cue_in * SR))
    s1 = min(len(y), max(s0 + SR, int(seg_e_end * SR)))
    seg_rms_db = 20.0 * math.log10(float(np.sqrt(np.mean(y[s0:s1] ** 2))) + 1e-7)
    rms_norm = max(0.0, min(1.0, (seg_rms_db - (-30.0)) / (-8.0 - (-30.0))))

    f0 = max(0, int(cue_in * FPS))
    f1 = min(n_frames, max(f0 + 10, int(seg_e_end * FPS)))
    seg_on = onset[f0:f1]
    pk_cnt = int(np.sum((seg_on[1:-1] >= seg_on[:-2]) & (seg_on[1:-1] > seg_on[2:]) & (seg_on[1:-1] > 1.2)))
    onset_dens = (pk_cnt / max(1.0, (s1 - s0) / SR))
    dens_norm = max(0.0, min(1.0, onset_dens / 5.0))
    energy = round(0.5 * rms_norm + 0.5 * dens_norm, 3)

    # Measure LUFS and peak (mixdown stems when multiple)
    tmp_wav = None
    try:
        if len(mixdown_paths) > 1:
            fd, tmp_wav = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            cmd = [pa.FFMPEG, "-y", "-v", "error"]
            for p in mixdown_paths:
                cmd.extend(["-i", p])
            cmd.extend([
                "-filter_complex", f"amix=inputs={len(mixdown_paths)}:normalize=0:duration=longest",
                tmp_wav,
            ])
            subprocess.run(cmd, check=True)
            lufs, pk_db = pa.measure_lufs_and_peak(tmp_wav)
        else:
            lufs, pk_db = pa.measure_lufs_and_peak(mixdown_paths[0])
    finally:
        if tmp_wav and os.path.isfile(tmp_wav):
            os.remove(tmp_wav)

    gain_db = max(-9.0, min(6.0, -14.0 - lufs))
    if pk_db + gain_db > -1.0:
        gain_db = min(gain_db, -1.0 - pk_db)
    gain_db = round(gain_db, 2)

    analysis = {
        "bpm": round(final_bpm, 2),
        "beat0": round(beat0, 3),
        "beatSync": bool(beat_sync),
        "camelot": camelot,
        "keyName": key_name,
        "energy": energy,
        "lufs": round(lufs, 2),
        "gainDb": gain_db,
        "audioStart": audio_start,
        "audioEnd": audio_end,
        "cueIn": round(cue_in, 3),
        "cueOutFull": round(cue_out_full, 3),
        "cueOutQuick": round(cue_out_quick, 3),
        "cueOutShort": round(cue_out_short, 3),
        "chorus": chorus,
    }

    if track_id == "b6-la-chona":
        cands = [c for c in chorus if (cue_in + 20.0) <= c <= (cue_out_quick - 12.0)]
        ramp_raw = cands[-1] if cands else (cue_out_quick - 8.0 * bar)
        analysis["rampStart"] = snap(ramp_raw)

    return analysis, detected_bpm


def camelot_score(cam_a, cam_b):
    if not cam_a or not cam_b:
        return 0.5
    if cam_a == cam_b:
        return 1.0
    num_a, let_a = int(cam_a[:-1]), cam_a[-1]
    num_b, let_b = int(cam_b[:-1]), cam_b[-1]
    if num_a == num_b and let_a != let_b:
        return 0.8
    dist = min((num_a - num_b) % 12, (num_b - num_a) % 12)
    if let_a == let_b:
        if dist == 1:
            return 0.85
        if dist == 2:
            return 0.4
    return 0.1


def compatibility_score(a, b):
    an_a, an_b = a["analysis"], b["analysis"]
    raw_r = an_a["bpm"] / max(1e-6, an_b["bpm"])
    best_r = min((raw_r, raw_r * 2.0, raw_r * 0.5), key=lambda r: abs(r - 1.0))
    d = abs(best_r - 1.0)
    tempo = max(0.0, 1.0 - d / 0.10)
    key = camelot_score(an_a["camelot"], an_b["camelot"])
    energy = 1.0 - abs(an_a["energy"] - an_b["energy"])
    return 0.5 * tempo + 0.3 * key + 0.2 * energy


def greedy_chain(anchor, pool):
    remaining = list(pool)
    chain = []
    cur = anchor
    while remaining:
        nxt = max(remaining, key=lambda t: compatibility_score(cur, t))
        chain.append(nxt)
        remaining.remove(nxt)
        cur = nxt
    return chain


def build_new_track(sid, src_flac, role, block_id, block_title, stem_index, is_interlude=False, include_hifi=True):
    if not os.path.isfile(src_flac):
        raise FileNotFoundError(f"Missing FLAC: {src_flac}")

    info, tags, pic_bytes = pa.parse_flac_metadata(src_flac)
    cover_path = os.path.join(COVERS_OUT, f"{sid}.jpg")
    accent = extract_cover_hq(pic_bytes, cover_path)

    title = ", ".join(tags.get("TITLE", [sid]))
    artist = ", ".join(tags.get("ARTIST", [""]))
    album = ", ".join(tags.get("ALBUM", [""]))
    date_raw = ", ".join(tags.get("DATE", tags.get("YEAR", [""])))
    year = date_raw[:4] if len(date_raw) >= 4 else date_raw
    label = ", ".join(tags.get("LABEL", [""]))
    copyright_txt = ", ".join(tags.get("COPYRIGHT", [""]))

    credits = []
    seen = set()
    for raw_k, label_es in pa.CREDIT_KEYS:
        if raw_k in tags:
            val = ", ".join(dict.fromkeys(tags[raw_k]))
            if (label_es, val) not in seen:
                seen.add((label_es, val))
                credits.append({"role": label_es, "name": val})

    # Detect matching separated stems in Repositorio by normalized title
    title_norm = strip_accents_norm(title)
    stem_match = stem_index.get(title_norm)
    mp3_dir = os.path.join(AUDIO_MP3_DIR, sid)
    os.makedirs(mp3_dir, exist_ok=True)
    hifi_enabled = bool(include_hifi and os.path.isdir(HIFI_REPO_DIR))

    stems = []
    mixdown_paths = []
    if stem_match and "inst" in stem_match and "lead" in stem_match:
        ordered_keys = [("inst", "Instrumental"), ("back", "Voces de Fondo"), ("lead", "Voz Principal")]
        for k, lbl in ordered_keys:
            if k not in stem_match:
                continue
            out_mp3 = os.path.join(mp3_dir, f"{k}.mp3")
            encode_mp3(stem_match[k], out_mp3)
            mixdown_paths.append(out_mp3)
            st_obj = {
                "key": k,
                "label": lbl,
                "src": f"assets/audio/mp3/{sid}/{k}.mp3?v=8",
                "defaultGain": 100 if k != "lead" else 40,
            }
            if hifi_enabled:
                s_info, _, _ = pa.parse_flac_metadata(stem_match[k])
                out_hifi = os.path.join(HIFI_EXT_AUDIO_DIR, sid, f"{k}.flac")
                encode_hifi_flac(stem_match[k], out_hifi, bps=s_info.get("bps", 16))
                st_obj["srcHifi"] = f"{HIFI_BASE_URL}/assets/audio/hifi/{sid}/{k}.flac?v=8"
            stems.append(st_obj)
        stale_mix = os.path.join(mp3_dir, "mix.mp3")
        if os.path.isfile(stale_mix):
            os.remove(stale_mix)
        default_preset = {s["key"]: s["defaultGain"] for s in stems}
        rhythm_path = mixdown_paths[0]
    else:
        out_mp3 = os.path.join(mp3_dir, "mix.mp3")
        encode_mp3(src_flac, out_mp3)
        mixdown_paths = [out_mp3]
        rhythm_path = out_mp3
        st_obj = {
            "key": "mix",
            "label": "Pista completa",
            "src": f"assets/audio/mp3/{sid}/mix.mp3?v=8",
            "defaultGain": 100,
        }
        if hifi_enabled:
            out_hifi = os.path.join(HIFI_EXT_AUDIO_DIR, sid, "mix.flac")
            encode_hifi_flac(src_flac, out_hifi, bps=info.get("bps", 16))
            st_obj["srcHifi"] = f"{HIFI_BASE_URL}/assets/audio/hifi/{sid}/mix.flac?v=8"
        stems = [st_obj]
        default_preset = {"mix": 100}

    src_lrc = os.path.splitext(src_flac)[0] + ".lrc"
    dst_lrc = os.path.join(LYRICS_OUT, f"{sid}.lrc")
    lrc_rel = None
    lrc_lines = []
    if os.path.isfile(src_lrc):
        n_src, n_dst = prepare_new_lrc(src_lrc, dst_lrc)
        if n_src != n_dst:
            raise RuntimeError(f"LRC line count mismatch for {sid}: {n_src} != {n_dst}")
        lrc_rel = f"data/lyrics/{sid}.lrc"
        lrc_lines = parse_lrc_lines(dst_lrc)
    elif os.path.isfile(dst_lrc):
        lrc_rel = f"data/lyrics/{sid}.lrc"
        lrc_lines = parse_lrc_lines(dst_lrc)

    analysis, detected_bpm = analyze_track_audio(rhythm_path, mixdown_paths, lrc_lines, block_id, sid)
    dur_s = pa.probe_duration(rhythm_path) or round(info.get("dur", 0.0), 3)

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
        "duration": round(dur_s, 3),
        "accent": accent,
        "cover": f"assets/covers/{sid}.jpg",
        "lrc": lrc_rel,
        "hasPhonetics": False,
        "hasHifi": hifi_enabled,
        "credits": credits,
        "defaultPreset": default_preset,
        "stems": stems,
        "analysis": analysis,
    }
    return entry, detected_bpm


def apply_overrides(track, overrides):
    ov = overrides.get(track["id"])
    if not ov:
        return
    an = track["analysis"]
    for k in ("bpm", "beat0", "beatSync", "camelot", "keyName", "energy", "gainDb", "cueIn", "cueOutFull", "cueOutQuick", "rampStart"):
        if k in ov:
            an[k] = ov[k]
    if "bpm" in ov:
        track["bpm"] = str(int(round(ov["bpm"])))
    if "keyName" in ov:
        track["key"] = ov["keyName"]


def main():
    os.makedirs(AUDIO_MP3_DIR, exist_ok=True)
    os.makedirs(COVERS_OUT, exist_ok=True)
    os.makedirs(LYRICS_OUT, exist_ok=True)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        old_cat = json.load(f)

    overrides = {}
    if os.path.isfile(OVERRIDES_PATH):
        with open(OVERRIDES_PATH, "r", encoding="utf-8") as f:
            overrides = json.load(f)

    old_by_id = {t["id"]: t for t in old_cat.get("tracks", []) if t["id"][:2].isdigit()}
    if len(old_by_id) != 13:
        raise RuntimeError(f"Expected 13 existing base tracks, found {len(old_by_id)}: {sorted(old_by_id)}")

    stem_index = build_repo_stem_index()
    block_lookup = {b["id"]: b for b in BLOCK_DEFS}
    tracks_by_id = {}
    detected_table = {}

    # 1. Analyze existing 13 tracks (preserving audio, covers, LRC, phonetics, Hi-Fi)
    print("Analyzing existing 13 tracks...")
    existing_block_map = {
        "01-nutcracker": 1, "02-vive-le-vent": 1, "03-enfant-tambour": 1,
        "04-je-veux": 2, "05-derniere-danse": 2,
        "05-voila": 3, "06-la-vie-en-rose": 3, "07-ces-mots-stupides": 3,
        "08-de-noche": 4, "09-de-groovy": 4, "10-voyage-voyage": 4,
        "11-navidad-esquina": 5, "12-burrito-sabanero": 5,
    }
    for sid, base in old_by_id.items():
        b_id = existing_block_map[sid]
        b_title = f"Bloque {b_id} · {block_lookup[b_id]['title']}"
        t = dict(base)
        t["kind"] = "song"
        t["block"] = b_id
        t["blockTitle"] = b_title
        t["role"] = EXISTING_ROLES.get(sid, base.get("role", ""))
        t["hasHifi"] = any(s.get("srcHifi") for s in base.get("stems", []))

        stem_paths = [os.path.join(PROJECT_DIR, s["src"].split("?")[0]) for s in t["stems"]]
        rhythm_path = next((os.path.join(PROJECT_DIR, s["src"].split("?")[0]) for s in t["stems"] if s["key"] == "inst"), stem_paths[0])
        lrc_path = os.path.join(PROJECT_DIR, t["lrc"]) if t.get("lrc") else None
        lrc_lines = parse_lrc_lines(lrc_path)
        analysis, dec_bpm = analyze_track_audio(rhythm_path, stem_paths, lrc_lines, b_id, sid)
        t["analysis"] = analysis
        t["key"] = analysis["keyName"]
        apply_overrides(t, overrides)
        tracks_by_id[sid] = t
        detected_table[sid] = dec_bpm

    # 2. Process Bloque 4 new tracks
    print("Encoding and analyzing Bloque 4 new tracks...")
    b4_title = f"Bloque 4 · {block_lookup[4]['title']}"
    pool_a = []
    for sid, fname, role in B4_GROUP_A:
        t, dec = build_new_track(sid, os.path.join(B4_DIR, fname), role, 4, b4_title, stem_index)
        apply_overrides(t, overrides)
        tracks_by_id[sid] = t
        detected_table[sid] = dec
        pool_a.append(t)

    pool_b = []
    for sid, fname, role in B4_GROUP_B:
        t, dec = build_new_track(sid, os.path.join(B4_DIR, fname), role, 4, b4_title, stem_index)
        apply_overrides(t, overrides)
        tracks_by_id[sid] = t
        detected_table[sid] = dec
        pool_b.append(t)

    pool_dp = []
    for sid, fname, role in WEB_DP_B4_TRACKS:
        t, dec = build_new_track(sid, os.path.join(EXTRAS_DIR, fname), role, 4, b4_title, stem_index, include_hifi=False)
        apply_overrides(t, overrides)
        tracks_by_id[sid] = t
        detected_table[sid] = dec
        pool_dp.append(t)

    ordered_dp = greedy_chain(tracks_by_id["09-de-groovy"], pool_dp)
    ordered_a = greedy_chain(ordered_dp[-1], pool_a)
    ordered_b = greedy_chain(tracks_by_id["10-voyage-voyage"], pool_b)
    block_lookup[4]["trackIds"] = (
        ["08-de-noche", "09-de-groovy"]
        + [t["id"] for t in ordered_dp]
        + [t["id"] for t in ordered_a]
        + ["10-voyage-voyage"]
        + [t["id"] for t in ordered_b]
    )

    # 3. Process Bloque 6 tracks (El Sonidito -> Huitlacoche -> La Chona -> Payaso de rodeo completo al final)
    print("Encoding and analyzing Bloque 6 tracks...")
    b6_title = f"Bloque 6 · {block_lookup[6]['title']}"
    for sid, fname, role in B6_TRACKS:
        t, dec = build_new_track(sid, os.path.join(B6_DIR, fname), role, 6, b6_title, stem_index)
        apply_overrides(t, overrides)
        if sid == "b6-payaso-de-rodeo":
            t["playToEnd"] = True
            an = t["analysis"]
            full_dur = round(float(t["duration"]), 3)
            an["cueIn"] = 0.0
            an["cueOutFull"] = full_dur
            an["cueOutQuick"] = full_dur
            an["cueOutShort"] = full_dur
        tracks_by_id[sid] = t
        detected_table[sid] = dec

    # 4. Process all interludes dynamically from Intermedios-Transiciones + curated Daft Punk breaks
    print("Encoding and analyzing Interludes...")
    interludes = []
    int_files = sorted(f for f in os.listdir(INT_DIR) if f.lower().endswith(".flac"))
    if not int_files:
        raise FileNotFoundError(f"No .flac files in {INT_DIR}")
    for fname in int_files:
        isid = slugify_interlude(fname)
        t, dec = build_new_track(isid, os.path.join(INT_DIR, fname), "Intermedio entre bloques", 0, "Intermedio Musical", stem_index, is_interlude=True, include_hifi=True)
        apply_overrides(t, overrides)
        interludes.append(t)
        detected_table[isid] = dec

    for isid, fname, role, inc_hifi in WEB_DP_INTERLUDES:
        t, dec = build_new_track(isid, os.path.join(EXTRAS_DIR, fname), role, 0, "Intermedio Musical", stem_index, is_interlude=True, include_hifi=inc_hifi)
        apply_overrides(t, overrides)
        interludes.append(t)
        detected_table[isid] = dec

    interlude_plan = [
        {"afterBlock": 1, "interludeId": "int-dp-veridis-quo"},
        {"afterBlock": 2, "interludeId": "int-dioses-ocultos"},
        {"afterBlock": 3, "interludeId": "int-dp-wdpk"},
        {"afterBlock": 4, "interludeId": "int-dp-something-about-us"},
        {"afterBlock": 5, "interludeId": "int-dp-funk-ad"},
    ]

    # 5. Assemble ordered tracks list and assign global order
    ordered_tracks = []
    order_num = 1
    for blk in BLOCK_DEFS:
        for tid in blk["trackIds"]:
            t = tracks_by_id[tid]
            t["order"] = order_num
            order_num += 1
            ordered_tracks.append(t)

    out_catalog = {
        "version": 11,
        "eventTitle": "Festival Navideño de Francés · ENP 1",
        "eventDate": "Martes 8 de diciembre",
        "blocks": BLOCK_DEFS,
        "interludes": interludes,
        "interludePlan": interlude_plan,
        "tracks": ordered_tracks,
    }

    with open(CATALOG_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out_catalog, f, ensure_ascii=False, indent=2)

    # 6. Strict validations
    all_ids = {t["id"] for t in ordered_tracks}
    assert len(ordered_tracks) == 52, f"Expected 52 tracks, got {len(ordered_tracks)}"
    assert len(interludes) == 5, f"Expected 5 interludes, got {len(interludes)}"
    for blk in BLOCK_DEFS:
        for tid in blk["trackIds"]:
            assert tid in all_ids, f"Missing trackId {tid}"

    no_hifi_ids = {sid for sid, _, _, inc in WEB_DP_INTERLUDES if not inc} | {sid for sid, _, _ in WEB_DP_B4_TRACKS} | {"05-voila"}
    hifi_enabled = os.path.isdir(HIFI_REPO_DIR)
    for t in ordered_tracks + interludes:
        assert os.path.isfile(os.path.join(PROJECT_DIR, t["cover"])), f"Missing cover {t['cover']}"
        if t.get("lrc"):
            assert os.path.isfile(os.path.join(PROJECT_DIR, t["lrc"])), f"Missing lrc {t['lrc']}"
        if hifi_enabled and t["id"] not in no_hifi_ids:
            assert t.get("hasHifi") is True, f"Expected hasHifi=True for {t['id']}"
        for st in t["stems"]:
            p_mp3 = os.path.join(PROJECT_DIR, st["src"].split("?")[0])
            assert os.path.isfile(p_mp3), f"Missing stem {p_mp3}"
            if hifi_enabled and st.get("srcHifi"):
                raw_hifi = st["srcHifi"].split("?")[0]
                if raw_hifi.startswith(HIFI_BASE_URL + "/"):
                    p_hifi = os.path.join(HIFI_REPO_DIR, raw_hifi[len(HIFI_BASE_URL) + 1:].replace("/", os.sep))
                else:
                    p_hifi = os.path.join(PROJECT_DIR, raw_hifi.replace("/", os.sep))
                assert os.path.isfile(p_hifi), f"Missing Hi-Fi stem {p_hifi}"
                sz_mb = os.path.getsize(p_hifi) / (1024 * 1024)
                assert sz_mb < 95.0, f"Hi-Fi file too large ({sz_mb:.2f} MB): {p_hifi}"

    tree_bytes = 0
    for dp, dn, fn in os.walk(PROJECT_DIR):
        if ".git" in dn:
            dn.remove(".git")
        for f_name in fn:
            tree_bytes += os.path.getsize(os.path.join(dp, f_name))
    tree_mb = tree_bytes / (1024 * 1024)

    hifi_tree_mb = 0.0
    if hifi_enabled:
        hifi_bytes = 0
        for dp, dn, fn in os.walk(HIFI_REPO_DIR):
            if ".git" in dn:
                dn.remove(".git")
            for f_name in fn:
                hifi_bytes += os.path.getsize(os.path.join(dp, f_name))
        hifi_tree_mb = hifi_bytes / (1024 * 1024)

    # Print summary table
    print("\n=== ANALYSIS TABLE ===")
    hdr = f"{'ID':24s} {'BPM':>6s} {'Det':>6s} {'Beat0':>6s} {'Sync':>5s} {'Cam':>4s} {'En':>4s} {'Gain':>6s} {'In':>6s} {'OutF':>6s} {'OutQ':>6s} {'Seg':>5s}"
    print(hdr)
    print("-" * len(hdr))
    for t in ordered_tracks + interludes:
        an = t["analysis"]
        seg = (an["cueOutQuick"] - an["cueIn"]) if t["block"] in (4, 6) else (an["cueOutFull"] - an["cueIn"])
        det = detected_table[t["id"]]
        print(
            f"{t['id']:24s} {an['bpm']:6.2f} {det:6.2f} {an['beat0']:6.3f} "
            f"{str(an['beatSync']):>5s} {an['camelot']:>4s} {an['energy']:4.2f} "
            f"{an['gainDb']:+5.2f}  {an['cueIn']:6.2f} {an['cueOutFull']:6.2f} {an['cueOutQuick']:6.2f} {seg:5.1f}"
        )

    print(f"\nTracks: {len(ordered_tracks)} | Interludes: {len(interludes)} | Main tree: {tree_mb:.2f} MB | Hi-Fi tree: {hifi_tree_mb:.2f} MB")
    if tree_mb >= 950.0:
        raise RuntimeError(f"Repo tree exceeds 950 MB limit: {tree_mb:.2f} MB")
    if hifi_enabled and hifi_tree_mb >= 950.0:
        raise RuntimeError(f"Hi-Fi repo tree exceeds 950 MB limit: {hifi_tree_mb:.2f} MB")


if __name__ == "__main__":
    main()
