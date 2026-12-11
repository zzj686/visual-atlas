import os
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
FX = os.path.join(ROOT, "assets", "fx")
src = os.path.join(FX, "Optical_Flow_Moon_Landing.gif")
dst = os.path.join(FX, "Optical_Flow_Moon_Landing.png")

im = Image.open(src)
im.seek(0)
frame = im.convert("RGB")
# 600×600 太大，缩到 480 再存 png，网格里够用
frame.thumbnail((480, 480))
frame.save(dst, "PNG", optimize=True)
print("png:", os.path.getsize(dst) // 1024, "KB", frame.size)

os.remove(src)
print("removed gif:", not os.path.exists(src))
