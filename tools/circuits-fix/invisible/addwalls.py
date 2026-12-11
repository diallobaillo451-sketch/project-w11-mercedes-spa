#!/usr/bin/env python3
"""Ajoute des collisions aux murs VISIBLES qui n'en ont pas, dans une zone donnée (autour d'un ancien chemin des stands
abandonné, d'une sortie déplacée…) : cellules de faces verticales (≥ 0,4 m, pied au sol) sans segment à 1 m, hors des voies
rapide et de travail du chemin actuel (± CLR m) → segments de 0,5 m orientés selon le mur (ACP locale), type 2 (rail) ou 3.
Réécrit barriers.bin avec un index spatial reconstruit (format Barriers : cellules 8 m, marge 1,6 m).
Usage : addwalls.py <circuit> <piste> <zone.json (chemin x/z)> [rayon=25] [clr=1.6] [root=…]"""
import json, os, sys, struct, numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A
def write_barriers(path, S, K, C=8.0, margin=1.6):
    S = np.asarray(S, np.float32); K = np.asarray(K, np.uint8); n = len(S)
    live = S[:, 0] < 1e6; L = S[live]
    x0 = float(min(L[:, 0].min(), L[:, 2].min()) - 10); z0 = float(min(L[:, 1].min(), L[:, 3].min()) - 10)
    x1 = float(max(L[:, 0].max(), L[:, 2].max()) + 10); gw = int((x1 - x0) / C) + 1
    cells = {}
    for k in np.nonzero(live)[0]:
        ax, az, bx, bz = S[k]
        for gx in range(int((min(ax, bx) - margin - x0) // C), int((max(ax, bx) + margin - x0) // C) + 1):
            for gy in range(int((min(az, bz) - margin - z0) // C), int((max(az, bz) + margin - z0) // C) + 1):
                cells.setdefault(gy * gw + gx, []).append(k)
    keys = np.array(sorted(cells), np.uint32); off = np.zeros(len(keys) + 1, np.uint32); idx = []
    for q, kk in enumerate(keys): idx += cells[int(kk)]; off[q + 1] = len(idx)
    hdr = struct.pack('<IIfffII', n, len(keys), x0, z0, C, gw, 0)
    pad = b'\0' * ((4 - n % 4) % 4)
    open(path, 'wb').write(hdr + S.tobytes() + K.tobytes() + pad + keys.tobytes() + off.tobytes() + np.array(idx, np.uint32).tobytes())
if __name__ == '__main__':
    c, tdir, zf = sys.argv[1], sys.argv[2], sys.argv[3]; opt = dict(a.split('=') for a in sys.argv[4:])
    rad, clr = float(opt.get('rayon', 25)), float(opt.get('clr', 1.6)); OV = f'/workspace/f1-game/cf/overlay/{tdir}'
    GH = opt.get('root', f'/workspace/f1-game/ghp') + '/' + tdir
    if not os.path.exists(OV + '/barriers.bin'): os.makedirs(OV, exist_ok=True); import shutil; shutil.copy(GH + '/barriers.bin', OV + '/barriers.bin')
    S, K = A.load_barriers(OV + '/barriers.bin'); S = S.astype(np.float32).copy(); K = K.copy()
    Z = json.load(open(zf))
    if 'walls_without_collision' in Z:   # rapport analyse.py : cellules exactes des murs visibles sans collision
        pts = np.array([p for w in Z['walls_without_collision'] for p in w.get('pts', [])], float).reshape(-1, 2); Z = dict(x=pts[:, 0], z=pts[:, 1])
    zx, zz = np.array(Z['x'], float), np.array(Z['z'], float)
    P = json.load(open(OV + '/pitlane.json' if os.path.exists(OV + '/pitlane.json') else GH + '/pitlane.json')); px, pz = np.array(P['x'], float), np.array(P['z'], float)
    tg = np.gradient(np.c_[px, pz], axis=0); tg /= np.linalg.norm(tg, axis=1)[:, None]; side = np.sign(np.median(P['d'])) or 1
    lanes = np.r_[np.c_[px, pz], np.c_[px - tg[:, 1] * 2.7 * side, pz + tg[:, 0] * 2.7 * side]]
    lanes = np.r_[lanes, (lanes[:-1] + lanes[1:]) / 2]; trL = cKDTree(lanes)
    G = A.Grid(zx.min() - rad - 5, zz.min() - rad - 5, zx.max() + rad + 5, zz.max() + rad + 5)
    span, ylo, yhi = A.visible_walls(c, G)
    m, T, Hh, cx, cz, tx, tz = A.load_surface(OV if os.path.exists(OV + '/surface.json') else f'/workspace/f1-game/ghp/{tdir}')
    D = m['D0'] + np.arange(m['ND']) * m['DSTEP']; cy = np.array(m['cy'])
    # sol : grille physique la plus proche
    _, ii = cKDTree(np.c_[cx, cz]).query(np.c_[G.x0 + (np.arange(G.W) + .5) * A.C, np.full(G.W, G.z0)])
    iz, ix = np.nonzero(span >= 0.4); X = G.x0 + (ix + .5) * A.C; Zc = G.z0 + (iz + .5) * A.C
    _, nn = cKDTree(np.c_[cx, cz]).query(np.c_[X, Zc]); dd = (X - cx[nn]) * -tz[nn] + (Zc - cz[nn]) * tx[nn]
    jj = np.clip(np.round((dd - m['D0']) / m['DSTEP']).astype(int), 0, m['ND'] - 1); gnd = Hh[nn, jj] + cy[nn]
    ok = (ylo[iz, ix] - gnd < 0.8) & (yhi[iz, ix] - gnd > 0.4)
    dz_, _ = cKDTree(np.c_[zx, zz]).query(np.c_[X, Zc]); ok &= dz_ < rad
    dl, _ = trL.query(np.c_[X, Zc]); ok &= dl > clr
    live = S[:, 0] < 1e6; a, b = S[live, :2], S[live, 2:]
    segp = np.concatenate([a + (b - a) * t for t in np.linspace(0, 1, 9)]); dc, _ = cKDTree(segp).query(np.c_[X, Zc]); ok &= dc > 1.0
    W = np.c_[X[ok], Zc[ok]]; print(c, 'cellules de mur visible sans collision dans la zone :', len(W))
    if len(W):
        allw = np.c_[X, Zc]; trw = cKDTree(allw); add = []
        for p in W[::2]:
            nb = allw[trw.query_ball_point(p, 1.2)]
            if len(nb) >= 3: ev = np.linalg.eigh(np.cov((nb - nb.mean(0)).T))[1][:, -1]
            else: ev = np.array([1.0, 0.0])
            add.append([p[0] - ev[0] * 0.3, p[1] - ev[1] * 0.3, p[0] + ev[0] * 0.3, p[1] + ev[1] * 0.3])
        S2 = np.r_[S, np.array(add, np.float32)]; K2 = np.r_[K, np.full(len(add), 2, np.uint8)]
        write_barriers(OV + '/barriers.bin', S2, K2); print(c, 'segments ajoutés', len(add), '· total', len(S2))
