#!/usr/bin/env python3
"""Turn the original art pack (art/) into phone-sized WebP files (public/art/).

File names stay exactly as in art-prompts.md. The only new files are pot-back
and pot-front: the pot split in two so characters can sit inside it.

Run: python3 -I scripts/build_art.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageChops

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art"
OUT = ROOT / "public" / "art"

SIZES = {"characters": 640, "props": 640, "backgrounds": 1200}
QUALITY = {"characters": 84, "props": 84, "backgrounds": 78}

# Pot rim, measured on the 1024px original: an ellipse centred on the opening.
RIM_CX, RIM_CY, RIM_A, RIM_B = 507, 345, 393, 141


def save(img: Image.Image, name: str, kind: str) -> int:
    width = SIZES[kind]
    height = round(img.height * width / img.width)
    img = img.resize((width, height), Image.LANCZOS)
    path = OUT / f"{name}.webp"
    img.save(path, "WEBP", quality=QUALITY[kind], method=6)
    return path.stat().st_size


def pot_front(pot: Image.Image) -> Image.Image:
    """Everything below the front half of the rim opening (drawn over characters)."""
    s = 4  # supersample for a smooth edge
    w, h = pot.width * s, pot.height * s
    mask = Image.new("L", (w, h), 0)
    left, right = (RIM_CX - RIM_A) * s, (RIM_CX + RIM_A) * s
    points = [(0, RIM_CY * s), (left, RIM_CY * s)]
    steps = 240
    for i in range(steps + 1):
        x = left + (right - left) * i / steps
        t = (x / s - RIM_CX) / RIM_A
        y = RIM_CY + RIM_B * max(0.0, 1 - t * t) ** 0.5
        points.append((x, y * s))
    points += [(right, RIM_CY * s), (w, RIM_CY * s), (w, h), (0, h)]
    ImageDraw.Draw(mask).polygon(points, fill=255)
    mask = mask.resize(pot.size, Image.LANCZOS)
    front = pot.copy()
    front.putalpha(ImageChops.multiply(pot.getchannel("A"), mask))
    return front


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for kind in SIZES:
        for f in sorted((SRC / kind).glob("*.png")):
            img = Image.open(f).convert("RGB" if kind == "backgrounds" else "RGBA")
            name = f.stem
            if name == "flames":
                # Trim the faint haze that fills the canvas, so flames sit on the floor.
                box = img.getchannel("A").point(lambda v: 255 if v > 64 else 0).getbbox()
                img = img.crop(box)
                total += save(img, name, kind)
                continue
            if name == "pot":
                total += save(img, "pot-back", kind)
                total += save(pot_front(img), "pot-front", kind)
                continue
            total += save(img, name, kind)
    print(f"{len(list(OUT.glob('*.webp')))} files, {total / 1024:.0f} KB in {OUT}")


if __name__ == "__main__":
    main()
