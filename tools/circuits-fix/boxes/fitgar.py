# ajuste la grille des garages (période, phase) sur les séparations détectées et propose des cases centrées sur une porte
import json, numpy as np, sys, os, subprocess
sys.path.insert(0, '/workspace/f1-game/cf/geo')
from raster import tiles
def seps(c, tdir, ws=None):
    P = json.load(open('/workspace/f1-game/stage_cf/' + tdir + '/pitlane.json'))
    x, z, d = np.array(P['x']), np.array(P['z']), np.array(P['d'])
    L = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
    bx = P['boxes']; s0, s1 = min(bx.values()) - 30, max(bx.values()) + 30
    k0, k1 = max(1, np.searchsorted(L, s0)), min(len(x) - 2, np.searchsorted(L, s1))
    ws = ws or (np.sign(d[len(d)//2]) or 1)
    xs, zs = x[k0:k1], z[k0:k1]
    S, W, O = [], [], []
    for p, pos, idx in tiles(c):
        A, B, C = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
        cen = (A + B + C) / 3
        sel = (cen[:, 0] > xs.min() - 30) & (cen[:, 0] < xs.max() + 30) & (cen[:, 2] > zs.min() - 30) & (cen[:, 2] < zs.max() + 30)
        if not sel.any(): continue
        A, B, C, cen = A[sel], B[sel], C[sel], cen[sel]
        nr = np.cross(B - A, C - A); ar = np.linalg.norm(nr, axis=1) + 1e-12; nr /= ar[:, None]
        v = np.abs(nr[:, 1]) < 0.3
        for q, n_, a in zip(cen[v], nr[v], ar[v]):
            j = k0 + int(np.argmin((xs - q[0]) ** 2 + (zs - q[2]) ** 2))
            tx, tz = x[j+1] - x[j-1], z[j+1] - z[j-1]; tn = np.hypot(tx, tz); tx /= tn; tz /= tn
            off = ((q[0] - x[j]) * -tz + (q[2] - z[j]) * tx) * ws
            if not (1 < off < 25): continue
            if abs(n_[0] * tx + n_[2] * tz) < 0.85: continue
            S.append(L[j] + (q[0] - x[j]) * tx + (q[2] - z[j]) * tz); W.append(min(a / 2, 4)); O.append(off)
    return P, np.array(S), np.array(W), np.array(O)
def fit(S, W):
    best = (0, 0, 0)
    for per in np.arange(5.0, 8.01, 0.02):
        ph = np.exp(2j * np.pi * S / per); r = abs((W * ph).sum()) / W.sum()
        if r > best[0]: best = (r, per, (np.angle((W * ph).sum()) / (2 * np.pi) * per) % per)
    return best
if __name__ == '__main__':
    c, tdir = sys.argv[1], sys.argv[2]
    P, S, W, O = seps(c, tdir, float(os.environ['WS']) if os.environ.get('WS') else None)
    if len(S) < 10: print(c, 'trop peu de séparations', len(S)); sys.exit()
    r, per, a = fit(S, W)
    bx = P['boxes']; v = np.array(list(bx.values()))
    ph = ((v - a) / per) % 1   # 0 = sur une séparation, 0.5 = centre de porte
    print(f'{c}: n={len(S)} cohérence={r:.2f} période={per:.2f} phase={a:.2f}  cases en fraction de garage: {np.round(ph,2).tolist()}')
    if r < 0.35: print('  grille non fiable'); sys.exit()
    # nouvelle grille : garage le plus proche de la 1re case, puis une case tous les 2 garages
    first = min(bx.values()); g0 = np.round((first - a) / per - 0.5)
    step = int(os.environ.get('STEP', 2))
    new = {t: round(float(a + per * (g0 + 0.5 + step * i)), 2) for i, t in enumerate(sorted(bx, key=bx.get))}
    print('  avant', bx); print('  après', new)
    # couverture : une séparation à ±1 période de chaque case
    for t, sv in new.items():
        if not (np.abs(S - sv) < per).any(): print('  ! pas de façade près de', t, sv)
    if os.environ.get('WRITE'):
        P['boxes'] = new
        out = f'/workspace/f1-game/cf/overlay/{tdir}/pitlane.json'
        json.dump(P, open(out, 'w'), separators=(',', ':')); print('  écrit', out)
