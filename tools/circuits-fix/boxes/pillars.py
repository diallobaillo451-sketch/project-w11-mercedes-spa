# repère les piliers / séparations de garages : faces verticales dont la normale est parallèle à la voie, près de la façade
import json, numpy as np, sys, os
sys.path.insert(0, '/workspace/f1-game/cf/geo')
from raster import tiles
c, tdir = sys.argv[1], sys.argv[2]
P = json.load(open('/workspace/f1-game/stage_cf/' + tdir + '/pitlane.json'))
x, z, d = np.array(P['x']), np.array(P['z']), np.array(P['d'])
L = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
bx = P['boxes']; s0, s1 = min(bx.values()) - 25, max(bx.values()) + 25
k0, k1 = np.searchsorted(L, s0), np.searchsorted(L, s1)
ws = float(os.environ.get('WS', 0)) or (np.sign(d[len(d)//2]) or 1)
pts = []
for p, pos, idx in tiles(c):
    A, B, C = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    cen = (A + B + C) / 3
    sel = (cen[:, 0] > x[k0:k1].min() - 40) & (cen[:, 0] < x[k0:k1].max() + 40) & (cen[:, 2] > z[k0:k1].min() - 40) & (cen[:, 2] < z[k0:k1].max() + 40)
    if not sel.any(): continue
    A, B, C, cen = A[sel], B[sel], C[sel], cen[sel]
    nr = np.cross(B - A, C - A); ar = np.linalg.norm(nr, axis=1) + 1e-12; nr /= ar[:, None]
    for q, n_, a, m in zip(cen, nr, ar, [p['mat']] * len(cen)):
        if abs(n_[1]) > 0.3: continue
        dd = (x[k0:k1] - q[0]) ** 2 + (z[k0:k1] - q[2]) ** 2; j = k0 + int(np.argmin(dd))
        j = min(max(j, 1), len(x) - 2)
        tx, tz = x[j+1] - x[j-1], z[j+1] - z[j-1]; tn = np.hypot(tx, tz); tx /= tn; tz /= tn
        rx, rz = -tz * ws, tx * ws
        off = (q[0] - x[j]) * rx + (q[2] - z[j]) * rz
        sl = L[j] + (q[0] - x[j]) * tx + (q[2] - z[j]) * tz
        al = abs(n_[0] * tx + n_[2] * tz)
        pts.append((sl, off, al, a / 2, q[1], m))
import collections
pts = [p for p in pts if 1 < p[1] < 25]
print('n', len(pts))
# façade : offset dominant des faces normales à la voie (al<0.3)
fo = np.array([p[1] for p in pts if p[2] < 0.3]); fa = np.array([p[3] for p in pts if p[2] < 0.3])
h, e = np.histogram(fo, bins=np.arange(0, 25, 0.5), weights=fa); print('façade offs', [(e[i], round(h[i])) for i in np.argsort(-h)[:5]])
# séparations : faces alignées avec la voie (al>0.85)
sp = [(p[0], p[1], p[3], p[5]) for p in pts if p[2] > 0.85]
hs, es = np.histogram([q[0] for q in sp], bins=np.arange(s0, s1, 0.5), weights=[q[2] for q in sp])
pk = [round(es[i] + 0.25, 1) for i in range(1, len(hs) - 1) if hs[i] > 1.0 and hs[i] >= hs[i-1] and hs[i] >= hs[i+1]]
print('pics s', pk)
print('diffs', np.round(np.diff(pk), 1).tolist())
print('mats', collections.Counter(q[3] for q in sp).most_common(6))
print('boxes', bx)
