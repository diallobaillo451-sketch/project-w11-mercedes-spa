# circuits-fix : vibreurs visibles (maillages kerb*) ↔ grille physique (type 2) ; écarts par portion du tour
import json, numpy as np, sys
sys.path.insert(0, '/workspace/f1-game/cf/geo')
from raster import tiles
c, tdir = sys.argv[1], sys.argv[2]; pat = sys.argv[3] if len(sys.argv) > 3 else 'kerb'
d = json.load(open(f'/workspace/f1-game/stage_cf/{tdir}/surface.json'))
g = np.fromfile(f'/workspace/f1-game/stage_cf/{tdir}/surface.bin', dtype='<u2'); N, ND = d['N'], d['ND']; g = g[:N * ND].reshape(N, ND)
T = g & 7; H = ((g >> 3).astype(np.int32) - 4096) * 0.01
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz'])); D0, DS = d['D0'], d['DSTEP']
tx = np.roll(cx, -1) - np.roll(cx, 1); tz = np.roll(cz, -1) - np.roll(cz, 1); L = np.hypot(tx, tz); tx /= L; tz /= L
rx, rz = -tz, tx
# vibreurs visibles : grille monde 0,25 m (hauteur max)
from collections import defaultdict
K = {}
for p, pos, idx in tiles(c):
    if pat not in p['mat'].lower(): continue
    A, B, C = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    for u in np.linspace(0, 1, 7):
        for v in np.linspace(0, 1 - u, max(1, int(7 * (1 - u)))):
            P = A + u * (B - A) + v * (C - A)
            for q in P: K[(int(np.floor(q[0] / .25)), int(np.floor(q[2] / .25)))] = max(K.get((int(np.floor(q[0] / .25)), int(np.floor(q[2] / .25))), -1e9), q[1])
print('cellules vibreur visibles', len(K))
miss = np.zeros((N,2), int); extra = np.zeros((N,2), int); hd = np.zeros(N)
j = np.arange(ND); off = D0 + j * DS
for i in range(N):
    X = cx[i] + rx[i] * off; Z = cz[i] + rz[i] * off
    vis = np.array([((int(np.floor(x / .25)), int(np.floor(z / .25))) in K) for x, z in zip(X, Z)])
    t = T[i]
    m = vis & (t != 2) & (t != 7); e = (~vis) & (t == 2)
    for sd,msk in ((0,off<0),(1,off>0)): miss[i,sd] = (m&msk).sum(); extra[i,sd] = (e&msk).sum()
    if vis.any():
        ys = np.array([K.get((int(np.floor(x / .25)), int(np.floor(z / .25))), np.nan) for x, z in zip(X[vis], Z[vis])])
        hd[i] = np.nanmax(np.abs(ys - (cy[i] + H[i][vis])))
np.savez(f'/workspace/f1-game/cf/kerb/{c}_k.npz', miss=miss, extra=extra, hd=hd)
A0,A1=[int(x) for x in (sys.argv[4] if len(sys.argv)>4 else '0-%d'%N).split('-')]
for a in range(A0, A1, 25):
    b = min(N, a + 25); print(f'{a:5d} G: vis-seul {miss[a:b,0].sum():4d} grille-seule {extra[a:b,0].sum():4d} | D: vis-seul {miss[a:b,1].sum():4d} grille-seule {extra[a:b,1].sum():4d} | dh {hd[a:b].max():.2f}')
