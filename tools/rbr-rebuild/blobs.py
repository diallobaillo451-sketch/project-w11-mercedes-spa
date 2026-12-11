# circuits-fix : bosses de la grille physique (passe-haut 2D sur les cellules roulables) confrontées à la géométrie visible.
# Une bosse absente du maillage visible (artefact du bake) est aplanie à la hauteur visible. WRITE=1 écrit cf/overlay/<dir>/surface.bin
import json, numpy as np, sys, os
from scipy.ndimage import gaussian_filter, label
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from raster import raster
c, tdir = sys.argv[1], sys.argv[2]
S = '/workspace/f1-game/rbr9/site/' + tdir + '/'
d = json.load(open(S + 'surface.json')); N, ND, D0, DS = d['N'], d['ND'], d['D0'], d['DSTEP']
g = np.fromfile(S + 'surface.bin', dtype='<u2')[:N * ND].reshape(N, ND).copy(); T = g & 7; H = ((g >> 3).astype(np.int32) - 4096) * 0.01
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz']))
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); L = np.hypot(tx, tz); tx /= L; tz /= L
drv = (T >= 1) & (T <= 3)
off = D0 + np.arange(ND) * DS
wr = np.array(d['wr']); wl = np.array(d['wl'])
near = (off[None, :] <= wr[:, None] + 2.5) & (off[None, :] >= -wl[:, None] - 2.5)
m = drv & near
Hw = np.where(m, H, 0.0); W = gaussian_filter(m.astype(float), (3, 3), mode=('wrap', 'nearest')); Hs = gaussian_filter(Hw, (3, 3), mode=('wrap', 'nearest')) / np.maximum(W, 1e-6)
hp = np.where(m, H - Hs, 0)
bad = m & (np.abs(hp) > 0.07)
lab, nl = label(bad)
fixed = 0; rep = []
for k in range(1, nl + 1):
    ii, jj = np.where(lab == k)
    if len(ii) < 3 or len(ii) > 400: continue
    i0 = int(np.median(ii)); amp = float(hp[ii, jj][np.argmax(np.abs(hp[ii, jj]))])
    # hauteur visible sous les cellules
    X = cx[ii] - tz[ii] * off[jj]; Z = cz[ii] + tx[ii] * off[jj]
    x0, x1, z0, z1 = X.min() - 1, X.max() + 1, Z.min() - 1, Z.max() + 1
    nW, nH = int((x1 - x0) / 0.5) + 1, int((z1 - z0) / 0.5) + 1
    R = raster(c, x0, z0, x1, z1, np.full((nH, nW), cy[i0], np.float32))
    px = ((X - x0) / 0.5).astype(int); pz = ((Z - z0) / 0.5).astype(int)
    vis = R['gh'][pz, px]
    ok = vis > -1e8
    if ok.sum() < 0.6 * len(ii): continue
    gh = cy[ii] + H[ii, jj]
    dv = gh[ok] - vis[ok]
    mx = float(np.max(np.abs(dv)))
    if mx > 0.06 and mx < 0.6 and abs(amp) <= 0.5 and len(ii) <= 60:   # au-delà : étages multiples (pont, tunnel, stands) → pas touché
        rep.append((i0, int(np.median(jj)), len(ii), round(amp, 2), round(mx, 2)))
        if os.environ.get('WRITE'):
            hn = Hs[ii, jj].copy(); hn[ok] = (vis - cy[ii])[ok]
            q = np.clip(np.round(hn / 0.01).astype(int) + 4096, 0, 8191)
            g[ii, jj] = (q.astype(np.uint16) << 3) | T[ii, jj].astype(np.uint16); fixed += len(ii)
print(c, 'bosses', nl, 'artefacts (écart au visible > 6 cm)', len(rep), 'cellules corrigées', fixed)
for r in sorted(rep, key=lambda r: -abs(r[4]))[:12]: print('  s %5d col %3d n %3d hp %+.2f écart %.2f' % r)
if os.environ.get('WRITE') and fixed:
    o = '/workspace/f1-game/rbr9/site/' + tdir; os.makedirs(o, exist_ok=True); g.astype('<u2').tofile(o + '/surface.bin')
