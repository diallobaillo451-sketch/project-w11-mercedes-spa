"""Atlas de feuillage des arbres W11 (1024², RGBA) : branche d'épicéa (haut gauche), touffe de hêtre (haut droite),
écorce (bas). Généré, sans source externe. Usage : python3 make_atlas.py out.png"""
import sys, random, math
from PIL import Image, ImageDraw, ImageFilter
random.seed(11)
S = 2  # sur-échantillonnage
W = 1024 * S
img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
def col(base, j=14):
    return tuple(max(0, min(255, c + random.randint(-j, j))) for c in base) + (255,)
# --- branche d'épicéa (0..512, 0..512) : rameau principal de gauche à droite, rameaux secondaires, aiguilles
def spruce(ox, oy, sz):
    L = sz * 0.80
    pts = [(ox + t * L, oy + sz * 0.5 + (t ** 1.6) * sz * 0.10) for t in [i / 40 for i in range(41)]]
    for k in range(len(pts) - 1): d.line([pts[k], pts[k + 1]], fill=(70, 52, 34, 255), width=int(6 * S * (1 - k / 50)))
    for k in range(2, 40):
        t = k / 40; x, y = pts[k]; w = sz * 0.42 * math.sin(math.pi * min(1, t * 1.15)) * (0.85 + 0.3 * random.random())
        for sgn in (-1, 1):
            ang = sgn * (0.9 + 0.3 * random.random()) + 0.25
            ex, ey = x + math.cos(ang) * w * 0.55 + w * 0.25, y + math.sin(ang) * w * 0.6
            d.line([(x, y), (ex, ey)], fill=(62, 48, 30, 255), width=int(2 * S))
            n = int(14 + 10 * t)
            for q in range(n):
                u = q / n; px, py = x + (ex - x) * u, y + (ey - y) * u
                for s2 in (-1, 1):
                    a2 = ang + s2 * 0.9 + random.uniform(-0.25, 0.25); ln = (6 + 7 * (1 - u)) * S * (sz / 512)
                    shade = 0.75 + 0.35 * (1 - abs(py - (oy + sz * 0.5)) / (sz * 0.5))
                    base = (int(28 * shade), int(58 * shade), int(30 * shade))
                    d.line([(px, py), (px + math.cos(a2) * ln * 3, py + math.sin(a2) * ln * 3)], fill=col(base, 10), width=int(2 * S))
spruce(0, 0, 512 * S)
# --- touffe de hêtre (512..1024, 0..512)
cx, cy, R = 768 * S, 256 * S, 236 * S
for i in range(1400):
    r = R * math.sqrt(random.random()); a = random.random() * 2 * math.pi
    x, y = cx + r * math.cos(a), cy + r * math.sin(a) * 0.95
    if (x - cx) ** 2 + (y - cy) ** 2 > R * R: continue
    l = random.uniform(13, 22) * S; w = l * 0.55; rot = random.random() * math.pi
    shade = 0.62 + 0.5 * (1 - (y - (cy - R)) / (2 * R)) + random.uniform(-0.08, 0.08)
    base = (int(62 * shade), int(104 * shade), int(36 * shade))
    poly = [(x + math.cos(rot + k * math.pi / 4) * (l if k % 4 == 0 else w * (1 if k % 2 else 0.8)) * (1 if k % 4 == 0 else 0.6), y + math.sin(rot + k * math.pi / 4) * (l if k % 4 == 0 else w) * (1 if k % 4 == 0 else 0.6)) for k in range(8)]
    d.polygon(poly, fill=col(base, 12))
# --- écorce (0..1024, 512..1024), opaque
bark = Image.new('RGBA', (W, W // 2), (88, 78, 66, 255)); bd = ImageDraw.Draw(bark)
for i in range(2600):
    x = random.random() * W; y = random.random() * W / 2; ln = random.uniform(20, 120) * S
    c = random.randint(-28, 22); bd.line([(x, y), (x + random.uniform(-3, 3) * S, y + ln)], fill=(88 + c, 78 + c, 66 + c, 255), width=int(random.uniform(2, 6) * S))
img.paste(bark, (0, W // 2))
img = img.resize((1024, 1024), Image.LANCZOS)
# bords de l'alpha : dilatation de la couleur sous l'alpha nul (évite les franges noires au mipmapping)
rgb = img.convert('RGB'); a = img.getchannel('A')
bl = rgb.filter(ImageFilter.GaussianBlur(6)); out = Image.composite(rgb, bl, a.point(lambda v: 255 if v > 8 else 0)); out.putalpha(a)
out.save(sys.argv[1] if len(sys.argv) > 1 else 'atlas.png')
print('ok')
