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
# --- touffe de feuillus (512..1024, 0..512) : 5 à 7 sous-touffes de feuilles distinctes, trous entre elles (alpha)
def leaf(x, y, l, rot, base):
    w = l * 0.5
    pts = [(x + math.cos(rot) * l, y + math.sin(rot) * l), (x + math.cos(rot + 1.57) * w * 0.6, y + math.sin(rot + 1.57) * w * 0.6),
           (x - math.cos(rot) * l * 0.25, y - math.sin(rot) * l * 0.25), (x + math.cos(rot - 1.57) * w * 0.6, y + math.sin(rot - 1.57) * w * 0.6)]
    d.polygon(pts, fill=col(base, 10))
    d.line([(x - math.cos(rot) * l * 0.2, y - math.sin(rot) * l * 0.2), (x + math.cos(rot) * l * 0.9, y + math.sin(rot) * l * 0.9)], fill=col((int(base[0] * 0.7), int(base[1] * 0.7), int(base[2] * 0.7)), 4), width=max(1, S))
cx, cy, R = 768 * S, 256 * S, 236 * S
subs = [(cx + random.uniform(-0.55, 0.55) * R, cy + random.uniform(-0.5, 0.45) * R, R * random.uniform(0.34, 0.5)) for _ in range(9)]
# brindilles
for (sx, sy, sr) in subs: d.line([(cx, cy + R * 0.9), (sx, sy)], fill=(70, 58, 44, 255), width=int(3 * S))
for (sx, sy, sr) in subs:
    for i in range(260):
        r = sr * math.sqrt(random.random()); a = random.random() * 2 * math.pi
        x, y = sx + r * math.cos(a), sy + r * math.sin(a)
        if (x - cx) ** 2 + (y - cy) ** 2 > R * R: continue
        shade = 0.55 + 0.55 * (1 - (y - (sy - sr)) / (2 * sr)) * (1 - 0.5 * r / sr) + random.uniform(-0.08, 0.08)
        leaf(x, y, random.uniform(11, 17) * S, random.random() * 6.28, (int(58 * shade), int(98 * shade), int(34 * shade)))
# --- palme (0..512, 512..768) : rachis de gauche à droite, folioles pendantes des deux côtés
oy = 640 * S
d.line([(6 * S, oy), (506 * S, oy + 10 * S)], fill=(96, 92, 50, 255), width=int(5 * S))
for k in range(70):
    t = k / 70; x = (10 + t * 490) * S; y = oy + t * 10 * S; ln = (118 * math.sin(math.pi * min(1, 0.15 + t)) + 14) * S * 0.98
    for sgn in (-1, 1):
        ang = sgn * (1.15 + random.uniform(-0.1, 0.1)) + 0.35
        ex, ey = x + math.cos(ang) * ln * 0.35, y + math.sin(ang) * ln
        shade = 0.8 + random.uniform(-0.12, 0.12)
        d.line([(x, y), (ex, ey)], fill=col((int(70 * shade), int(100 * shade), int(38 * shade)), 8), width=int(5 * S))
# --- pin parasol (512..1024, 512..768) : touffes d'aiguilles en éventail
for i in range(190):
    x = random.uniform(540, 996) * S; y = random.uniform(530, 750) * S
    for q in range(34):
        a = -math.pi / 2 + random.uniform(-1.4, 1.4); ln = random.uniform(10, 24) * S
        shade = 0.7 + 0.4 * (1 - (y / S - 530) / 220) + random.uniform(-0.08, 0.08)
        d.line([(x, y), (x + math.cos(a) * ln, y + math.sin(a) * ln)], fill=col((int(40 * shade), int(72 * shade), int(36 * shade)), 8), width=int(2 * S))
# --- écorce (0..512, 768..1024) et stipe de palmier (512..1024, 768..1024), opaques
bark = Image.new('RGBA', (W // 2, W // 4), (88, 78, 66, 255)); bd = ImageDraw.Draw(bark)
for i in range(1300):
    x = random.random() * W / 2; y = random.random() * W / 4; ln = random.uniform(20, 120) * S
    c = random.randint(-28, 22); bd.line([(x, y), (x + random.uniform(-3, 3) * S, y + ln)], fill=(88 + c, 78 + c, 66 + c, 255), width=int(random.uniform(2, 6) * S))
img.paste(bark, (0, 3 * W // 4))
palm = Image.new('RGBA', (W // 2, W // 4), (120, 104, 82, 255)); pd = ImageDraw.Draw(palm)
for k in range(0, W // 4, 14 * S):
    for x in range(0, W // 2, 22 * S):
        c = random.randint(-20, 15); pd.polygon([(x, k), (x + 11 * S, k + 12 * S), (x + 22 * S, k)], fill=(104 + c, 88 + c, 66 + c, 255))
    pd.line([(0, k), (W // 2, k)], fill=(78, 66, 50, 255), width=int(2 * S))
img.paste(palm, (W // 2, 3 * W // 4))
img = img.resize((1024, 1024), Image.LANCZOS)
# bords de l'alpha : dilatation de la couleur sous l'alpha nul (évite les franges noires au mipmapping)
rgb = img.convert('RGB'); a = img.getchannel('A')
bl = rgb.filter(ImageFilter.GaussianBlur(6)); out = Image.composite(rgb, bl, a.point(lambda v: 255 if v > 8 else 0)); out.putalpha(a)
out.save(sys.argv[1] if len(sys.argv) > 1 else 'atlas.png')
print('ok')
