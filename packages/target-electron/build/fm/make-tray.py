# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""VoiceMode's own window and tray icons, from the seal (images/intro1.png)
and icon A (icon-1024.png). Run from packages/target-electron:

    uv run build/fm/make-tray.py

Writes images/voicemode.png (the window's icon on Linux) and, in images/tray,
voicemode.png, voicemode-unread.png and voicemode-mac.png. The Mac's is a
template: macOS reads only its alpha, so it is the disc with the gold letters
cut out of it.
"""

import colorsys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
IMAGES = HERE.parents[3] / "images"
LANCZOS = Image.Resampling.LANCZOS


def is_gold(r: int, g: int, b: int) -> bool:
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    return 0.08 < h < 0.2 and s > 0.3 and v > 0.35


def template(seal: Image.Image, size: int, disc: int) -> Image.Image:
    alpha = seal.getchannel("A").copy()
    src, dst = seal.load(), alpha.load()
    for y in range(seal.height):
        for x in range(seal.width):
            if is_gold(*src[x, y][:3]):
                dst[x, y] = 0
    out = Image.new("LA", (size, size), (0, 0))
    at = (size - disc) // 2
    small = alpha.resize((disc, disc), LANCZOS)
    out.paste(Image.merge("LA", (Image.new("L", small.size, 0), small)), (at, at))
    return out


def unread(icon: Image.Image) -> Image.Image:
    # as in Delta's deltachat-unread.png: the badge's dot, bottom right
    badge = Image.open(IMAGES / "tray/unread-badge.png").convert("RGBA")
    dot = badge.crop(badge.getchannel("A").getbbox())
    side = round(icon.width * 0.46)
    out = icon.copy()
    out.alpha_composite(
        dot.resize((side, side), LANCZOS), (icon.width - side, icon.height - side)
    )
    return out


def main() -> None:
    seal = Image.open(IMAGES / "intro1.png").convert("RGBA")
    app = Image.open(HERE / "icon-1024.png").convert("RGBA")
    # the Mac's grid leaves a tenth of the icon empty; a Linux dock does not
    app = app.crop(app.getchannel("A").getbbox()).resize((256, 256), LANCZOS)
    disc = seal.resize((240, 240), LANCZOS)
    for name, image in {
        "voicemode.png": app,
        "tray/voicemode.png": disc,
        "tray/voicemode-unread.png": unread(disc),
        "tray/voicemode-mac.png": template(seal, 256, 208),
    }.items():
        image.save(IMAGES / name, optimize=True)
        print("wrote images/" + name)


if __name__ == "__main__":
    main()
