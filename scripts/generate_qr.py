from pathlib import Path
import qrcode
from qrcode.image.svg import SvgPathImage

URL = "https://ey-liam.github.io/enp1-noel-frances/?mode=songbook&noguide=1"
ICONS_DIR = Path(__file__).resolve().parent.parent / "assets" / "icons"
ICONS_DIR.mkdir(parents=True, exist_ok=True)


def main():
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=14,
        border=4,
    )
    qr.add_data(URL)
    qr.make(fit=True)

    # Crisp SVG with transparent white card backdrop & deep winter sapphire ink
    svg_img = qr.make_image(image_factory=SvgPathImage)
    raw_svg = svg_img.to_string().decode("utf-8")
    # Inject white rounded rect background & midnight sapphire module color
    raw_svg = raw_svg.replace(
        "<path ",
        '<rect width="100%" height="100%" fill="#ffffff" rx="6" /><path ',
        1,
    ).replace('fill="#000000"', 'fill="#071933"')
    svg_path = ICONS_DIR / "qr-cancionero.svg"
    svg_path.write_text(raw_svg, encoding="utf-8")

    # High-resolution PNG for download/printing on festival day
    png_img = qr.make_image(fill_color="#071933", back_color="#ffffff").convert("RGB")
    png_img = png_img.resize((900, 900))
    png_path = ICONS_DIR / "qr-cancionero.png"
    png_img.save(png_path, format="PNG", optimize=True)

    print(f"Generated {svg_path.name} ({svg_path.stat().st_size} B) and {png_path.name} ({png_path.stat().st_size} B) for {URL}")


if __name__ == "__main__":
    main()
