"""Demo: drone tespitleri için sentetik kuşbakışı görüntü (gerçek drone kamerası yerine).

Görüntüde "SİMÜLASYON" filigranı ve kırmızı tespit kutusu bulunur."""

import io
import random

from PIL import Image, ImageDraw, ImageFont

SNOWY = {"SNOW_ACCUMULATION", "ROAD_BLOCKED_SNOW", "ICE", "ROOF_ICE"}


def _font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "DejaVuSansMono.ttf"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def aerial_image(kind: str, label: str, seed: int) -> bytes:
    r = random.Random(seed)
    w, h = 960, 640
    snowy = kind in SNOWY
    img = Image.new("RGB", (w, h), "#eef2f5" if snowy else "#8f9a7c")
    d = ImageDraw.Draw(img)
    for i in range(14):  # bina blokları
        x = r.randrange(w)
        y = r.randrange(180) if r.random() < 0.5 else 420 + r.randrange(200)
        bw, bh = 70 + r.randrange(90), 50 + r.randrange(70)
        roof = "#f8fafc" if snowy else ["#9b4f3a", "#6b7280", "#a16207"][i % 3]
        d.rectangle([x, y, x + bw, y + bh], fill=roof, outline="#4b5563", width=2)
    d.rectangle([0, 250, w, 390], fill="#d9e1e7" if snowy else "#4b5563")  # yol
    if not snowy:
        for x in range(20, w, 80):
            d.rectangle([x, 317, x + 44, 323], fill="#f3f4f6")
    box = (380, 240, 220, 160)
    if kind in ("SNOW_ACCUMULATION", "ROAD_BLOCKED_SNOW"):
        width = 420 if kind == "ROAD_BLOCKED_SNOW" else 300
        d.rectangle([300, 250, 300 + width, 390], fill="#ffffff")
        for i in range(4):
            d.line([(0, 280 + i * 25), (300, 285 + i * 22)], fill="#9ca3af", width=5)
        box = (290, 240, width + 20, 160)
    elif kind == "ICE":
        d.rectangle([340, 250, 620, 390], fill="#bfe3f5")
        for i in range(8):
            d.line([(350 + i * 30, 260), (370 + i * 30, 380)], fill="#ffffff", width=3)
        box = (330, 240, 300, 160)
    elif kind == "ROOF_ICE":
        d.rectangle([400, 80, 600, 220], fill="#f8fafc", outline="#4b5563", width=3)
        for x in range(405, 600, 12):
            d.polygon([(x, 220), (x + 7, 220), (x + 3.5, 236 + x % 9)], fill="#a5d8f3")
        box = (390, 70, 220, 180)
    elif kind in ("LITTERING", "CONTAINER_OVERFLOW", "ILLEGAL_DUMPING"):
        if kind != "ILLEGAL_DUMPING":
            d.rectangle([440, 395, 510, 435], fill="#166534", outline="#052e16", width=3)
        n = 60 if kind == "ILLEGAL_DUMPING" else 34
        palette = ["#a8a29e", "#78716c", "#d6d3d1"] if kind == "ILLEGAL_DUMPING" else ["#111827", "#f59e0b", "#e5e7eb", "#2563eb"]
        for i in range(n):
            cx, cy = 400 + r.random() * 200, 380 + r.random() * 90
            d.rectangle([cx, cy, cx + 8 + r.random() * 14, cy + 6 + r.random() * 12], fill=palette[i % len(palette)])
        box = (385, 370, 240, 120)
    elif kind == "FLOOD":
        d.ellipse([250, 210, 710, 430], fill="#3b82f6")
        box = (240, 200, 480, 240)
    elif kind == "ROAD_DAMAGE":
        d.ellipse([440, 304, 520, 356], fill="#1f2937")
        d.ellipse([538, 285, 582, 315], fill="#1f2937")
        box = (420, 270, 180, 100)
    elif kind == "FALLEN_TREE":
        d.polygon([(380, 330), (640, 280), (644, 302), (384, 352)], fill="#78350f")
        d.ellipse([570, 225, 690, 345], fill="#15803d")
        box = (360, 220, 340, 160)
    elif kind == "TRAFFIC_CONGESTION":
        colors = ["#ef4444", "#e5e7eb", "#1f2937", "#3b82f6"]
        for i in range(26):
            x, lane = 20 + i * 36, 268 if i % 2 else 335
            d.rounded_rectangle([x, lane, x + 28, lane + 44], radius=5, fill=colors[i % 4])
        box = (10, 255, 940, 130)
    bx, by, bw, bh = box
    d.rectangle([bx, by, bx + bw, by + bh], outline="#ef4444", width=5)
    d.rectangle([bx, by - 30, bx + max(140, len(label) * 11), by], fill="#ef4444")
    d.text((bx + 8, by - 26), label, fill="#ffffff", font=_font(18))
    d.rectangle([w - 190, h - 36, w, h], fill="#262626")
    d.text((w - 180, h - 30), "SİMÜLASYON", fill="#fbbf24", font=_font(18))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=82)
    return out.getvalue()
