# raster vue de dessus (0,5 m) autour de la ligne droite des stands : sol (hauteur, matériau) et murs
import json, numpy as np, sys
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from surf import load
CELL = 0.5
def tiles(name):
    P = json.load(open(f'/workspace/f1-game/rbr9/geo/{name}.json')); B = open(f'/workspace/f1-game/rbr9/geo/{name}.bin', 'rb').read()
    for p in P:
        pos = np.frombuffer(B, np.float32, p['nv'] * 3, p['off']).reshape(-1, 3)
        idx = np.frombuffer(B, np.uint32, p['ni'], p['off'] + p['nv'] * 12).reshape(-1, 3)
        yield p, pos, idx
def raster(name, x0, z0, x1, z1, href):
    W, H = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
    gh = np.full((H, W), -1e9, np.float32); gm = np.full((H, W), -1, np.int32); wall = np.zeros((H, W), np.float32) - 1e9; wlo = np.full((H, W), 1e9, np.float32)
    mats = []
    for p, pos, idx in tiles(name):
        A, Bv, C = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
        mnx = np.minimum(np.minimum(A[:, 0], Bv[:, 0]), C[:, 0]); mxx = np.maximum(np.maximum(A[:, 0], Bv[:, 0]), C[:, 0])
        mnz = np.minimum(np.minimum(A[:, 2], Bv[:, 2]), C[:, 2]); mxz = np.maximum(np.maximum(A[:, 2], Bv[:, 2]), C[:, 2])
        sel = (mxx >= x0) & (mnx <= x1) & (mxz >= z0) & (mnz <= z1)
        if not sel.any(): continue
        if p['mat'] not in mats: mats.append(p['mat'])
        mi = mats.index(p['mat'])
        A, Bv, C = A[sel], Bv[sel], C[sel]
        nrm = np.cross(Bv - A, C - A); nl = np.linalg.norm(nrm, axis=1) + 1e-12; ny = np.abs(nrm[:, 1]) / nl
        for k in range(len(A)):
            a, b, c = A[k], Bv[k], C[k]
            ix0 = max(0, int((min(a[0], b[0], c[0]) - x0) / CELL)); ix1 = min(W - 1, int((max(a[0], b[0], c[0]) - x0) / CELL) + 1)
            iz0 = max(0, int((min(a[2], b[2], c[2]) - z0) / CELL)); iz1 = min(H - 1, int((max(a[2], b[2], c[2]) - z0) / CELL) + 1)
            if ix1 < ix0 or iz1 < iz0: continue
            gx = x0 + (np.arange(ix0, ix1 + 1) + 0.5) * CELL; gz = z0 + (np.arange(iz0, iz1 + 1) + 0.5) * CELL
            X, Z = np.meshgrid(gx, gz)
            d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
            if ny[k] < 0.35:   # face verticale : mur / objet
                # empreinte : segment épaissi
                for t in np.linspace(0, 1, 12):
                    for (p0, p1) in ((a, b), (b, c), (c, a)):
                        q = p0 + (p1 - p0) * t; jx = int((q[0] - x0) / CELL); jz = int((q[2] - z0) / CELL)
                        if 0 <= jx < W and 0 <= jz < H:
                            ylo, yhi = min(a[1], b[1], c[1]), max(a[1], b[1], c[1])
                            wall[jz, jx] = max(wall[jz, jx], yhi); wlo[jz, jx] = min(wlo[jz, jx], ylo)
                continue
            if abs(d) < 1e-9: continue
            l1 = ((b[2] - c[2]) * (X - c[0]) + (c[0] - b[0]) * (Z - c[2])) / d
            l2 = ((c[2] - a[2]) * (X - c[0]) + (a[0] - c[0]) * (Z - c[2])) / d
            l3 = 1 - l1 - l2
            ins = (l1 >= -1e-4) & (l2 >= -1e-4) & (l3 >= -1e-4)
            if not ins.any(): continue
            y = l1 * a[1] + l2 * b[1] + l3 * c[1]
            sub_h = gh[iz0:iz1 + 1, ix0:ix1 + 1]; sub_m = gm[iz0:iz1 + 1, ix0:ix1 + 1]
            if ny[k] > 0.8:
                hr = href[iz0:iz1 + 1, ix0:ix1 + 1]
                upd = ins & (y > sub_h) & (y < hr + 2.0) & (y > hr - 8)
                sub_h[upd] = y[upd]; sub_m[upd] = mi
    return dict(x0=x0, z0=z0, gh=gh, gm=gm, wall=wall, wlo=wlo, mats=mats)
