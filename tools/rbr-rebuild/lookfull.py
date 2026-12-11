# aperçu : région autour de la ligne de départ, image PNG (asphalte de piste, autres sols, murs) + ligne centrale
import json, numpy as np, sys
from scipy.spatial import cKDTree
from PIL import Image
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild'); sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from raster import raster, CELL
from surf import load
c, tdir, span = sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 700
d, T, Hs = load(tdir); N = d['N']; cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz']))
ii = np.r_[np.arange(N - int(span), N), np.arange(0, int(span))] % N
x0, x1 = cx[ii].min() - 70, cx[ii].max() + 70; z0, z1 = cz[ii].min() - 70, cz[ii].max() + 70
W, H = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
kd = cKDTree(np.c_[cx, cz]); X, Z = np.meshgrid(x0 + (np.arange(W) + .5) * CELL, z0 + (np.arange(H) + .5) * CELL)
_, nn = kd.query(np.c_[X.ravel(), Z.ravel()]); href = cy[nn].reshape(H, W).astype(np.float32)
R = raster(c, x0, z0, x1, z1, href)
np.savez_compressed(f'/workspace/f1-game/rbr9/geo/{c}_full_r.npz', gh=R['gh'], gm=R['gm'], wall=R['wall'], wlo=R['wlo'], x0=x0, z0=z0, href=href, mats=np.array(R['mats']))
# matériau de la piste = majoritaire sur la ligne centrale
jx = ((cx[ii] - x0) / CELL).astype(int); jz = ((cz[ii] - z0) / CELL).astype(int)
cm = R['gm'][jz, jx]; vals, cnt = np.unique(cm[cm >= 0], return_counts=True)
print('matériaux sur la ligne centrale', [(R['mats'][v], int(n)) for v, n in sorted(zip(vals, cnt), key=lambda q: -q[1])[:6]])
img = np.zeros((H, W, 3), np.uint8) + 30
gm = R['gm']; trackm = set(int(v) for v, n in zip(vals, cnt) if n > 20)
rng = np.random.default_rng(1); pal = rng.integers(60, 200, (len(R['mats']), 3))
img[gm >= 0] = pal[gm[gm >= 0]] // 2
for m in trackm: img[gm == m] = (120, 120, 120)
wm = (R['wall'] > R['href'] + 0.5) & (R['wlo'] < R['href'] + 1.0) if 'href' in R else (R['wall'] > -1e8)
wm = (R['wall'] > href + 0.4) & (R['wlo'] < href + 1.2)
img[wm] = (255, 60, 60)
img[jz, jx] = (255, 255, 0)
Image.fromarray(img[::-1]).save(f'/workspace/f1-game/rbr9/geo/{c}_full_look.png')
print('image', W, H)
