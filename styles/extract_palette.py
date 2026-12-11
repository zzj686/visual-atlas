"""从本地 webp 里抽调色板（给 504 条风格卡生成 token 用）。

输出 styles/palette.json：
  { "H005": { "hexes": [...按占比降序], "luma": 0.42, "sat": 0.31, "warm": 0.55,
              "bg": "#...", "surface": "#...", "ink": "#...", "line": "#...",
              "accent": ["#", "#", "#", "#"] }, ... }

做法很朴素但够用：缩到 48×48 去掉噪声 → Pillow 自适应调色板取 8 色 → 按占比排序，
再按亮度/彩度把 8 个色分派到 bg / surface / ink / line / accent 四个角色。
"""
import json
import os
from colorsys import rgb_to_hsv

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "assets", "fx")
OUT = os.path.join(ROOT, "palette.json")


def hexof(rgb):
    return "#%02X%02X%02X" % rgb[:3]


def hsl_luma(rgb):
    r, g, b = [c / 255 for c in rgb[:3]]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def analyze(path):
    im = Image.open(path).convert("RGB")
    im.thumbnail((48, 48))
    # 自适应调色板：8 色够表达一张历史影像的主色结构
    q = im.quantize(colors=8, method=Image.MEDIANCUT)
    pal = q.getpalette()
    counts = q.getcolors() or []
    counts.sort(key=lambda x: -x[0])
    total = sum(c for c, _ in counts) or 1

    entries = []
    for cnt, idx in counts:
        rgb = tuple(pal[idx * 3: idx * 3 + 3])
        h, s, v = rgb_to_hsv(*[c / 255 for c in rgb])
        entries.append({
            "hex": hexof(rgb),
            "rgb": rgb,
            "share": cnt / total,
            "luma": hsl_luma(rgb),
            "sat": s,
            "hue": h * 360,
        })

    if not entries:
        return None

    # bg：占比最高的"块面"（大块背景通常压在 30% 以上，没有就取最暗的）
    by_share = sorted(entries, key=lambda e: -e["share"])
    dark = sorted(entries, key=lambda e: e["luma"])
    bg = by_share[0] if by_share[0]["share"] > 0.28 else dark[0]
    luma_bg = bg["luma"]

    # ink：跟 bg 亮度差最大的那个
    ink = max(entries, key=lambda e: abs(e["luma"] - luma_bg))
    if abs(ink["luma"] - luma_bg) < 0.22:            # 整张太平，用纯黑/纯白兜底
        ink = {"hex": "#FFFFFF" if luma_bg < 0.5 else "#1A1A1A"}

    # surface：靠近 bg 亮度、但色相略有区别的次大块
    rest = [e for e in entries if e is not bg]
    rest.sort(key=lambda e: (abs(e["luma"] - luma_bg), -e["share"]))
    surface = rest[0] if rest else bg

    # line：介于 bg 与 ink 之间、占比不小的一块
    mid_t = [e for e in entries if 0.08 < e["share"] and abs(e["luma"] - (luma_bg + 0.18)) < 0.25]
    line = max(mid_t, key=lambda e: e["share"]) if mid_t else surface

    # accent：彩度最高的 3 个不同色相，太灰的跳过
    vivid = [e for e in entries if e["sat"] > 0.18]
    vivid.sort(key=lambda e: -(e["sat"] * (0.4 + e["share"])))
    accents, seen = [], []
    for e in vivid:
        if all(min(abs(e["hue"] - h), 360 - abs(e["hue"] - h)) > 26 for h in seen):
            accents.append(e["hex"])
            seen.append(e["hue"])
        if len(accents) == 3:
            break
    while len(accents) < 3:                          # 补不足就用 ink / surface 变体
        accents.append(ink["hex"] if len(accents) % 2 else surface["hex"])

    avg_sat = sum(e["sat"] * e["share"] for e in entries)
    warmth = sum(
        (e["hue"] % 360 < 90 or e["hue"] % 360 > 320) * e["share"] for e in entries
    )

    # 老照片彩度普遍很低，直接拿原色当 accent 会跟动效打架：
    # 统一把 accent 提到 s≥0.34，色相保留；纯灰的按冷暖倾向给一个色相。
    import colorsys as _cs

    def boost(hx, s_min=0.34):
        r = int(hx[1:3], 16) / 255
        g = int(hx[3:5], 16) / 255
        b = int(hx[5:7], 16) / 255
        h, l, s = _cs.rgb_to_hls(r, g, b)
        if s < 0.05:
            h = (32 if warmth > 0.5 else 212) / 360
        s = max(s, s_min)
        l = min(0.72, max(0.28, l))
        r, g, b = _cs.hls_to_rgb(h, l, s)
        return hexof((round(r * 255), round(g * 255), round(b * 255)))

    accents = [boost(a) for a in accents]

    return {
        "hexes": [e["hex"] for e in entries],
        "luma": round(sum(e["luma"] * e["share"] for e in entries), 3),
        "sat": round(avg_sat, 3),
        "warm": round(warmth, 3),
        "bg": bg["hex"], "surface": surface["hex"], "ink": ink["hex"], "line": line["hex"],
        "accent": accents,
    }


def main():
    out, miss, err = {}, [], []
    for fn in sorted(os.listdir(SRC)):
        if not fn.lower().endswith((".webp", ".png", ".jpg", ".jpeg")):
            continue
        sid = os.path.splitext(fn)[0]      # 用文件名当 key（s090 / 360-panorama 都有）
        try:
            data = analyze(os.path.join(SRC, fn))
            if data:
                out[sid] = data
            else:
                miss.append(sid)
        except Exception as e:                       # noqa: BLE001
            err.append((sid, str(e)))

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    print(f"palettes: {len(out)}  written {OUT}")
    print(f"empty: {len(miss)}  errors: {len(err)}")
    for sid, msg in err[:5]:
        print("  ", sid, msg)


if __name__ == "__main__":
    main()
