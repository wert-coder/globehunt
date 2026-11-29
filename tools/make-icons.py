#!/usr/bin/env python3
"""Generate GlobeHunt's PNG icons and social card. Requires Pillow."""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
ICONS.mkdir(exist_ok=True)

NAVY_TOP = (7, 17, 31)
NAVY_BOTTOM = (10, 35, 58)
ORANGE_TOP = (251, 191, 36)
ORANGE_MID = (249, 115, 22)
ORANGE_BOTTOM = (220, 38, 38)

FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REGULAR = "/System/Library/Fonts/Supplemental/Arial.ttf"


def lerp(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(size: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGB", (size, size), top)
    draw = ImageDraw.Draw(image)
    for y in range(size):
        t = y / max(1, size - 1)
        draw.line([(0, y), (size, y)], fill=lerp(top, bottom, t))
    return image


def diagonal_gradient(size: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGB", (size, size), top)
    pixels = image.load()
    for y in range(size):
        for x in range(size):
            t = (x / max(1, size - 1) + y / max(1, size - 1)) / 2
            pixels[x, y] = lerp(top, bottom, t)
    return image


def star_field(image: Image.Image, count: int, seed: int, alpha_max: int = 150) -> None:
    rng = random.Random(seed)
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    width, height = image.size
    for _ in range(count):
        x = rng.uniform(0, width)
        y = rng.uniform(0, height)
        r = rng.choice([0.8, 1.0, 1.2, 1.5, 2.0])
        a = rng.randint(30, alpha_max)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, a))
    image.alpha_composite(overlay)


def radial_glow(size: int, color: tuple[int, int, int], alpha: int) -> Image.Image:
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)
    center = size / 2
    for radius in range(size // 2, 0, -2):
        t = radius / (size / 2)
        a = int(alpha * (1 - t) ** 2)
        draw.ellipse(
            (center - radius, center - radius, center + radius, center + radius),
            fill=(*color, a),
        )
    return glow


def draw_globe(size: int, radius: int, center: tuple[int, int], detail: int = 2) -> Image.Image:
    """Return an RGBA globe with shadow, gradient ocean and graticule."""
    padding = int(radius * 0.35)
    box = radius * 2 + padding * 2
    globe = Image.new("RGBA", (box, box), (0, 0, 0, 0))

    # Shadow
    shadow = Image.new("RGBA", (box, box), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    cx = box / 2
    sdraw.ellipse(
        (cx - radius, cx - radius + radius * 0.12, cx + radius, cx + radius + radius * 0.12),
        fill=(0, 0, 0, 120),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius * 0.16))
    globe.alpha_composite(shadow)

    # Globe body with a diagonal orange gradient.
    body = diagonal_gradient(box, ORANGE_TOP, ORANGE_BOTTOM)
    body = body.convert("RGBA")
    mask = Image.new("L", (box, box), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.ellipse((cx - radius, cx - radius, cx + radius, cx + radius), fill=255)
    globe.paste(body, (0, 0), mask)

    # Inner shading for roundness.
    shade = Image.new("RGBA", (box, box), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shade)
    for i in range(18):
        t = i / 17
        r = radius * (1 - t * 0.55)
        offset = radius * 0.1 * t
        alpha = int(32 * t)
        sdraw.ellipse(
            (cx - r + offset, cx - r + offset, cx + r + offset, cx + r + offset),
            outline=(80, 10, 0, alpha),
            width=max(2, int(radius * 0.03)),
        )
    shade = shade.filter(ImageFilter.GaussianBlur(radius * 0.035))
    shade.putalpha(Image.composite(shade.getchannel("A"), Image.new("L", (box, box), 0), mask))
    globe.alpha_composite(shade)

    # Graticule.
    grid = Image.new("RGBA", (box, box), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grid)
    stroke = max(1, int(radius * 0.018 * detail))
    line = (255, 255, 255, 95)
    gdraw.ellipse((cx - radius, cx - radius, cx + radius, cx + radius), outline=(255, 255, 255, 130), width=stroke)
    gdraw.line((cx - radius, cx, cx + radius, cx), fill=line, width=stroke)
    for factor in (0.45, 0.78):
        half_w = radius * factor
        half_h = radius * factor * 0.28
        gdraw.ellipse((cx - half_w, cx - half_h, cx + half_w, cx + half_h), outline=line, width=stroke)
    for factor in (0.42, 0.78):
        half_w = radius * factor
        gdraw.ellipse((cx - half_w, cx - radius, cx + half_w, cx + radius), outline=line, width=stroke)
    grid.putalpha(Image.composite(grid.getchannel("A"), Image.new("L", (box, box), 0), mask))
    globe.alpha_composite(grid)

    # Marker dot.
    dot_r = radius * 0.16
    dot_x = cx + radius * 0.42
    dot_y = cx - radius * 0.42
    gdraw = ImageDraw.Draw(globe)
    gdraw.ellipse(
        (dot_x - dot_r * 1.5, dot_y - dot_r * 1.5, dot_x + dot_r * 1.5, dot_y + dot_r * 1.5),
        fill=(255, 255, 255, 30),
    )
    gdraw.ellipse((dot_x - dot_r, dot_y - dot_r, dot_x + dot_r, dot_y + dot_r), fill=(255, 255, 255, 255))
    inner = dot_r * 0.42
    gdraw.ellipse((dot_x - inner, dot_y - inner, dot_x + inner, dot_y + inner), fill=(15, 23, 42, 255))

    # Position the globe at the requested center.
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    layer.alpha_composite(globe, (int(center[0] - box / 2), int(center[1] - box / 2)))
    return layer


def make_icon(size: int, maskable: bool = False, rounded: bool = True) -> Image.Image:
    base = gradient(size, NAVY_TOP, NAVY_BOTTOM).convert("RGBA")

    glow = radial_glow(size, (34, 211, 238), 75)
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.02))
    base.alpha_composite(glow)
    star_field(base, max(18, size // 10), seed=size, alpha_max=130)

    globe_radius = int(size * (0.30 if maskable else 0.355))
    globe = draw_globe(size, globe_radius, (size / 2, size / 2 + size * 0.015), detail=1 if size < 300 else 2)
    base.alpha_composite(globe)

    if rounded and not maskable:
        mask = Image.new("L", (size, size), 0)
        mdraw = ImageDraw.Draw(mask)
        mdraw.rounded_rectangle((0, 0, size, size), radius=int(size * 0.225), fill=255)
        base.putalpha(mask)

    return base


def make_og() -> Image.Image:
    width, height = 1200, 630
    image = Image.new("RGBA", (width, height), NAVY_TOP)
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / (height - 1)
        draw.line([(0, y), (width, y)], fill=lerp(NAVY_TOP, (4, 12, 24), t))

    # Cyan and violet glows.
    for cx, cy, r, color, alpha in [
        (120, 40, 620, (14, 116, 144), 85),
        (1120, 660, 560, (88, 28, 135), 65),
    ]:
        glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        gdraw = ImageDraw.Draw(glow)
        for i in range(30, 0, -1):
            t = i / 30
            rr = r * t
            gdraw.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(*color, int(alpha * (1 - t) ** 2)))
        image.alpha_composite(glow.filter(ImageFilter.GaussianBlur(36)))

    star_field(image, 110, seed=42, alpha_max=170)

    # Globe on the right.
    globe = draw_globe(width, 205, (920, 300), detail=3)
    image.alpha_composite(globe)

    # Heat legend under the globe.
    bar_x, bar_y, bar_w, bar_h = 700, 545, 440, 14
    palette = ["#9f1239", "#dc2626", "#ea580c", "#f59e0b", "#fbbf24", "#fde68a", "#fefce8"]
    segment = bar_w / len(palette)
    for i, color in enumerate(palette):
        x0 = bar_x + segment * i
        draw.rounded_rectangle(
            (x0, bar_y, x0 + segment + 1, bar_y + bar_h),
            radius=7,
            fill=color,
        )
    font_small = ImageFont.truetype(FONT_BOLD, 21)
    draw.text((bar_x, bar_y + 25), "FAR", font=font_small, fill=(148, 163, 184))
    label = "BORDER"
    tw = draw.textlength(label, font=font_small)
    draw.text((bar_x + bar_w - tw, bar_y + 25), label, font=font_small, fill=(226, 232, 240))

    # Copy.
    font_logo = ImageFont.truetype(FONT_BOLD, 94)
    font_tag = ImageFont.truetype(FONT_BOLD, 39)
    font_body = ImageFont.truetype(FONT_REGULAR, 25)
    font_kicker = ImageFont.truetype(FONT_BOLD, 21)

    draw.text((82, 128), "A LOCAL-FIRST GEOGRAPHY GAME", font=font_kicker, fill=(103, 232, 249))
    draw.text((78, 172), "Globe", font=font_logo, fill=(255, 255, 255))
    globe_width = draw.textlength("Globe", font=font_logo)
    draw.text((78 + globe_width, 172), "Hunt", font=font_logo, fill=(251, 146, 60))
    draw.text((82, 298), "Find the mystery country.", font=font_tag, fill=(238, 246, 255))
    draw.text(
        (82, 356),
        "Spin the globe. Follow the heat. Learn the map.",
        font=font_body,
        fill=(147, 167, 189),
    )

    # Feature chips.
    chips = ["Unlimited practice", "Daily challenge", "Works offline"]
    x = 82
    font_chip = ImageFont.truetype(FONT_BOLD, 19)
    for chip in chips:
        tw = draw.textlength(chip, font=font_chip)
        draw.rounded_rectangle((x, 421, x + tw + 34, 464), radius=22, outline=(58, 82, 105), width=2, fill=(13, 31, 49))
        draw.text((x + 17, 431), chip, font=font_chip, fill=(203, 231, 245))
        x += tw + 52

    draw.text((82, 560), "197 countries · Natural Earth 1:50m · no account, no tracking", font=font_small, fill=(100, 116, 139))

    # Thin top accent.
    draw.rectangle((0, 0, width, 5), fill=(34, 211, 238))
    return image.convert("RGB")


def main() -> None:
    make_icon(192).save(ICONS / "icon-192.png")
    make_icon(512).save(ICONS / "icon-512.png")
    make_icon(512, maskable=True, rounded=False).save(ICONS / "icon-maskable-512.png")
    make_icon(180).save(ICONS / "apple-touch-icon.png")
    make_og().save(ICONS / "og-image.png", quality=92)
    print("Wrote icons:", ", ".join(sorted(path.name for path in ICONS.glob("*.png"))))


if __name__ == "__main__":
    main()
