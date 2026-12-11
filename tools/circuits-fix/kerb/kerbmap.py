# vue de dessus : matériaux visibles (vibreurs rouges) + vibreurs de la grille physique (jaune) + ligne centrale (cyan)
import json, numpy as np, sys
sys.path.insert(0, '/workspace/f1-game/cf/geo')
from raster import raster, CELL
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw
c, tdir, a, b = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]); outp = sys.argv[5]
d = json.load(open(f'/workspace/f1-game/stage_cf/{tdir}/surface.json'))
g = np.fromfile(f'/workspace/f1-game/stage_cf/{tdir}/surface.bin', dtype='<u2'); N, ND = d['N'], d['ND']; g = g[:N * ND].reshape(N, ND); T = g & 7
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz'])); D0, DS = d['D0'], d['DSTEP']
ii = np.arange(a, b) % N
x0, x1 = cx[ii].min() - 40, cx[ii].max() + 40; z0, z1 = cz[ii].min() - 40, cz[ii].max() + 40
W, H = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
kd = cKDTree(np.c_[cx, cz]); X, Z = np.meshgrid(x0 + (np.arange(W) + .5) * CELL, z0 + (np.arange(H) + .5) * CELL)
_, nn = kd.query(np.c_[X.ravel(), Z.ravel()]); href = cy[nn].reshape(H, W).astype(np.float32)
R = raster(c, x0, z0, x1, z1, href)
def col(m):
    m = m.lower()
    if 'kerb' in m: return (220, 40, 40)
    if 'line' in m: return (240, 240, 240)
    if 'asph-grv' in m: return (150, 140, 110)
    if 'asph' in m or 'road' in m: return (90, 90, 95)
    if 'grass' in m: return (60, 140, 60)
    if 'sand' in m or 'grav' in m: return (200, 180, 120)
    return (40, 40, 60)
pal = np.array([col(m) for m in R['mats']] + [(0, 0, 0)], np.uint8)
img = pal[R['gm']]; img[R['wall'] > -1e8] = (255, 0, 255)
im = Image.fromarray(img); dr = ImageDraw.Draw(im)
tx = np.roll(cx, -1) - np.roll(cx, 1); tz = np.roll(cz, -1) - np.roll(cz, 1); L = np.hypot(tx, tz); tx /= L; tz /= L
for i in ii:
    js = np.where(T[i] == 2)[0]
    for j in js[::1]:
        o = D0 + j * DS; px = (cx[i] - tz[i] * o - x0) / CELL; pz = (cz[i] + tx[i] * o - z0) / CELL
        im.putpixel((int(px), int(pz)), (255, 230, 0)) if 0 <= px < W and 0 <= pz < H else None
    if i % 50 == 0:
        px = (cx[i] - x0) / CELL; pz = (cz[i] - z0) / CELL; dr.text((px + 3, pz), str(i), fill=(0, 255, 255))
im = im.resize((W * 2, H * 2), Image.NEAREST); im.save(outp); print(W, H, R['mats'][:40])
