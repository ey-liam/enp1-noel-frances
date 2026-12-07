import concurrent.futures
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import unicodedata

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import build_v8 as bv

COMP_DIR = r"c:\Users\liamc\Music\FEST REWORK (FLAC comprimido)"
FULL_DIR = r"c:\Users\liamc\Music\FEST REWORK"
HIFI_REPO = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-hifi")
PARTY_REPO = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-party")
HIFI_BASE_URL = "https://ey-liam.github.io/enp1-noel-frances-hifi"
PARTY_BASE_URL = "https://ey-liam.github.io/enp1-noel-frances-party"

CACHE_PATH = os.path.join(SCRIPTS_DIR, "fest_rework_cache.json")
MAP_PATH = os.path.join(PROJECT_DIR, "data", "fest_rework_map.json")
CATALOG_PATH = os.path.join(PROJECT_DIR, "data", "catalog.json")
STORIES_PATH = os.path.join(PROJECT_DIR, "data", "stories.json")

EXCLUDE_EXACT = {
    # 5 duplicados exactos por hash MD5
    "Jay de la Cueva - 17 Años.flac",
    "Kinky - Cómo Te Voy A Olvidar.flac",
    "Lila Downs - El Listón de Tu Pelo.flac",
    "Ximena Sariñana - Mis Sentimientos.flac",
    "1. Yami Safdie - Felicidades.flac",
    # 3 pistas ya incluidas como multipista en Bloque 4
    "De Noche En La Ciudad.flac",
    "De Groovy (Noche En La Ciudad).flac",
    "Voyage voyage.flac",
    # 7 baladas lentas del album de Yami Safdie sin letra
    "2. Yami Safdie - Migajas.flac",
    "3. Yami Safdie - Luto.flac",
    "4. Yami Safdie - Pero Por Qué.flac",
    "5. Yami Safdie - Si Tanto.flac",
    "6. Yami Safdie - Elefante.flac",
    "7. Yami Safdie - Celos.flac",
    "8. Yami Safdie - Salario.flac",
    # Duplicados de titulo no-LAA (dejar 1 mejor version)
    "DaBaby - Levitating.flac",
    "Shakira - Waka Waka (This Time for Africa) (K-Mix).flac",
    "Wyclef Jean - Hips Don't Lie (En Español).flac",
    "Beéle - Hips Don't Lie (Anniversary).flac",
    "Tiësto - Pepas (Tiësto Remix).flac",
    "Oye Cómo Va.flac",
    "Loco (tu forma de ser) - Esteman & Daniella Spalla.mp3",
    # Versiones repetidas de Los Angeles Azules
    "01. Los Ángeles Azules - El Listón De Tu Pelo.flac",
    "02. Los Ángeles Azules - Entrega De Amor.flac",
    "03. Los Ángeles Azules - Cómo Te Voy A Olvidar.flac",
    "04. Los Ángeles Azules - Mi Niña Mujer.flac",
    "06. Los Ángeles Azules - Juventud.flac",
    "07. Los Ángeles Azules - Las Maravillas De La Vida.flac",
    "07. Los Ángeles Azules - Me Haces Falta Tú.flac",
    "08. Los Ángeles Azules - Ay Amor.flac",
    "09. Los Ángeles Azules - Ay Amor.flac",
    "10. Los Ángeles Azules - 20 Rosas.flac",
    "10. Los Ángeles Azules - Cumbia Del Acordeón.flac",
    "10. Los Ángeles Azules - Cumbia del Infinito.flac",
    "13. Los Ángeles Azules - Las Maravillas De La Vida.flac",
    "14. Los Ángeles Azules - El Listón De Tu Pelo (Concierto Sinfónico Cumbia Fuzion).flac",
    "14. Los Ángeles Azules - El Pecado.flac",
    "14. Los Ángeles Azules - Mi Cantar (HC Remix).flac",
    "15. Los Ángeles Azules - 17 Años.flac",
    "15. Los Ángeles Azules - Juventud (Concierto Sinfónico Cumbia Fuzion).flac",
    "16. Los Ángeles Azules - Cómo Te Voy A Olvidar (Concierto Sinfónico Cumbia Fuzion).flac",
    "17. Los Ángeles Azules - Mis Sentimientos (Concierto Sinfónico Cumbia Fuzion).flac",
    "18. Los Ángeles Azules - Entrega De Amor (Concierto Sinfónico Cumbia Fuzion).flac",
    "19. Los Ángeles Azules - 17 Años (Concierto Sinfónico Cumbia Fuzion).flac",
    "12. Los Ángeles Azules - Por El Amor A Mi Madre.flac",
}

B6_SPECS = [
    ("b6-gasolina", "Daddy Yankee - Gasolina.flac", "Reggaetón Clásico"),
    ("b6-suavemente", "Elvis Crespo - Suavemente.flac", "Merengue Total"),
    ("b6-la-chona", "Los Tucanes De Tijuana - La Chona.flac", "Ritmo Grupal"),
    ("b6-el-sonidito", "Hechizeros Band - El Sonidito.flac", "Descontrol y Botargas"),
    ("b6-payaso-de-rodeo", "Caballo Dorado - Payaso de rodeo.flac", "Coreografía en Filas"),
    ("b6-boda-huitlacoche", "Los Honorables - La Boda del Huitlacoche (En Vivo).flac", "Zapateado"),
    ("b6-sopa-de-caracol", "Banda Blanca - Sopa de Caracol.flac", "Baile Grupal"),
    ("b6-el-sinaloense", "Banda El Recodo de Cruz Lizárraga - El Sinaloense.flac", "Zapateado Máximo"),
    ("b6-i-gotta-feeling", "Black Eyed Peas - I Gotta Feeling.flac", "Himno de Cierre"),
    ("b6-give-me-everything", "Nayer - Give Me Everything.flac", "Gran Remate Festival"),
]

# Mantiene exactamente los IDs previos del Bloque 4
EXISTING_B4_MAP = {
    "05. Los Ángeles Azules - 17 Años.flac": ("b4-17-anos", "Baile Cumbia"),
    "03. Los Ángeles Azules - Las Maravillas de la Vida.flac": ("b4-las-maravillas", "Baile Cumbia"),
    "07. Los Ángeles Azules - Mis Sentimientos.flac": ("b4-mis-sentimientos", "Baile Cumbia"),
    "01. Los Ángeles Azules - Entrega de Amor.flac": ("b4-entrega-de-amor", "Baile Cumbia"),
    "03. Los Ángeles Azules - Me Cuesta Tanto Olvidarte.flac": ("b4-me-cuesta-olvidarte", "Baile Cumbia"),
    "05. Los Ángeles Azules - 20 Rosas.flac": ("b4-20-rosas", "Cumbia Sinfónica"),
    "Maluma - Felicidades.flac": ("b4-felicidades", "Pop Latino / Baile"),
    "02. Los Ángeles Azules - Cómo Te Voy A Olvidar.flac": ("b4-como-te-voy-a-olvidar", "Baile Cumbia"),
    "08. Los Ángeles Azules - Amigos Nada Más.flac": ("b4-amigos-nada-mas", "Cumbia Sinfónica"),
    "04. Los Ángeles Azules - El Listón de Tu Pelo.flac": ("b4-liston-de-tu-pelo", "Baile Cumbia"),
    "05. Los Ángeles Azules - Sexo, Pudor Y Lágrimas.flac": ("b4-sexo-pudor-lagrimas", "Baile Cumbia"),
    "07. Los Ángeles Azules - Dr. Psiquiatra.flac": ("b4-dr-psiquiatra", "Baile Cumbia"),
    "11. Los Ángeles Azules - La Cadenita.flac": ("b4-la-cadenita", "Cumbia Sinfónica"),
    "01. Los Ángeles Azules - Perdón, Perdón.flac": ("b4-perdon-perdon", "Baile Cumbia"),
    "06. Los Ángeles Azules - Por Tu Amor.flac": ("b4-por-tu-amor", "Cumbia Sinfónica"),
    "02. Los Ángeles Azules - Ay Amor.flac": ("b4-ay-amor", "Cumbia Sinfónica"),
    "03. Los Ángeles Azules - Mi Niña Mujer.flac": ("b4-mi-nina-mujer", "Cumbia Sinfónica"),
    "08. Los Ángeles Azules - Detrás De Mi Ventana.flac": ("b4-detras-de-mi-ventana", "Baile Cumbia"),
    "Santa Fe Klan - Tú Y Tú.flac": ("b4-tu-y-tu", "Cumbia Urbana"),
    "04. Los Ángeles Azules - Mi Cantar.flac": ("b4-mi-cantar", "Cumbia Sinfónica"),
    "06. Los Ángeles Azules - Antes Que Al Mío.flac": ("b4-antes-que-al-mio", "Baile Cumbia"),
    "09. Los Ángeles Azules - Me Haces Falta Tú.flac": ("b4-me-haces-falta-tu", "Cumbia Sinfónica"),
    "12. Los Ángeles Azules - Cumbia del Acordeón.flac": ("b4-cumbia-del-acordeon", "Baile Cumbia"),
    "13. Los Ángeles Azules - Mi Único Amor.flac": ("b4-mi-unico-amor", "Baile Cumbia"),
    "06. Los Ángeles Azules - Cumbia Pa' Gozar.flac": ("b4-cumbia-pa-gozar", "Baile Cumbia"),
    "01. Los Ángeles Azules - La Cumbia Del Infinito.flac": ("b4-cumbia-del-infinito", "Cumbia Sinfónica"),
    "04. Los Ángeles Azules - El Amor Después Del Amor.flac": ("b4-amor-despues-del-amor", "Baile Cumbia"),
    "02. Los Ángeles Azules - Nunca Es Suficiente.flac": ("b4-nunca-es-suficiente", "Baile Cumbia"),
    "09. Los Ángeles Azules - Juventud.flac": ("b4-juventud", "Baile Cumbia"),
    "Maria Becerra - El Amor De Mi Vida.flac": ("b4-amor-de-mi-vida", "Cumbia Pop"),
}

# Roles y categorias curadas para las nuevas canciones del Bloque 4
NEW_B4_ROLES = {
    "01. Daft Punk - One More Time.flac": ("Electro / Hook Inicial", "hook"),
    "Dcup - We No Speak Americano.flac": ("Electro Swing · Hook", "hook"),
    "Farruko - Pepas.flac": ("Electro Fiesta / Drop", "hook"),
    "Quevedo - Quevedo_ Bzrp Music Sessions, Vol. 52_66.flac": ("Pop Urbano · Coro", "hook"),
    "Belanova - Rosa Pastel.flac": ("Pop Coreable", "pop_en"),
    "Hombres G - Devuélveme a mi chica.flac": ("Clásico Coreable", "pop_en"),
    "Dua Lipa - Levitating.flac": ("Pop / Nu-Disco", "pop_en"),
    "Sabrina Carpenter - Espresso.flac": ("Pop Actual", "pop_en"),
    "Justin Timberlake - Can't Stop The Feeling!.flac": ("Pop-Funk Alegre", "pop_en"),
    "Bruno Mars - Uptown Funk.flac": ("Funk Moderno", "pop_en"),
    "Calvin Harris - We Found Love.flac": ("EDM Festival", "pop_en"),
    "GoonRock - Party Rock Anthem.flac": ("Electro-Hop / Botargas", "pop_en"),
    "Earth Wind & Fire - September.flac": ("Disco / Funk Clásico", "pop_en"),
    "Kesha - TiK ToK.flac": ("Pop Fiesta 2010s", "pop_en"),
    "The Weeknd - Blinding Lights.flac": ("Synthpop Energético", "pop_en"),
    "Ludacris - Yeah!.flac": ("Hip-Hop / Club", "pop_en"),
    "Timbaland - SexyBack.flac": ("Electro-Pop 2000s", "pop_en"),
    "Daft Punk - I Feel It Coming [feat. Daft Punk].flac": ("Synth-Pop Francés", "pop_en"),
    "Daft Punk - Starboy [Explicit].flac": ("Electro-Pop", "pop_en"),
    "05. Daft Punk - Instant Crush.flac": ("Synth-Rock", "pop_en"),
    "06. Daft Punk - Lose Yourself to Dance.flac": ("Disco Funk Francés", "pop_en"),
    "08. Daft Punk - Get Lucky.flac": ("Disco Funk Francés", "pop_en"),
    "Village People - Y.M.C.A..flac": ("Coreografía Botargas", "pop_en"),
    "Los Del Rio - Macarena (Bayside Boys Remix).flac": ("Baile Grupal", "pop_en"),
    "Fey - Azúcar Amargo.flac": ("Pop Nostalgia 90s", "pop_es"),
    "Kabah - La Calle De Las Sirenas.flac": ("Pop Nostalgia 90s", "pop_es"),
    "El Simbolo - Levantando las Manos.flac": ("Pop Fiesta 90s", "pop_es"),
    "Los Auténticos Decadentes - Loco (Tu Forma de Ser).flac": ("Rock-Ska Coreable", "pop_es"),
    "KAROL G - Si Antes Te Hubiera Conocido.flac": ("Merengue Urbano", "urbano"),
    "KAROL G - PROVENZA.flac": ("Urbano Chill", "urbano"),
    "Nicki Minaj - Tusa.flac": ("Pop Urbano", "urbano"),
    "Lucenzo - Danza Kuduro.flac": ("Fiesta Latina / Kuduro", "urbano"),
    "Daddy Yankee - Limbo.flac": ("Reggaetón Fiesta", "urbano"),
    "Daddy Yankee - Daddy Yankee_ Bzrp Music Sessions, Vol. 0_66.flac": ("Urbano / Sesión Bzrp", "urbano"),
    "Marc Anthony - La Gozadera.flac": ("Salsa / Urbano Fiesta", "urbano"),
    "Shakira - Shakira_ Bzrp Music Sessions, Vol. 53.flac": ("Electro-Pop / Himno", "urbano"),
    "Shakira - Waka Waka (Esto Es Africa) (K-Mix).flac": ("Fiesta Grupal", "urbano"),
    "Wyclef Jean - Hips Don't Lie.flac": ("Pop Latino / Salsa", "urbano"),
    "Maluma - Chantaje.flac": ("Reggaetón Pop", "urbano"),
    "Maluma - Felices los 4.flac": ("Urbano Bailable", "urbano"),
    "J Balvin - Ginza.flac": ("Reggaetón Bailable", "urbano"),
    "J Balvin - Mi Gente.flac": ("Moombahton / Fiesta", "urbano"),
    "J Balvin - J Balvin_ Bzrp Music Sessions, Vol. 62_66.flac": ("Urbano / Sesión Bzrp", "urbano"),
    "Skrillex - In Da Getto.flac": ("Tech-House / Urbano", "urbano"),
    "Danny Ocean - Me Rehúso.flac": ("Urbano Melódico", "urbano"),
    "Pedro Capó - Tutu.flac": ("Pop Urbano Chill", "urbano"),
    "Camilo - Vida de Rico.flac": ("Cumbia-Pop Moderna", "urbano"),
    "Camilo - Pegao.flac": ("Cumbia Urbana", "urbano"),
    "Young Miko - Young Miko_ Bzrp Music Sessions, Vol. 58_66.flac": ("Urbano / Sesión Bzrp", "urbano"),
    "Bad Bunny - BAILE INoLVIDABLE.flac": ("Salsa / Tropical", "urbano"),
    "Bad Bunny - DtMF.flac": ("Latino Actual", "urbano"),
    "Bad Bunny - EL CLúB.flac": ("House / Urbano", "urbano"),
    "Bad Bunny - EoO.flac": ("Urbano Club", "urbano"),
    "Celia Cruz - La Vida Es Un Carnaval.flac": ("Salsa Clásica", "salsa"),
    "Celia Cruz - La Negra Tiene Tumbao.flac": ("Salsa Moderna", "salsa"),
    "Celia Cruz - Celia's Oye Como Va (Oye Como Va).flac": ("Cha-Cha / Salsa", "salsa"),
    "Johnny Pacheco - Quimbara.flac": ("Salsa Clásica", "salsa"),
    "La Verdad - Rebelión.flac": ("Salsa en Pareja", "salsa"),
    "Valió la Pena (Salsa Version).flac": ("Salsa Energética", "salsa"),
    "Marc Anthony - Felices los 4 (Salsa).flac": ("Salsa Bailable", "salsa"),
    "Juan Luis Guerra 4.40 - Las Avispas.flac": ("Merengue Alegre", "salsa"),
    "Juan Luis Guerra 4.40 - La Bilirrubina.flac": ("Merengue Clásico", "salsa"),
    "Olga Tañón - Es Mentiroso.flac": ("Merengue Clásico", "salsa"),
    "Proyecto Uno - El Tiburón.flac": ("Merengue House", "salsa"),
    "Selena - Como La Flor.flac": ("Cumbia / Tex-Mex", "cumbia"),
    "Selena - Bidi Bidi Bom Bom.flac": ("Cumbia / Tex-Mex", "cumbia"),
    "Baila Esta Cumbia.flac": ("Cumbia Clásica", "cumbia"),
    "Sabes A Chocolate [feat. Pee Wee Gonzalez].flac": ("Cumbia Pop 2000s", "cumbia"),
    "Tiene Espinas el Rosal.flac": ("Cumbia Sonidera", "cumbia"),
    "Que Nadie Sepa Mi Sufrir.flac": ("Cumbia Coreable", "cumbia"),
    "Qué Bello [feat. Kika Edgar].flac": ("Cumbia Clásica", "cumbia"),
    "Escándalo.flac": ("Cumbia Fiesta", "cumbia"),
    "Una Cerveza.flac": ("Cumbia Argentina", "cumbia"),
    "Oye Mujer.flac": ("Electrocumbia", "cumbia"),
    "Mi Banda El Mexicano - No Bailes De Caballito.flac": ("Quebradita", "cumbia"),
    "Mi Banda El Mexicano - Ramito De Violetas.flac": ("Quebradita Clásica", "cumbia"),
}


def slugify_track_id(fname, used_ids):
    stem = os.path.splitext(fname)[0]
    # Remove leading track numbers like "05. " or "13. "
    stem = re.sub(r"^\d+\.\s*", "", stem)
    # Remove "[feat. ...]" / "[Explicit]"
    stem = re.sub(r"\[[^\]]*\]", "", stem)
    s = unicodedata.normalize("NFKD", stem)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    if len(s) > 42:
        s = s[:42].rstrip("-")
    base_id = f"b4-{s}"
    cand = base_id
    n = 2
    while cand in used_ids:
        cand = f"{base_id}-{n}"
        n += 1
    used_ids.add(cand)
    return cand


def encode_aac_320(src_flac, out_m4a):
    os.makedirs(os.path.dirname(out_m4a), exist_ok=True)
    if os.path.isfile(out_m4a) and os.path.getsize(out_m4a) > 8192:
        return
    tmp_m4a = out_m4a + ".tmp.m4a"
    if os.path.isfile(tmp_m4a):
        os.remove(tmp_m4a)
    cmd = [
        bv.pa.FFMPEG, "-y", "-v", "error",
        "-i", src_flac,
        "-vn",
        "-ar", "44100",
        "-ac", "2",
        "-c:a", "aac_mf",
        "-b:a", "320k",
        "-movflags", "+faststart",
        tmp_m4a,
    ]
    subprocess.run(cmd, check=True)
    os.replace(tmp_m4a, out_m4a)


def process_one_track(spec):
    sid, fname, role, block_id, block_title, target_repo, target_base_url, cache = spec
    src_comp = os.path.join(COMP_DIR, fname)
    if not os.path.isfile(src_comp):
        raise FileNotFoundError(f"Missing compressed FLAC: {src_comp}")

    out_m4a = os.path.join(target_repo, "assets", "audio", "aac", sid, "mix.m4a")
    encode_aac_320(src_comp, out_m4a)

    # Extract metadata and cover from COMP_DIR (fallback cover from FULL_DIR si COMP_DIR no lo incrusta)
    info, tags, pic_bytes = bv.pa.parse_flac_metadata(src_comp)
    if not pic_bytes:
        src_full = os.path.join(FULL_DIR, fname)
        if os.path.isfile(src_full):
            _, _, pic_bytes = bv.pa.parse_flac_metadata(src_full)
    cover_path = os.path.join(PROJECT_DIR, "assets", "covers", f"{sid}.jpg")
    st_comp = os.stat(src_comp)
    cache_key = f"{fname}|{block_id}|{st_comp.st_size}|{st_comp.st_mtime_ns}"

    lrc_src = os.path.splitext(src_comp)[0] + ".lrc"
    lrc_dst = os.path.join(PROJECT_DIR, "data", "lyrics", f"{sid}.lrc")
    lrc_rel = None
    lrc_lines = []
    if os.path.isfile(lrc_src):
        n_src, _ = bv.prepare_new_lrc(lrc_src, lrc_dst)
        if n_src and n_src > 0:
            lrc_rel = f"data/lyrics/{sid}.lrc"
            lrc_lines = bv.parse_lrc_lines(lrc_dst)
        elif os.path.isfile(lrc_dst):
            os.remove(lrc_dst)
    elif os.path.isfile(lrc_dst):
        # Si ya habia un .lrc de version previa para este sid y no existe en COMP_DIR, conservar si tiene lineas validas
        prev_lines = bv.parse_lrc_lines(lrc_dst)
        if prev_lines:
            lrc_rel = f"data/lyrics/{sid}.lrc"
            lrc_lines = prev_lines

    cached = cache.get(cache_key)
    if cached:
        if os.path.isfile(cover_path):
            accent = cached["accent"]
        else:
            accent = bv.extract_cover_hq(pic_bytes, cover_path)
        analysis = dict(cached["analysis"])
        dur_s = cached["duration"]
        detected_bpm = cached["detected_bpm"]
    else:
        accent = bv.extract_cover_hq(pic_bytes, cover_path)
        analysis, detected_bpm = bv.analyze_track_audio(out_m4a, [out_m4a], lrc_lines, block_id, sid)
        dur_s = round(info.get("dur") or bv.pa.probe_duration(out_m4a) or 0.0, 3)

    title = ", ".join(tags.get("TITLE", [os.path.splitext(fname)[0]]))
    artist = ", ".join(tags.get("ARTIST", [""])) or "Varios"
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

    entry = {
        "id": sid,
        "kind": "song",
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
        "sourceFormat": "44.1 kHz · AAC 320k",
        "duration": dur_s,
        "accent": accent,
        "cover": f"assets/covers/{sid}.jpg",
        "lrc": lrc_rel,
        "hasPhonetics": False,
        "hasHifi": False,
        "credits": credits,
        "defaultPreset": {"mix": 100},
        "stems": [
            {
                "key": "mix",
                "label": "Pista completa",
                "src": f"{target_base_url}/assets/audio/aac/{sid}/mix.m4a?v=41",
                "defaultGain": 100,
            }
        ],
        "analysis": analysis,
    }
    return cache_key, entry, detected_bpm, fname


def cleanup_old_audio_dirs():
    # Eliminar los viejos mp3 b4-*/b6-* del repo principal (mantiene 01..12 e int-*)
    main_mp3 = os.path.join(PROJECT_DIR, "assets", "audio", "mp3")
    removed_main = 0
    for d in list(os.listdir(main_mp3)):
        if d.startswith("b4-") or d.startswith("b6-"):
            p = os.path.join(main_mp3, d)
            if os.path.isdir(p):
                shutil.rmtree(p)
                removed_main += 1

    # Eliminar los viejos flac b4-*/b6-* del repo hifi (mantiene assets/audio/hifi/int-*)
    hifi_audio = os.path.join(HIFI_REPO, "assets", "audio", "hifi")
    removed_hifi = 0
    if os.path.isdir(hifi_audio):
        for d in list(os.listdir(hifi_audio)):
            if d.startswith("b4-") or d.startswith("b6-"):
                p = os.path.join(hifi_audio, d)
                if os.path.isdir(p):
                    shutil.rmtree(p)
                    removed_hifi += 1
    print(f"Cleaned old audio folders: main_mp3={removed_main}, hifi_flac={removed_hifi}")


def main():
    os.makedirs(os.path.join(HIFI_REPO, "assets", "audio", "aac"), exist_ok=True)
    os.makedirs(os.path.join(PARTY_REPO, "assets", "audio", "aac"), exist_ok=True)
    os.makedirs(os.path.join(PROJECT_DIR, "assets", "covers"), exist_ok=True)
    os.makedirs(os.path.join(PROJECT_DIR, "data", "lyrics"), exist_ok=True)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        old_cat = json.load(f)

    cache = {}
    if os.path.isfile(CACHE_PATH):
        try:
            with open(CACHE_PATH, "r", encoding="utf-8") as f:
                cache = json.load(f)
        except Exception:
            cache = {}

    # Conservar pistas base de B1, B2, B3, B5, B7 + las 3 multipistas de B4 + los 5 intermedios
    preserved_tracks = []
    preserved_ids = set()
    for t in old_cat["tracks"]:
        if t["block"] in (1, 2, 3, 5, 7) or t["id"] in ("08-de-noche", "09-de-groovy", "10-voyage-voyage"):
            preserved_tracks.append(t)
            preserved_ids.add(t["id"])

    print(f"Preserved base/multi-stem tracks: {len(preserved_tracks)} -> {[t['id'] for t in preserved_tracks]}")

    all_files = sorted(
        f for f in os.listdir(COMP_DIR)
        if os.path.isfile(os.path.join(COMP_DIR, f)) and f.lower().endswith((".flac", ".mp3"))
    )
    kept_files = [fn for fn in all_files if fn not in EXCLUDE_EXACT]
    b6_files = {fn: (sid, role) for sid, fn, role in B6_SPECS}

    used_ids = set(preserved_ids)
    for sid, _, _ in B6_SPECS:
        used_ids.add(sid)
    for fn, (sid, _) in EXISTING_B4_MAP.items():
        used_ids.add(sid)

    b4_specs = []
    b6_specs = []
    b4_cat_by_id = {}

    b4_title = "Bloque 4 · Pista de Baile, Botargas y Rifa"
    b6_title = "Bloque 6 · Gran Cierre"

    for fn in kept_files:
        if fn in b6_files:
            sid, role = b6_files[fn]
            b6_specs.append((sid, fn, role, 6, b6_title))
        elif fn in EXISTING_B4_MAP:
            sid, role = EXISTING_B4_MAP[fn]
            cat_grp = "cumbia"
            b4_cat_by_id[sid] = cat_grp
            b4_specs.append((sid, fn, role, 4, b4_title))
        else:
            sid = slugify_track_id(fn, used_ids)
            if fn in NEW_B4_ROLES:
                role, cat_grp = NEW_B4_ROLES[fn]
            else:
                role, cat_grp = ("Baile Cumbia", "cumbia")
            b4_cat_by_id[sid] = cat_grp
            b4_specs.append((sid, fn, role, 4, b4_title))

    # Asegurar que los 10 de B6 sigan exactamente el orden de B6_SPECS
    b6_order_idx = {sid: idx for idx, (sid, _, _) in enumerate(B6_SPECS)}
    b6_specs.sort(key=lambda sp: b6_order_idx[sp[0]])

    all_new_specs = b4_specs + b6_specs
    print(f"Preparing {len(b4_specs)} Block 4 + {len(b6_specs)} Block 6 = {len(all_new_specs)} tracks...")

    # Repartir archivos equitativamente entre HIFI_REPO y PARTY_REPO por tamaño/indice alternado
    full_specs = []
    for idx, (sid, fn, role, bid, btitle) in enumerate(all_new_specs):
        if idx % 2 == 0:
            t_repo, t_url = HIFI_REPO, HIFI_BASE_URL
        else:
            t_repo, t_url = PARTY_REPO, PARTY_BASE_URL
        full_specs.append((sid, fn, role, bid, btitle, t_repo, t_url, cache))

    tracks_by_id = {t["id"]: t for t in preserved_tracks}
    rework_map = {}

    done_count = 0
    max_workers = min(6, os.cpu_count() or 4)
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as ex:
        futs = [ex.submit(process_one_track, sp) for sp in full_specs]
        for fut in concurrent.futures.as_completed(futs):
            cache_key, entry, dec_bpm, fname = fut.result()
            sid = entry["id"]
            if sid == "b6-payaso-de-rodeo":
                entry["playToEnd"] = True
                an = entry["analysis"]
                full_dur = round(float(entry["duration"]), 3)
                an["cueIn"] = 0.0
                an["cueOutFull"] = full_dur
                an["cueOutQuick"] = full_dur
                an["cueOutShort"] = full_dur
            tracks_by_id[sid] = entry
            rework_map[sid] = fname
            cache[cache_key] = {
                "accent": entry["accent"],
                "analysis": entry["analysis"],
                "duration": entry["duration"],
                "detected_bpm": dec_bpm,
            }
            done_count += 1
            if done_count % 20 == 0 or done_count == len(full_specs):
                print(f"  Processed {done_count}/{len(full_specs)} tracks...")

    with open(CACHE_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(cache, f, ensure_ascii=False, indent=2)

    # Ordenar Bloque 4 por fases energéticas usando greedy_chain por subgrupo
    # (Ganchos -> Urbano/Reggaeton -> Pop/Funk/Dance EN/ES -> Salsa/Merengue -> Cumbia)
    groups = {"hook": [], "urbano": [], "pop_en": [], "pop_es": [], "salsa": [], "cumbia": []}
    for sp in b4_specs:
        sid = sp[0]
        grp = b4_cat_by_id.get(sid, "cumbia")
        groups[grp].append(tracks_by_id[sid])

    ordered_b4_ids = ["08-de-noche", "09-de-groovy"]
    cur_anchor = tracks_by_id["09-de-groovy"]
    for grp_name in ("hook", "urbano", "pop_en", "pop_es", "salsa"):
        pool = groups[grp_name]
        if pool:
            chained = bv.greedy_chain(cur_anchor, pool)
            ordered_b4_ids.extend(t["id"] for t in chained)
            cur_anchor = chained[-1]
    ordered_b4_ids.append("10-voyage-voyage")
    if groups["cumbia"]:
        chained_c = bv.greedy_chain(tracks_by_id["10-voyage-voyage"], groups["cumbia"])
        ordered_b4_ids.extend(t["id"] for t in chained_c)

    ordered_b6_ids = [sp[0] for sp in b6_specs]

    # Actualizar blocks en catalog.json
    new_blocks = []
    for blk in old_cat["blocks"]:
        nb = dict(blk)
        if blk["id"] == 4:
            nb["trackIds"] = ordered_b4_ids
        elif blk["id"] == 6:
            nb["trackIds"] = ordered_b6_ids
        new_blocks.append(nb)

    ordered_tracks = []
    order_num = 1
    for blk in new_blocks:
        for tid in blk["trackIds"]:
            t = tracks_by_id[tid]
            t["order"] = order_num
            order_num += 1
            ordered_tracks.append(t)

    # Actualizar parametros ?v=41 en canciones conservadas e intermedios
    def bump_v41(u):
        if not u:
            return u
        return re.sub(r"\?v=\d+", "?v=41", u)

    for item in ordered_tracks + old_cat["interludes"]:
        for st in item.get("stems", []):
            st["src"] = bump_v41(st.get("src"))
            if st.get("srcHifi"):
                st["srcHifi"] = bump_v41(st["srcHifi"])
        if item.get("midi") and item["midi"].get("src"):
            item["midi"]["src"] = item["midi"]["src"].split("?")[0]

    out_cat = {
        "version": 41,
        "eventTitle": old_cat.get("eventTitle", "Festival Navideño de Francés · ENP 1"),
        "eventDate": old_cat.get("eventDate", "Martes 8 de diciembre"),
        "blocks": new_blocks,
        "interludes": old_cat["interludes"],
        "interludePlan": old_cat["interludePlan"],
        "tracks": ordered_tracks,
    }

    with open(CATALOG_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out_cat, f, ensure_ascii=False, indent=2)

    with open(MAP_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(rework_map, f, ensure_ascii=False, indent=2)

    cleanup_old_audio_dirs()

    # Verificar tamanos de repositorios
    for label, rpath in [("MAIN_REPO", PROJECT_DIR), ("HIFI_REPO", HIFI_REPO), ("PARTY_REPO", PARTY_REPO)]:
        sz = sum(
            os.path.getsize(os.path.join(r, fn))
            for r, dirs, files in os.walk(rpath)
            for fn in files
            if ".git" not in r.split(os.sep) and "mcp" not in r.split(os.sep)
        )
        print(f"  {label}: {sz / (1024 * 1024):.1f} MB")

    # Optimizar portadas recien extraidas
    import optimize_covers
    optimize_covers.main()

    print(f"DONE import_fest_rework: total tracks={len(ordered_tracks)} (B4={len(ordered_b4_ids)}, B6={len(ordered_b6_ids)})")


if __name__ == "__main__":
    main()
