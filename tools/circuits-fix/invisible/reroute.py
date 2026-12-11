#!/usr/bin/env python3
"""Reroutage local du chemin des stands : les tronçons qui traversent un mur VISIBLE (rail, pneus, béton — signalés par
analyse.py « mur visible sur le chemin ») sont remplacés par le plus court chemin sur l'asphalte visible (matériaux de la
géométrie rendue, raster cf/geo/<c>_r.npz de look.py), loin des murs, dans la grille physique (|d| ≤ 44 m).
Les segments de collision coupés autrefois autour de l'ancien tracé et adossés à un mur visible sont rétablis s'ils
sont à plus de KEEP m du nouveau tracé (voies rapide et de travail).
Usage : reroute.py <circuit> <dossier piste> [ref_barriers=<barriers.bin d'origine>] [marge=30] [side=±1] [keep=1.9]
Écrit cf/overlay/<piste>/pitlane.json (+ barriers.bin si ref donné)."""
import json, os, sys, struct, numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import distance_transform_edt, binary_dilation, gaussian_filter1d
from skimage.graph import MCP_Geometric
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A
c, tdir = sys.argv[1], sys.argv[2]; opt = dict(a.split('=') for a in sys.argv[3:])
ROOT = opt.get('root', '/workspace/f1-game/stage_cf'); OUT = f"/workspace/f1-game/cf/overlay/{tdir}"
T0 = f'{ROOT}/{tdir}'
m, T, Hh, cx, cz, tx, tz = A.load_surface(T0); N, ND, D0, DS = m['N'], m['ND'], m['D0'], m['DSTEP']
P = json.load(open(T0 + '/pitlane.json')); px, pz = np.array(P['x'], float), np.array(P['z'], float)
R = np.load(f'{A.GEO}/{c}_r.npz'); gh, gm, wall, wlo, href = R['gh'], R['gm'], R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0']); mats = list(R['mats'])
Hr, Wr = gm.shape
def cell(x, z): return int((z - z0) / 0.5), int((x - x0) / 0.5)
# matériaux d'asphalte : votes de la grille physique (comme genpit.py)
V = {}
for i in range(0, N, 2):
    for j in range(0, ND, 3):
        t = T[i, j]
        if t in (0, 7): continue
        dd = D0 + j * DS; x = cx[i] - tz[i] * dd; z = cz[i] + tx[i] * dd
        jz, jx = cell(x, z)
        if 0 <= jz < Hr and 0 <= jx < Wr and gm[jz, jx] >= 0: V.setdefault(gm[jz, jx], np.zeros(8, int))[t] += 1
asph = {k for k, v in V.items() if v.sum() >= 60 and (v[1] + v[2] + v[3]) / v.sum() > 0.6}
wallm = (wall > href + 0.3) & (wlo < href + 1.3)
ground = (gm >= 0) & (np.abs(gh - href) < 1.6)
pave = ground & np.isin(gm, list(asph)) & ~wallm
dt = distance_transform_edt(~binary_dilation(wallm, iterations=1)) * 0.5
cost = np.where(pave, 1.0 + 6.0 * np.exp(-np.maximum(0, dt - 1.2) / 0.8), 1e6); cost[dt < 1.3] = 1e6
YY, XX = np.mgrid[0:Hr, 0:Wr]; PX = x0 + (XX.ravel() + .5) * 0.5; PZ = z0 + (YY.ravel() + .5) * 0.5
_, nn = cKDTree(np.c_[cx, cz]).query(np.c_[PX, PZ]); DD = np.abs((PX - cx[nn]) * (-tz[nn]) + (PZ - cz[nn]) * tx[nn]).reshape(Hr, Wr); cost[DD > 44] = 1e6
# tronçons fautifs : le chemin (± 1,1 m) touche un mur visible
L = np.r_[0, np.cumsum(np.hypot(np.diff(px), np.diff(pz)))]
u = np.arange(0, L[-1], 0.5); qx, qz = np.interp(u, L, px), np.interp(u, L, pz)
tq = np.gradient(np.c_[qx, qz], axis=0); tq /= np.linalg.norm(tq, axis=1)[:, None]
bad = np.zeros(len(u), bool)
for off in (-1.1, -0.5, 0, 0.5, 1.1):
    for k in range(len(u)):
        jz, jx = cell(qx[k] - tq[k, 1] * off, qz[k] + tq[k, 0] * off)
        if 0 <= jz < Hr and 0 <= jx < Wr and wallm[jz, jx]: bad[k] = True
mg = float(opt.get('marge', 30)); secs = []
k = 0
while k < len(u):
    if bad[k]:
        j = k
        while j < len(u) and (bad[j] or (bad[j:j + int(2 * mg)].any())): j += 1
        secs.append((max(0, u[k] - mg), min(L[-1], u[j - 1] + mg))); k = j
    else: k += 1
print(c, 'tronçons fautifs', [(round(a), round(b)) for a, b in secs])
NX, NZ = list(qx), list(qz)
newx, newz = [], []; cur = 0
for a, b in secs:
    ka, kb = int(a / 0.5), min(len(u) - 1, int(b / 0.5))
    s = cell(qx[ka], qz[ka]); g = cell(qx[kb], qz[kb])
    mcp = MCP_Geometric(cost); cc, _ = mcp.find_costs([s], [g]); tot = cc[g]
    pth = np.array(mcp.traceback(g)); rx, rz = x0 + (pth[:, 1] + .5) * 0.5, z0 + (pth[:, 0] + .5) * 0.5
    print(f'  {a:.0f}–{b:.0f} m : coût {tot:.0f} ({len(pth)} cellules)', 'BLOQUÉ' if tot >= 1e6 else '')
    if tot >= 1e6: continue
    newx += list(qx[cur:ka]) + list(rx); newz += list(qz[cur:ka]) + list(rz); cur = kb + 1
newx += list(qx[cur:]); newz += list(qz[cur:])
X, Z = np.array(newx), np.array(newz)
# lissage + rééchantillonnage 2 m (extrémités gardées)
Ls = np.r_[0, np.cumsum(np.hypot(np.diff(X), np.diff(Z)))]; keep = np.r_[True, np.diff(Ls) > 1e-6]; X, Z, Ls = X[keep], Z[keep], Ls[keep]
uu = np.linspace(0, Ls[-1], int(Ls[-1] / 1.0) + 1); X, Z = np.interp(uu, Ls, X), np.interp(uu, Ls, Z)
Xs, Zs = gaussian_filter1d(X, 3, mode='nearest'), gaussian_filter1d(Z, 3, mode='nearest'); Xs[:3], Zs[:3], Xs[-3:], Zs[-3:] = X[:3], Z[:3], X[-3:], Z[-3:]
Ls = np.r_[0, np.cumsum(np.hypot(np.diff(Xs), np.diff(Zs)))]; uu = np.linspace(0, Ls[-1], int(Ls[-1] / 2.0) + 1); X, Z = np.interp(uu, Ls, Xs), np.interp(uu, Ls, Zs)
_, ii = cKDTree(np.c_[cx, cz]).query(np.c_[X, Z]); d = (X - cx[ii]) * -tz[ii] + (Z - cz[ii]) * tx[ii]
ss = (ii * m['ds']).round().astype(int)
Q = dict(P); Q.update(x=[round(float(v), 2) for v in X], z=[round(float(v), 2) for v in Z], s=[int(v) for v in ss], d=[round(float(v), 2) for v in d], length=round(float(uu[-1]), 2))
Q['note'] = (P.get('note', '') + ' · ' if P.get('note') else '') + 'reroute.py : tronçons à travers un mur visible remplacés par l\'asphalte visible'
os.makedirs(OUT, exist_ok=True); json.dump(Q, open(OUT + '/pitlane.json', 'w'), separators=(',', ':'))
print(c, 'chemin', len(X), 'pts', round(float(uu[-1])), 'm, |d| max', round(float(np.abs(d).max()), 1))
# collisions : rétablir les segments d'origine adossés et loin du nouveau tracé
if 'ref_barriers' in opt:
    cur_b = bytearray(open(T0 + '/barriers.bin', 'rb').read()); n = struct.unpack('<I', cur_b[:4])[0]
    ref = open(opt['ref_barriers'], 'rb').read(); nr = struct.unpack('<I', ref[:4])[0]
    if nr != n: print('  ! barrières de référence incompatibles', nr, n)
    else:
        S = np.frombuffer(cur_b, np.float32, n * 4, 28).reshape(n, 4).copy(); S0 = np.frombuffer(ref, np.float32, n * 4, 28).reshape(n, 4)
        dead = np.nonzero((S[:, 0] > 1e6) & (S0[:, 0] < 1e6))[0]
        side = float(opt.get('side', np.sign(np.median(d)) or 1)); kp = float(opt.get('keep', 1.9))
        tg = np.gradient(np.c_[X, Z], axis=0); tg /= np.linalg.norm(tg, axis=1)[:, None]
        work = np.c_[X - tg[:, 1] * 2.7 * side, Z + tg[:, 0] * 2.7 * side]
        lane = np.r_[np.c_[X, Z], work]; lane = np.r_[lane, (lane[:-1] + lane[1:]) / 2]; tr = cKDTree(lane)
        vis_tr = cKDTree(np.c_[x0 + (np.nonzero(wallm)[1] + .5) * 0.5, z0 + (np.nonzero(wallm)[0] + .5) * 0.5])
        rest = 0
        for k in dead:
            a, b = S0[k, :2].astype(float), S0[k, 2:].astype(float); pts = [a + (b - a) * t for t in np.linspace(0, 1, 6)]
            if min(tr.query(pts)[0]) < kp: continue
            if np.mean(np.array(vis_tr.query(pts)[0]) < 0.9) < 0.5: continue
            S[k] = S0[k]; rest += 1
        cur_b[28:28 + n * 16] = S.tobytes(); open(OUT + '/barriers.bin', 'wb').write(cur_b); print(c, 'segments rétablis', rest, '/', len(dead))
