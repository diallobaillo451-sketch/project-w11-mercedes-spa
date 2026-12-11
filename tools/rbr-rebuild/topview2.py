# vue de dessus (0,25 m/px) : sol du modèle (matériaux), murs visibles (rouge), barrières physiques (jaune), voie des stands (cyan), grille roulable
import json, numpy as np, sys
from PIL import Image, ImageDraw
R = np.load('/workspace/f1-game/rbr9/geo/redbull_r.npz'); gh, gm, wall, wlo, href = R['gh'], R['gm'], R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0'])
bfile, s_c, half, out = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
pit = sys.argv[5] if len(sys.argv) > 5 else None
d = json.load(open('/workspace/f1-game/rbr9/site/track_redbull/surface.json')); cx, cz = np.array(d['cx']), np.array(d['cz'])
X0, Z0 = cx[s_c] - half, cz[s_c] - half; SC = int(sys.argv[6]) if len(sys.argv) > 6 else 4; W = int(2 * half * SC)
img = Image.new('RGB', (W, W), (25, 25, 25)); px = img.load()
rng = np.random.default_rng(3); pal = rng.integers(70, 200, (400, 3))
import os
_cl = json.load(open('/workspace/f1-game/rbr9/geo/redbull_classes.json')); _mats = list(R['mats'])
for k, mm in enumerate(_mats):
    cl = _cl.get(mm)
    if cl == 'grass': pal[k] = (40, 170, 40)
    elif cl == 'road': pal[k] = (110, 110, 120)
    elif cl == 'kerb': pal[k] = (200, 60, 160)
for v in range(W):
    for u in range(W):
        x = X0 + u / SC; z = Z0 + v / SC; jx = int((x - x0) / 0.5); jz = int((z - z0) / 0.5)
        if 0 <= jz < gm.shape[0] and 0 <= jx < gm.shape[1]:
            if wall[jz, jx] > href[jz, jx] + 0.25 and wlo[jz, jx] < href[jz, jx] + 1.5: px[u, v] = (230, 40, 40)
            elif gm[jz, jx] >= 0: px[u, v] = tuple(int(c) for c in pal[gm[jz, jx]])
dr = ImageDraw.Draw(img)
buf = open(bfile, 'rb').read(); nb = int.from_bytes(buf[0:4], 'little'); S = np.frombuffer(buf, np.float32, nb * 4, 28).reshape(nb, 4)
for a in S:
    if abs(a[0]) > 1e6: continue
    if min(a[0], a[2]) > X0 + 2 * half or max(a[0], a[2]) < X0 or min(a[1], a[3]) > Z0 + 2 * half or max(a[1], a[3]) < Z0: continue
    dr.line([((a[0] - X0) * SC, (a[1] - Z0) * SC), ((a[2] - X0) * SC, (a[3] - Z0) * SC)], fill=(255, 230, 0), width=2)
if pit:
    P = json.load(open(pit)); pts = [((x - X0) * SC, (z - Z0) * SC) for x, z in zip(P['x'], P['z'])]; dr.line(pts, fill=(0, 230, 255), width=2)
pts = [((x - X0) * SC, (z - Z0) * SC) for x, z in zip(cx, cz)]; dr.line(pts, fill=(255, 255, 255), width=1)
for k in range(0, d['N'], 50):
    if abs(cx[k] - cx[s_c]) < half and abs(cz[k] - cz[s_c]) < half: dr.text(((cx[k] - X0) * SC + 4, (cz[k] - Z0) * SC), str(k), fill=(255, 255, 255))
img.save(out); print(out)
