import colorsys
import io
import json
import os
import re
import struct
import subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
import imageio_ffmpeg

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

MUSIC_DIR = r"C:\Users\liamc\Music"
REPO_DIR = os.path.join(MUSIC_DIR, "Repositorio (Inst+Acapella Lead&Back)")
DL_DIR = os.path.expanduser(r"~\Downloads")


def find_dl_stem(*tokens):
    for fname in sorted(os.listdir(DL_DIR)):
        low = fname.lower()
        if low.endswith(".flac") and all(t.lower() in low for t in tokens):
            return os.path.join(DL_DIR, fname)
    raise FileNotFoundError(f"Missing stem in Downloads matching {tokens}")


PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_OUT = os.path.join(PROJECT_DIR, "assets", "audio")
COVERS_OUT = os.path.join(PROJECT_DIR, "assets", "covers")
ICONS_OUT = os.path.join(PROJECT_DIR, "assets", "icons")
DATA_OUT = os.path.join(PROJECT_DIR, "data")
LYRICS_OUT = os.path.join(DATA_OUT, "lyrics")

SONGS = [
    {
        "id": "01-nutcracker",
        "order": 1,
        "block": 1,
        "blockTitle": "Bloque 1 · Apertura y Coro Navideño Francés",
        "role": "Entrada desde las jardineras",
        "bpm": "138",
        "key": "Sol mayor (G)",
        "root": os.path.join(MUSIC_DIR, "The Nutcracker March.flac"),
        "target_lufs": -14.5,
        "stems": [
            ("inst", "Instrumental (Orquesta)", os.path.join(MUSIC_DIR, "The Nutcracker March.flac")),
        ],
        "lrc_mode": "nutcracker_cues",
        "defaultPreset": {"inst": 100},
    },
    {
        "id": "02-vive-le-vent",
        "order": 2,
        "block": 1,
        "blockTitle": "Bloque 1 · Apertura y Coro Navideño Francés",
        "role": "Coro completo",
        "bpm": "98",
        "key": "Do mayor (C)",
        "root": os.path.join(MUSIC_DIR, "Vive le vent.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Vive le vent INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Vive le vent A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "Vive le vent A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Vive le vent.lrc"),
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 40},
    },
    {
        "id": "03-enfant-tambour",
        "order": 3,
        "block": 1,
        "blockTitle": "Bloque 1 · Apertura y Coro Navideño Francés",
        "role": "Coro completo",
        "bpm": "134",
        "key": "Mi mayor (E)",
        "root": os.path.join(MUSIC_DIR, "L'Enfant Au Tambour.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "L'enfant au tambour INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "L'enfant au tambour A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "L'enfant au tambour A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "L'Enfant Au Tambour.lrc"),
        "lrc_mode": "fix_tambour",
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 40},
    },
    {
        "id": "04-je-veux",
        "order": 4,
        "block": 2,
        "blockTitle": "Bloque 2 · Solos de Azamar (Chanson Française)",
        "role": "Solo Azamar",
        "bpm": "155",
        "key": "Re menor (Dm)",
        "root": os.path.join(MUSIC_DIR, "Je Veux.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Je Veux INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Je Veux A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "Je Veux A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Je Veux.lrc"),
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 15},
    },
    {
        "id": "05-voila",
        "order": 5,
        "block": 2,
        "blockTitle": "Bloque 2 · Solos de Azamar (Chanson Française)",
        "role": "Solo Azamar (Clímax)",
        "bpm": "Variable",
        "key": "Re menor (Dm)",
        "root": os.path.join(MUSIC_DIR, "Voilà (Live).flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Voilá INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Voilá A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "Voilá A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Voilà (Live).lrc"),
        "lrc_mode": "fix_voila",
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 15},
    },
    {
        "id": "06-la-vie-en-rose",
        "order": 6,
        "block": 3,
        "blockTitle": "Bloque 3 · Dúos Clásicos Franceses",
        "role": "Dúo clásico",
        "bpm": "80",
        "key": "Do mayor (C)",
        "root": os.path.join(MUSIC_DIR, "Édith Piaf - La vie en rose.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "La Vie En Rose INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "La Vie En Rose A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "La Vie En Rose A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Édith Piaf - La vie en rose.lrc"),
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 35},
    },
    {
        "id": "07-ces-mots-stupides",
        "order": 7,
        "block": 3,
        "blockTitle": "Bloque 3 · Dúos Clásicos Franceses",
        "role": "Dúo clásico",
        "bpm": "103",
        "key": "Mi mayor (E)",
        "root": os.path.join(MUSIC_DIR, "Joanna Shimkus - Ces mots stupides.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Ces Mots Stupides INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Ces Mots Stupides A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "Ces Mots Stupides A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Joanna Shimkus - Ces mots stupides.lrc"),
        "lrc_mode": "fix_ces_mots",
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 35},
    },
    {
        "id": "08-de-noche",
        "order": 8,
        "block": 4,
        "blockTitle": "Bloque 4 · Botargas, Reto Público y Rifa",
        "role": "Baile de Botargas / Cortina Rifa",
        "bpm": "125",
        "key": "Sib mayor (Bb)",
        "root": os.path.join(MUSIC_DIR, "De Noche En La Ciudad.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "De Noche En La Ciudad INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "De Noche En La Ciudad A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "De Noche En La Ciudad A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "De Noche En La Ciudad.lrc"),
        "defaultPreset": {"inst": 100, "back": 75, "lead": 40},
    },
    {
        "id": "09-de-groovy",
        "order": 9,
        "block": 4,
        "blockTitle": "Bloque 4 · Botargas, Reto Público y Rifa",
        "role": "Bonus Botargas (Instrumental escolar)",
        "bpm": "122",
        "key": "Sib mayor (Bb)",
        "root": os.path.join(MUSIC_DIR, "De Groovy (Noche En La Ciudad).flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", find_dl_stem("de-groovy", "other")),
            ("lead", "Voces / Acapella", find_dl_stem("de-groovy", "vocals")),
        ],
        "lrc": None,
        "defaultPreset": {"inst": 100, "lead": 0},
    },
    {
        "id": "10-voyage-voyage",
        "order": 10,
        "block": 4,
        "blockTitle": "Bloque 4 · Botargas, Reto Público y Rifa",
        "role": "Reto Público (Karaoke por boletos)",
        "bpm": "124",
        "key": "Sol# menor (G#m)",
        "root": os.path.join(MUSIC_DIR, "Voyage voyage.flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Voyage Voyage INST.flac")),
            ("lead", "Voces / Acapella", os.path.join(REPO_DIR, "Voyage Voyage Acapella.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Voyage voyage.lrc"),
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "lead": 45},
    },
    {
        "id": "11-navidad-esquina",
        "order": 11,
        "block": 5,
        "blockTitle": "Bloque 5 · Gran Final Navideño Latino",
        "role": "Dúo Liam + Azamar + Coro",
        "bpm": "91",
        "key": "Mi mayor (E)",
        "root": os.path.join(MUSIC_DIR, "Navidad en Cada Esquina (It's Beginning To Look A Lot Like Christmas).flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "Navidad en Cada Esquina (It's Beginning To Look A Lot Like Christmas) INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "Navidad en Cada Esquina (It's Beginning To Look A Lot Like Christmas) A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "Navidad en Cada Esquina (It's Beginning To Look A Lot Like Christmas) A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Navidad en Cada Esquina (It's Beginning To Look A Lot Like Christmas).lrc"),
        "hasPhonetics": True,
        "defaultPreset": {"inst": 100, "back": 75, "lead": 40},
    },
    {
        "id": "12-burrito-sabanero",
        "order": 12,
        "block": 5,
        "blockTitle": "Bloque 5 · Gran Final Navideño Latino",
        "role": "Gran Final Todos + Botargas",
        "bpm": "105",
        "key": "Sol mayor (G)",
        "root": os.path.join(MUSIC_DIR, "Marco Pastor Estelles - El Burrito Sabanero (Tuki-Tuki).flac"),
        "target_lufs": -14.0,
        "stems": [
            ("inst", "Instrumental", os.path.join(REPO_DIR, "El Burrito Sabanero INST.flac")),
            ("back", "Voces de Fondo", os.path.join(REPO_DIR, "El Burrito Sabanero A-Back.flac")),
            ("lead", "Voz Principal", os.path.join(REPO_DIR, "El Burrito Sabanero A-Lead.flac")),
        ],
        "lrc": os.path.join(REPO_DIR, "Marco Pastor Estelles - El Burrito Sabanero (Tuki-Tuki).lrc"),
        "defaultPreset": {"inst": 100, "back": 75, "lead": 40},
    },
]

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


def extract_cover_and_accent(pic_bytes, out_path):
    img = Image.open(io.BytesIO(pic_bytes)).convert("RGB")
    cover = ImageOps.fit(img, (600, 600), method=Image.Resampling.LANCZOS)
    cover.save(out_path, "JPEG", quality=86, optimize=True, progressive=True)

    # Compute vibrant accent color from quantized thumbnail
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


def generate_pwa_icons():
    os.makedirs(ICONS_OUT, exist_ok=True)
    size = 512
    img = Image.new("RGB", (size, size), (10, 15, 29))
    draw = ImageDraw.Draw(img)

    # Subtle radial glow background
    yy, xx = np.mgrid[0:size, 0:size]
    cx, cy = size * 0.5, size * 0.44
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (size * 0.68)
    glow = np.clip(1.0 - dist, 0.0, 1.0) ** 1.8
    bg = np.zeros((size, size, 3), dtype=np.uint8)
    bg[:, :, 0] = np.clip(10 + glow * 34, 0, 255).astype(np.uint8)
    bg[:, :, 1] = np.clip(15 + glow * 44, 0, 255).astype(np.uint8)
    bg[:, :, 2] = np.clip(29 + glow * 72, 0, 255).astype(np.uint8)
    img = Image.fromarray(bg, "RGB")
    draw = ImageDraw.Draw(img)

    # Outer golden ring
    pad = 46
    draw.ellipse([pad, pad, size - pad, size - pad], outline=(236, 193, 98), width=10)
    draw.ellipse([pad + 20, pad + 20, size - pad - 20, size - pad - 20], outline=(82, 128, 200), width=3)

    # 8-point subtle star / audio bars motif in center
    bars = [0.34, 0.62, 0.92, 0.54, 0.80, 0.45, 0.68]
    bar_w = 18
    gap = 14
    total_w = len(bars) * bar_w + (len(bars) - 1) * gap
    start_x = (size - total_w) // 2
    base_y = 290
    for idx, bh in enumerate(bars):
        h_px = int(bh * 135)
        x0 = start_x + idx * (bar_w + gap)
        y0 = base_y - h_px
        col = (242, 201, 108) if idx in (2, 4) else (245, 247, 252)
        draw.rounded_rectangle([x0, y0, x0 + bar_w, base_y], radius=9, fill=col)

    # Four-point North Star top-right
    sx, sy = 368, 134
    r_big, r_sm = 32, 8
    pts = [
        (sx, sy - r_big), (sx + r_sm, sy - r_sm),
        (sx + r_big, sy), (sx + r_sm, sy + r_sm),
        (sx, sy + r_big), (sx - r_sm, sy + r_sm),
        (sx - r_big, sy), (sx - r_sm, sy - r_sm),
    ]
    draw.polygon(pts, fill=(246, 211, 118))

    # Label text "NOËL · ENP 1"
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\segoeuib.ttf", 44)
    except Exception:
        font = ImageFont.load_default()
    txt = "NOËL · ENP 1"
    bbox = draw.textbbox((0, 0), txt, font=font)
    tw = bbox[2] - bbox[0]
    draw.text(((size - tw) // 2, 336), txt, font=font, fill=(244, 247, 252))

    img.save(os.path.join(ICONS_OUT, "icon-512.png"), "PNG", optimize=True)
    img.resize((192, 192), Image.Resampling.LANCZOS).save(os.path.join(ICONS_OUT, "icon-192.png"), "PNG", optimize=True)
    img.resize((180, 180), Image.Resampling.LANCZOS).save(os.path.join(ICONS_OUT, "apple-touch-icon.png"), "PNG", optimize=True)
    img.resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(ICONS_OUT, "favicon.png"), "PNG", optimize=True)


def measure_lufs_and_peak(path):
    cmd = [FFMPEG, "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]
    res = subprocess.run(cmd, stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, check=True)
    txt = res.stderr.decode("utf-8", errors="replace")
    sub = txt[txt.rfind("Summary:") :]
    mi = re.search(r"I:\s+([-\d\.]+)\s+LUFS", sub)
    mt = re.search(r"Peak:\s+([-\d\.]+)\s+dBFS", sub)
    return float(mi.group(1)), float(mt.group(1))


def measure_active_end_and_peak(path):
    sr = 22050
    raw = subprocess.check_output([FFMPEG, "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"])
    x = np.frombuffer(raw, dtype=np.float32)
    peak = float(np.max(np.abs(x))) + 1e-12
    peak_db = 20.0 * np.log10(peak)
    idx = np.where(np.abs(x) > 0.0056)[0]  # > -45 dBFS
    end_s = float(idx[-1] / sr) if len(idx) else float(len(x) / sr)
    return end_s, peak_db, float(len(x) / sr)


def probe_duration(path):
    res = subprocess.run([FFMPEG, "-i", path], stderr=subprocess.PIPE, stdout=subprocess.DEVNULL)
    txt = res.stderr.decode("utf-8", errors="replace")
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", txt)
    if not m:
        return 0.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def prepare_lyrics(song):
    out_lrc = os.path.join(LYRICS_OUT, f"{song['id']}.lrc")
    mode = song.get("lrc_mode")
    if mode == "nutcracker_cues":
        content = (
            "[00:00.50] Inicio: marcha desde las jardineras hacia el escenario\n"
            "[00:35.00] Caminar con paso firme y formación de coro\n"
            "[01:10.00] Acomodo de filas en el centro del patio\n"
            "[01:55.00] Preparar micrófonos para Vive le vent\n"
            "[02:21.00] Último acorde — listos para entrar\n"
        )
        with open(out_lrc, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        return f"data/lyrics/{song['id']}.lrc"

    src_lrc = song.get("lrc")
    if not src_lrc:
        return None
    if not os.path.isfile(src_lrc):
        raise FileNotFoundError(f"Missing LRC: {src_lrc}")

    with open(src_lrc, "r", encoding="utf-8-sig", errors="replace") as f:
        lines = [ln.rstrip("\r\n") for ln in f]

    if mode == "fix_voila":
        stray_blanks = {
            "[00:25.18]", "[00:33.50]", "[00:39.77]", "[00:48.40]", "[01:14.50]",
            "[01:24.51]", "[02:34.78]", "[02:42.78]", "[02:52.92]", "[03:54.44]",
        }
        fixed = []
        for ln in lines:
            s = ln.strip()
            if s in stray_blanks:
                continue
            if s == "[03:25.21]":
                fixed.append("[03:27.50] (Crescendo en vivo)")
            elif s == "[04:08.79]":
                fixed.extend([
                    "[04:08.79] ",
                    "[04:12.05] Voilà, voilà, voilà, voilà juste ici",
                    "[04:19.30] Moi mon rêve, mon envie",
                    "[04:22.40] Comme j'en crève, comme j'en ris",
                    "[04:26.30] Me voilà dans le bruit",
                    "[04:32.85] Et dans le silence",
                ])
            elif s.startswith("[04:43.68]"):
                fixed.append("[04:43.90] Voilà")
            elif s == "[04:43.83]":
                fixed.append("[04:53.50] ")
            else:
                fixed.append(ln)
        lines = fixed

    elif mode == "fix_ces_mots":
        lines = [
            "[00:11.00] Je sais que tôt ou tard",
            "[00:12.90] Tu voudras bien sortir un soir",
            "[00:15.30] En camarade, avec moi,",
            "[00:20.30] J'essaierai d'être gai",
            "[00:22.25] Pour te faire rire, mais je sais",
            "[00:25.00] Que je ne verrais que toi!",
            "[00:29.70] Et quand nous serons las d'avoir dansé",
            "[00:32.60] Nous irons prendre un dernier verre, quand même,",
            "[00:39.10] C'est là que je gâcherai tout...",
            "[00:41.30] En te Disant Ces mots stupides:",
            '[00:44.25] "Je t\'aime!"',
            "[00:48.20] Et dans tes yeux je lirai",
            "[00:50.30] Que j'ai trahi notre amitié",
            "[00:52.60] Que je suis comme les autres!",
            "[00:57.80] Bien vite je m'en irai",
            "[00:59.90] Sans même te dire que si je t'aime",
            "[01:02.45] Ce n'est pas de ma faute!",
            "[01:07.10] Cela fait si longtemps",
            "[01:09.10] Que je suis là, le cœur battant,",
            "[01:11.30] A ne plus penser qu'à toi!",
            "[01:16.40] A guetter ton regard,",
            "[01:18.60] En espérant toujours y voir",
            "[01:21.15] Un peu de tendresse pour moi!",
            "[01:25.90] Mais... si à cet instant",
            "[01:28.25] Très doucement je sens ta main",
            "[01:30.90] Se poser sur la mienne...",
            "[01:35.20] De joie, je crois, je pleurerai",
            "[01:37.65] En répétant Ces mots stupides:",
            '[01:40.25] "Je t\'aime!"',
            "[01:43.00] ",
            "[02:03.25] Mais... si à cet instant",
            "[02:05.50] Très doucement, je sens ta main",
            "[02:08.00] Se poser sur la mienne...",
            "[02:12.70] De joie, je crois, je pleurerai",
            "[02:15.05] En répétant Ces mots stupides:",
            '[02:17.65] "Je t\'aime!"',
            '[02:21.60] "Je t\'aime!"',
            '[02:26.20] "Je t\'aime!"',
            "[02:31.20] ",
        ]

    elif mode == "fix_tambour":
        lines = [
            "[00:05.10] Tarampapampam rapapampam",
            "[00:12.60] Sur la route parapapampam",
            "[00:20.25] Petit tambour s'en va parapapampam",
            "[00:27.35] Il sent son coeur qui bat parapapampam",
            "[00:34.55] Au rythme de ses pas parapapampam",
            "[00:38.20] Rapapampam rapapampam",
            "[00:44.65] Ô petit enfant parapapampam",
            "[00:51.65] Où vas-tu tarampapampam",
            "[00:57.85] Rapapampam",
            "[01:02.25] Hier mon père parapapampam",
            "[01:09.85] A suivi le tambour parapapampam",
            "[01:16.75] Le tambour des soldats parapapampam",
            "[01:23.75] Alors je vais au ciel parapapampam",
            "[01:27.85] Rapapampam rapapampam",
            "[01:33.75] Là je veux donner pour son retour",
            "[01:40.75] Mon tambour tarampapampam",
            "[01:47.00] Rapapampam",
            "[01:51.75] Tous les anges parapapampam",
            "[01:59.25] Ont pris leur beau tambour parapapampam",
            "[02:06.25] Et ont dit à l'enfant parapapampam",
            "[02:13.25] Ton père est de retour parapapampam",
            "[02:17.80] Rapapampam rapapampam",
            "[02:22.80] ",
            "[02:26.95] Et l'enfant s'éveille parapapampam",
            "[02:34.25] Sur son tambour",
            "[02:38.50] ",
        ]

    with open(out_lrc, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines).rstrip() + "\n")
    return f"data/lyrics/{song['id']}.lrc"


def main():
    for d in (AUDIO_OUT, COVERS_OUT, ICONS_OUT, LYRICS_OUT):
        os.makedirs(d, exist_ok=True)

    print("Generating PWA icons...")
    generate_pwa_icons()

    catalog = []
    audio_bytes_total = 0
    max_file_mb = 0.0

    for song in SONGS:
        sid = song["id"]
        print(f"\n=== Processing {sid} ===")
        if not os.path.isfile(song["root"]):
            raise FileNotFoundError(f"Missing root FLAC: {song['root']}")
        for _, _, sp in song["stems"]:
            if not os.path.isfile(sp):
                raise FileNotFoundError(f"Missing stem FLAC: {sp}")

        info, tags, pic_bytes = parse_flac_metadata(song["root"])
        cover_path = os.path.join(COVERS_OUT, f"{sid}.jpg")
        accent = extract_cover_and_accent(pic_bytes, cover_path)

        # Measure root loudness and stems active end + peaks
        root_lufs, root_tp = measure_lufs_and_peak(song["root"])
        stem_ends = []
        stem_peaks = []
        stem_raw_durs = []
        for _, _, sp in song["stems"]:
            end_s, pk_db, raw_dur = measure_active_end_and_peak(sp)
            stem_ends.append(end_s)
            stem_peaks.append(pk_db)
            stem_raw_durs.append(raw_dur)

        # Common trim_end_s preserves exact 0.000s start and eliminates FL Studio trailing silence
        max_raw_dur = min(stem_raw_durs)
        trim_end_s = min(max_raw_dur, max(stem_ends) + 1.2)

        # Uniform linear gain shared by ALL stems of this song (keeps exact relative balance)
        desired_gain_db = song["target_lufs"] - root_lufs
        max_safe_gain_db = -1.0 - max(stem_peaks)
        gain_db = min(desired_gain_db, max_safe_gain_db, 14.0)

        print(f"  root_lufs={root_lufs:.2f}, max_stem_peak={max(stem_peaks):.2f} dB -> gain={gain_db:+.2f} dB, trim_end={trim_end_s:.2f}s (from {max_raw_dur:.2f}s)")

        song_audio_dir = os.path.join(AUDIO_OUT, sid)
        os.makedirs(song_audio_dir, exist_ok=True)

        stem_entries = []
        encoded_durs = []
        for skey, slabel, spath in song["stems"]:
            out_m4a = os.path.join(song_audio_dir, f"{skey}.m4a")
            bitrate = {"inst": "96k", "lead": "64k", "back": "48k"}.get(skey, "64k")
            af = f"atrim=start=0:end={trim_end_s:.3f},asetpts=PTS-STARTPTS,volume={gain_db:.3f}dB,aresample=44100:filter_size=64:phase_shift=10:cutoff=0.97"
            cmd = [
                FFMPEG, "-y", "-v", "error",
                "-i", spath,
                "-vn",
                "-af", af,
                "-c:a", "aac", "-b:a", bitrate, "-ar", "44100", "-ac", "2",
                "-movflags", "+faststart",
                out_m4a,
            ]
            subprocess.run(cmd, check=True)
            fsize = os.path.getsize(out_m4a)
            fsize_mb = fsize / (1024 * 1024)
            audio_bytes_total += fsize
            max_file_mb = max(max_file_mb, fsize_mb)
            edur = probe_duration(out_m4a)
            encoded_durs.append(edur)
            print(f"    {skey}.m4a | {fsize_mb:.2f} MB | dur={edur:.3f}s | {bitrate}")
            stem_entries.append({
                "key": skey,
                "label": slabel,
                "src": f"assets/audio/{sid}/{skey}.m4a?v=4",
                "defaultGain": song["defaultPreset"][skey],
            })

        dur_spread = max(encoded_durs) - min(encoded_durs)
        print(f"  Sync duration spread: {dur_spread:.4f}s")
        if dur_spread > 0.08:
            raise RuntimeError(f"Sync spread too large for {sid}: {dur_spread:.4f}s")

        lrc_rel = prepare_lyrics(song)

        # Build clean credits list from FLAC tags
        credits = []
        seen_credits = set()
        for raw_k, label_es in CREDIT_KEYS:
            if raw_k in tags:
                val = ", ".join(dict.fromkeys(tags[raw_k]))
                if (label_es, val) not in seen_credits:
                    seen_credits.add((label_es, val))
                    credits.append({"role": label_es, "name": val})

        title = ", ".join(tags.get("TITLE", [sid]))
        artist = ", ".join(tags.get("ARTIST", [""]))
        album = ", ".join(tags.get("ALBUM", [""]))
        date_raw = ", ".join(tags.get("DATE", tags.get("YEAR", [""])))
        year = date_raw[:4] if len(date_raw) >= 4 else date_raw
        label = ", ".join(tags.get("LABEL", [""]))
        copyright_txt = ", ".join(tags.get("COPYRIGHT", [""]))

        catalog.append({
            "id": sid,
            "order": song["order"],
            "block": song["block"],
            "blockTitle": song["blockTitle"],
            "role": song["role"],
            "title": title,
            "artist": artist,
            "album": album,
            "year": year,
            "date": date_raw,
            "label": label,
            "copyright": copyright_txt,
            "bpm": song["bpm"],
            "key": song["key"],
            "sourceFormat": f"{info['sr'] / 1000:.1f} kHz · {info['bps']}-bit FLAC".replace(".0 ", " "),
            "duration": round(encoded_durs[0], 3),
            "accent": accent,
            "cover": f"assets/covers/{sid}.jpg",
            "lrc": lrc_rel,
            "hasPhonetics": bool(song.get("hasPhonetics", False)),
            "credits": credits,
            "defaultPreset": song["defaultPreset"],
            "stems": stem_entries,
        })

    cat_path = os.path.join(DATA_OUT, "catalog.json")
    with open(cat_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"eventTitle": "Festival Navideño de Francés · ENP 1", "eventDate": "Miércoles 9 de diciembre · 12:00 pm", "tracks": catalog}, f, ensure_ascii=False, indent=2)

    print(f"\n=== DONE ===")
    print(f"Tracks: {len(catalog)} | Total M4A size: {audio_bytes_total / (1024*1024):.2f} MB | Max single file: {max_file_mb:.2f} MB")


if __name__ == "__main__":
    main()
