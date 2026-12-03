import os
from PIL import Image

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COVERS_DIR = os.path.join(PROJECT_DIR, "assets", "covers")
MAX_DIM = 512


def optimize_covers_dir(covers_dir):
    before_bytes = 0
    after_bytes = 0
    resized = 0
    total = 0
    max_w = 0
    max_h = 0

    for fn in sorted(os.listdir(covers_dir)):
        p = os.path.join(covers_dir, fn)
        if not os.path.isfile(p) or not fn.lower().endswith((".jpg", ".jpeg")):
            continue
        total += 1
        b0 = os.path.getsize(p)
        before_bytes += b0
        with Image.open(p) as im:
            w, h = im.size
            if w > MAX_DIM or h > MAX_DIM:
                rgb = im.convert("RGB")
                rgb.thumbnail((MAX_DIM, MAX_DIM), Image.Resampling.LANCZOS)
                rgb.save(p, format="JPEG", quality=84, optimize=True, progressive=True)
                resized += 1
            with Image.open(p) as chk:
                cw, ch = chk.size
                if cw > max_w:
                    max_w = cw
                if ch > max_h:
                    max_h = ch
        b1 = os.path.getsize(p)
        after_bytes += b1

    print(
        f"[{covers_dir}] Covers: {total} | Resized >{MAX_DIM}px: {resized} | "
        f"Max dims: {max_w}x{max_h} | "
        f"Disk: {before_bytes / 1048576:.2f} MB -> {after_bytes / 1048576:.2f} MB "
        f"(saved {(before_bytes - after_bytes) / 1048576:.2f} MB)"
    )
    assert max_w <= MAX_DIM and max_h <= MAX_DIM, f"Cover exceeded {MAX_DIM}: {max_w}x{max_h}"


def main():
    optimize_covers_dir(COVERS_DIR)
    local_covers = os.path.join(os.path.dirname(PROJECT_DIR), "enp1-noel-frances-local", "assets", "covers")
    if os.path.isdir(local_covers):
        optimize_covers_dir(local_covers)


if __name__ == "__main__":
    main()
