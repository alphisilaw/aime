from PIL import Image, ImageDraw

SIZE = 1024
SS = 2
W = SIZE * SS

img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 圆角方块底
pad = int(W * 0.06)
radius = int(W * 0.23)
draw.rounded_rectangle([pad, pad, W - pad, W - pad], radius=radius, fill=(31, 31, 29, 255))

# A 形：外轮廓 + 镂空
cx = W / 2
top = W * 0.235
bottom = W * 0.775
half = W * 0.215
leg = W * 0.055

outer = [
    (cx, top),
    (cx - half, bottom),
    (cx - half + leg * 1.5, bottom),
    (cx - half * 0.42, bottom - W * 0.14),
    (cx + half * 0.42, bottom - W * 0.14),
    (cx + half - leg * 1.5, bottom),
    (cx + half, bottom),
]
draw.polygon(outer, fill=(255, 255, 255, 255))

# 镂空三角
hole = [
    (cx, top + W * 0.085),
    (cx - W * 0.072, bottom - W * 0.215),
    (cx + W * 0.072, bottom - W * 0.215),
]
draw.polygon(hole, fill=(31, 31, 29, 255))

# 横杠上的圆点
r = W * 0.032
cy = bottom - W * 0.085
draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(31, 31, 29, 255))

img = img.resize((SIZE, SIZE), Image.LANCZOS)

img.save("build/icon-1024.png")
img.resize((512, 512), Image.LANCZOS).save("build/icon.png")
img.save(
    "build/icon.ico",
    sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
)
print("icon ok")
