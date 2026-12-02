import os
from PIL import Image, ImageEnhance, ImageFilter

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPTS_DIR)
ICONS_DIR = os.path.join(PROJECT_DIR, "assets", "icons")

DEFAULT_SRC = r"C:\Users\liamc\.gemini\antigravity\brain\cad05f86-7a3c-49d0-8818-292445b3cdfe\noel_logo_raw_v3_1796226347968.jpg"


def main():
    os.makedirs(ICONS_DIR, exist_ok=True)
    img = Image.open(DEFAULT_SRC).convert("RGBA")
    w, h = img.size

    # Slight square center crop (~5% inset) so the medallion crest pops crisply even at 38x38 px
    pad = int(round(min(w, h) * 0.055))
    cropped = img.crop((pad, pad, w - pad, h - pad))
    cropped = ImageEnhance.Contrast(cropped).enhance(1.06)
    cropped = ImageEnhance.Color(cropped).enhance(1.05)

    targets = [
        ("icon-512.png", 512, 0.35),
        ("icon-192.png", 192, 0.55),
        ("apple-touch-icon.png", 180, 0.55),
        ("favicon.png", 64, 0.85),
    ]
    for fname, size, sharp_amt in targets:
        resized = cropped.resize((size, size), Image.Resampling.LANCZOS)
        if sharp_amt > 0:
            resized = resized.filter(ImageFilter.UnsharpMask(radius=1.0, percent=int(sharp_amt * 100), threshold=2))
        out_path = os.path.join(ICONS_DIR, fname)
        resized.save(out_path, format="PNG", optimize=True)
        print(f"Wrote {out_path} ({size}x{size}, {os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    main()
