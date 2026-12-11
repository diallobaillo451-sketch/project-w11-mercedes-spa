import json, numpy as np, sys
from scipy.spatial import cKDTree
sys.path.insert(0, '/workspace/f1-game/cf/pit'); from surf import load
c, tdir = sys.argv[1], sys.argv[2]
R = np.load(f'/workspace/f1-game/cf/geo/{c}_r.npz'); gm = R['gm']; x0, z0 = float(R['x0']), float(R['z0']); mats = list(R['mats'])
d, T, H = load(tdir); N, ND, D0, DS = d['N'], d['ND'], d['D0'], d['DSTEP']; cx, cz = np.array(d['cx']), np.array(d['cz'])
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
V = {}
for i in range(N):
    for j in range(0, ND, 2):
        t = T[i, j]
        if t == 7 or t == 0: continue
        dd = D0 + j * DS; x = cx[i] - tz[i] * dd; z = cz[i] + tx[i] * dd
        jx, jz = int((x - x0) / 0.5), int((z - z0) / 0.5)
        if not (0 <= jz < gm.shape[0] and 0 <= jx < gm.shape[1]): continue
        m = gm[jz, jx]
        if m < 0: continue
        V.setdefault(m, np.zeros(8, int))[t] += 1
for m, v in sorted(V.items(), key=lambda q: -q[1].sum())[:25]:
    print(mats[m], v.sum(), 'asph %d kerb %d peint %d herbe %d grav %d' % tuple(v[1:6]))
