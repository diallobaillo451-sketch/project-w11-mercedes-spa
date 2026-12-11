#!/usr/bin/env python3
"""Écarte le chemin des stands des murs VISIBLES qu'il frôle (panneaux, rails, accessoires à < CLR m) : champ de distance des
faces verticales de la géométrie rendue (même détection que analyse.py), poussée ≤ MAXP m, lissage, extrémités fixes.
Usage : pushpath.py <circuit> [root=…] [clr=1.5] [maxp=1.5] → cf/overlay/<piste>/pitlane.json"""
import json, os, sys, numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A
c = sys.argv[1]; opt = dict(a.split('=') for a in sys.argv[2:]); tdir = A.CIRCUITS[c]
root = opt.get('root', '/workspace/f1-game/stage_cf'); clr, maxp = float(opt.get('clr', 1.5)), float(opt.get('maxp', 1.5))
P = json.load(open(f'{root}/{tdir}/pitlane.json')); X0, Z0 = np.array(P['x'], float), np.array(P['z'], float)
m, T, Hh, cx, cz, tx, tz = A.load_surface(f'{root}/{tdir}')
G = A.Grid(X0.min() - 20, Z0.min() - 20, X0.max() + 20, Z0.max() + 20)
span, ylo, yhi = A.visible_walls(c, G)
_, nn = cKDTree(np.c_[cx, cz]).query(np.c_[X0, Z0]); cy = np.array(m['cy'])
gref = float(np.median(Hh[nn, ((np.array(P['d']) - m['D0']) / m['DSTEP']).round().astype(int).clip(0, m['ND'] - 1)] + cy[nn]))
# sol local : hauteur de la grille au plus proche point du chemin (approximation suffisante sur la voie)
vis = (span >= 0.4)
iz, ix = np.nonzero(vis); W = np.c_[G.x0 + (ix + .5) * A.C, G.z0 + (iz + .5) * A.C]
_, kk = cKDTree(np.c_[X0, Z0]).query(W); gp = Hh[nn[kk], ((np.array(P['d'])[kk] - m['D0']) / m['DSTEP']).round().astype(int).clip(0, m['ND'] - 1)] + cy[nn[kk]]
okw = (ylo[iz, ix] - gp < 0.8) & (yhi[iz, ix] - gp > 0.4); vis[:] = False; vis[iz[okw], ix[okw]] = True
dt = ndimage.distance_transform_edt(~vis) * A.C; gx, gz = ndimage.sobel(dt, 1), ndimage.sobel(dt, 0)
X, Z = X0.copy(), Z0.copy(); fixed = np.zeros(len(X), bool); fixed[:3] = fixed[-3:] = True
def dist(X, Z):
    i, j = G.ij(X, Z); i, j = i.clip(0, G.H - 1), j.clip(0, G.W - 1); return dt[i, j], gx[i, j], gz[i, j]
d0, _, _ = dist(X, Z); print(c, 'points à moins de', clr, 'm d\'un mur visible :', int((d0 < clr).sum()), '/', len(X))
for it in range(60):
    d, a, b = dist(X, Z); need = (d < clr) & ~fixed
    if not need.any(): break
    n = np.hypot(a, b) + 1e-9; X[need] += a[need] / n[need] * 0.1; Z[need] += b[need] / n[need] * 0.1
    off = np.hypot(X - X0, Z - Z0); cap = off > maxp; X[cap] = X0[cap] + (X[cap] - X0[cap]) / off[cap] * maxp; Z[cap] = Z0[cap] + (Z[cap] - Z0[cap]) / off[cap] * maxp
    Xs, Zs = ndimage.gaussian_filter1d(X, 1.5, mode='nearest'), ndimage.gaussian_filter1d(Z, 1.5, mode='nearest'); X[~fixed], Z[~fixed] = Xs[~fixed], Zs[~fixed]
d1, _, _ = dist(X, Z); print(c, 'après', it + 1, 'passes :', int((d1 < clr).sum()), 'points < clr · minimum', round(float(d0.min()), 2), '→', round(float(d1.min()), 2), 'm · déplacement max', round(float(np.hypot(X - X0, Z - Z0).max()), 2), 'm')
_, ii = cKDTree(np.c_[cx, cz]).query(np.c_[X, Z]); dd = (X - cx[ii]) * -tz[ii] + (Z - cz[ii]) * tx[ii]
Q = dict(P); Q.update(x=[round(float(v), 2) for v in X], z=[round(float(v), 2) for v in Z], d=[round(float(v), 2) for v in dd])
Q['note'] = P.get('note', '') + f' · pushpath.py : écarté des murs visibles ({clr} m)'
os.makedirs(f'/workspace/f1-game/cf/overlay/{tdir}', exist_ok=True); json.dump(Q, open(f'/workspace/f1-game/cf/overlay/{tdir}/pitlane.json', 'w'), separators=(',', ':'))
