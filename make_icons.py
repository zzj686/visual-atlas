# 生成 PWA 图标：暖纸底 + 深色圆角块 + 三色叠加圆（呼应风格卡的色板）
# 用法：python make_icons.py
from PIL import Image, ImageDraw
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)

PAPER = (244, 241, 236, 255)
INK = (44, 46, 51, 255)
BLUE = (124, 142, 166, 235)
SAGE = (143, 163, 150, 235)
CLAY = (196, 179, 164, 235)

S = 1024  # 先大图再缩
img = Image.new("RGBA", (S, S), PAPER)
d = ImageDraw.Draw(img, "RGBA")

pad = int(S * 0.13)
d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=int(S * 0.18), fill=INK)

cx, cy, r = S // 2, S // 2, int(S * 0.155)
for i, col in enumerate((BLUE, SAGE, CLAY)):
    ox = int(r * 0.72 * (i - 1))
    oy = int(r * 0.30 * (1 if i == 1 else -1)) if i != 2 else int(r * 0.34)
    d.ellipse([cx + ox - r, cy + oy - r, cx + ox + r, cy + oy + r], fill=col)

for name, size in (("icon-512.png", 512), ("icon-192.png", 192),
                   ("apple-touch-icon.png", 180), ("favicon-32.png", 32)):
    img.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name))
    print("ok", name, size)
