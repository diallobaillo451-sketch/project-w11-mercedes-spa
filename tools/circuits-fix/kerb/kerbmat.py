# matériaux visibles (dessus) aux cellules « vibreur » de la grille sans maillage kerb
import json, numpy as np, sys, collections
sys.path.insert(0, '/workspace/f1-game/cf/geo')
from raster import raster, CELL
from scipy.spatial import cKDTree
c, tdir, a, b = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
d = json.load(open(f'/workspace/f1-game/stage_cf/{tdir}/surface.json'))
g = np.fromfile(f'/workspace/f1-game/stage_cf/{tdir}/surface.bin', dtype='<u2'); N, ND = d['N'], d['ND']; g = g[:N * ND].reshape(N, ND); T = g & 7
H = ((g >> 3).astype(np.int32) - 4096) * 0.01
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz'])); D0, DS = d['D0'], d['DSTEP']
ii = np.arange(a, b) % N
x0, x1 = cx[ii].min() - 20, cx[ii].max() + 20; z0, z1 = cz[ii].min() - 20, cz[ii].max() + 20
W, Hh = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
kd = cKDTree(np.c_[cx, cz]); X, Z = np.meshgrid(x0 + (np.arange(W) + .5) * CELL, z0 + (np.arange(Hh) + .5) * CELL)
_, nn = kd.query(np.c_[X.ravel(), Z.ravel()]); href = cy[nn].reshape(Hh, W).astype(np.float32)
R = raster(c, x0, z0, x1, z1, href)
tx = np.roll(cx, -1) - np.roll(cx, 1); tz = np.roll(cz, -1) - np.roll(cz, 1); L = np.hypot(tx, tz); tx /= L; tz /= L
cnt = collections.Counter(); dd = collections.defaultdict(list)
for i in ii:
    for j in np.where(T[i] == 2)[0]:
        o = D0 + j * DS; px = int((cx[i] - tz[i] * o - x0) / CELL); pz = int((cz[i] + tx[i] * o - z0) / CELL)
        m = R['gm'][pz, px]; nm = R['mats'][m] if m >= 0 else 'none'; cnt[nm] += 1; dd[nm].append(o)
for k, v in cnt.most_common(): print(k, v, 'd %.1f..%.1f' % (min(dd[k]), max(dd[k])))
print('wl/wr', np.mean(np.array(d['wl'])[ii]), np.mean(np.array(d['wr'])[ii]))
