#!/usr/bin/env python3
"""Raccorde deux chemins des stands (A jusqu'à l'abscisse cutA, puis B depuis son point le plus proche) et écarte le résultat des
murs VISIBLES (champ de distance de la géométrie rendue) : chaque point est poussé jusqu'à CLR m du mur le plus proche (≤ 3 m).
Usage : splice.py <circuit> <piste> <A.json> <cutA> <B.json> [clr=1.7] → cf/overlay/<piste>/pitlane.json"""
import json, os, sys, numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import distance_transform_edt, gaussian_filter1d, sobel
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A
c, tdir, fa, cut, fb = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), sys.argv[5]; opt = dict(a.split('=') for a in sys.argv[6:])
clr = float(opt.get('clr', 1.7))
PA, PB = json.load(open(fa)), json.load(open(fb))
def arr(P): x, z = np.array(P['x'], float), np.array(P['z'], float); return x, z, np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
ax, az, aL = arr(PA); bx, bz, bL = arr(PB)
ka = int(np.searchsorted(aL, cut)); kb = int(np.argmin(np.hypot(bx - ax[ka], bz - az[ka])))
print(c, f'A[0:{ka}] ({aL[ka]:.0f} m) + B[{kb}:] (B depuis {bL[kb]:.0f} m), raccord {np.hypot(bx[kb] - ax[ka], bz[kb] - az[ka]):.1f} m')
X, Z = np.r_[ax[:ka], bx[kb:]], np.r_[az[:ka], bz[kb:]]
R = np.load(f'{A.GEO}/{c}_r.npz'); wall, wlo, href = R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0'])
wallm = (wall > href + 0.3) & (wlo < href + 1.3); dt = distance_transform_edt(~wallm) * 0.5
gx, gz = sobel(dt, 1), sobel(dt, 0); Hr, Wr = dt.shape
for it in range(40):
    jz = np.clip(((Z - z0) / 0.5).astype(int), 0, Hr - 1); jx = np.clip(((X - x0) / 0.5).astype(int), 0, Wr - 1)
    need = dt[jz, jx] < clr
    if not need.any(): break
    g = np.c_[gx[jz, jx], gz[jz, jx]]; gn = np.linalg.norm(g, axis=1) + 1e-9
    X[need] += (g[need, 0] / gn[need]) * 0.25; Z[need] += (g[need, 1] / gn[need]) * 0.25
    X, Z = gaussian_filter1d(X, 1.0, mode='nearest'), gaussian_filter1d(Z, 1.0, mode='nearest')
print('  points encore à moins de', clr, 'm d\'un mur :', int(need.sum()), 'après', it + 1, 'passes')
Ls = np.r_[0, np.cumsum(np.hypot(np.diff(X), np.diff(Z)))]
Xs, Zs = gaussian_filter1d(X, 2, mode='nearest'), gaussian_filter1d(Z, 2, mode='nearest')
Ls = np.r_[0, np.cumsum(np.hypot(np.diff(Xs), np.diff(Zs)))]; uu = np.linspace(0, Ls[-1], int(Ls[-1] / 2.0) + 1); X, Z = np.interp(uu, Ls, Xs), np.interp(uu, Ls, Zs)
m = json.load(open(f'/workspace/f1-game/cf/overlay/{tdir}/surface.json')) if os.path.exists(f'/workspace/f1-game/cf/overlay/{tdir}/surface.json') else json.load(open(f'/workspace/f1-game/ghp/{tdir}/surface.json'))
cx, cz = np.array(m['cx']), np.array(m['cz']); tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
_, ii = cKDTree(np.c_[cx, cz]).query(np.c_[X, Z]); d = (X - cx[ii]) * -tz[ii] + (Z - cz[ii]) * tx[ii]
Q = dict(PA); Q.update(x=[round(float(v), 2) for v in X], z=[round(float(v), 2) for v in Z], s=[int(round(v)) for v in ii * m['ds']], d=[round(float(v), 2) for v in d], length=round(float(uu[-1]), 2))
Q['note'] = PA.get('note', '') + f' · splice.py : sortie reprise de l\'ancien chemin, écartée des murs visibles ({clr} m)'
json.dump(Q, open(f'/workspace/f1-game/cf/overlay/{tdir}/pitlane.json', 'w'), separators=(',', ':'))
print(c, 'chemin', len(X), 'pts', round(float(uu[-1])), 'm')
