# écart hauteur physique (grille surface.bin) ↔ sol visible (raster 0,5 m de la géométrie rendue) sur la bande roulable ; rugosité longitudinale
import json, numpy as np, sys
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from surf import load
c, tdir = sys.argv[1], sys.argv[2]
R = np.load(f'/workspace/f1-game/rbr9/geo/{c}_r.npz'); gh = R['gh']; x0, z0 = float(R['x0']), float(R['z0'])
d, T, H = load(tdir); N, ND, D0, DS = d['N'], d['ND'], d['D0'], d['DSTEP']
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz'])); wl, wr = np.array(d['wl']), np.array(d['wr'])
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
off = D0 + np.arange(ND) * DS
X = cx[:, None] - tz[:, None] * off[None]; Z = cz[:, None] + tx[:, None] * off[None]
jx = ((X - x0) / 0.5).astype(int); jz = ((Z - z0) / 0.5).astype(int)
ok = (jx >= 0) & (jz >= 0) & (jx < gh.shape[1]) & (jz < gh.shape[0])
V = np.full(X.shape, np.nan); V[ok] = gh[jz[ok], jx[ok]]; V[V < -1e8] = np.nan
P = cy[:, None] + H
drv = (T >= 1) & (T <= 3)
band = drv & (off[None] >= -wl[:, None]) & (off[None] <= wr[:, None])
dev = P - V
m = band & np.isfinite(dev) & (np.abs(dev) < 1.5)
print(c, 'cellules piste', band.sum(), 'écart |p-v| p50/p95/p99/max', np.percentile(np.abs(dev[m]), [50, 95, 99, 100]).round(3))
# rugosité : 2e différence longitudinale sur la bande (m par m²)
d2 = P[np.r_[1:N, 0]] - 2 * P + P[np.r_[N - 1, 0:N - 1]]
mb = band & np.roll(band, 1, 0) & np.roll(band, -1, 0)
print('  rugosité |d²h| p95/p99/max', np.percentile(np.abs(d2[mb]), [95, 99, 100]).round(3))
for lo, hi, name in [(N - 250, N, 'ligne droite (fin)'), (0, 200, 'ligne droite (début)')]:
    sl = slice(lo, hi); mm = m[sl]; print('  %s écart p95/max' % name, np.percentile(np.abs(dev[sl][mm]), [95, 100]).round(3), 'rugosité max', np.abs(d2[sl][mb[sl]]).max().round(3))
if len(sys.argv) > 3:
    w = np.where(mb & (np.abs(d2) > float(sys.argv[3])))
    import collections; print('  pics d²h >', sys.argv[3], collections.Counter((w[0] // 20 * 20).tolist()).most_common(15))
big = np.where(m & (np.abs(dev) > 0.3))
import collections
print('  écarts > 0,3 m (s, col) :', collections.Counter([(int(i) // 5 * 5, int(off[j])) for i, j in zip(*big)]).most_common(12))
# 2e différence latérale (marches en travers)
d2l = np.abs(P[:, 2:] - 2 * P[:, 1:-1] + P[:, :-2]); bl = band[:, 2:] & band[:, 1:-1] & band[:, :-2]
print('  marche latérale |d²h| p99/max', np.percentile(d2l[bl], [99, 100]).round(3), 'où', collections.Counter([(int(i)//10*10) for i in np.where(bl & (d2l > 0.03))[0]]).most_common(10))
