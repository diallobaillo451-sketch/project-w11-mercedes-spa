# distance case → façade (face verticale ≥ 2 m) du côté garages, pour chaque équipe
import json, numpy as np, sys, os
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from raster import raster, CELL
c, tdir = sys.argv[1], sys.argv[2]
S = '/workspace/f1-game/rbr9/site/' + tdir + '/'
P = json.load(open(S + 'pitlane.json'))
x, z, d = np.array(P['x']), np.array(P['z']), np.array(P['d'])
L = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
mid = len(d) // 2; ws = np.sign(d[mid]) or 1
for team, sb in (P.get('boxes') or {}).items():
    k = int(np.searchsorted(L, sb)); k = min(max(k, 1), len(x) - 2)
    tx, tz = x[k + 1] - x[k - 1], z[k + 1] - z[k - 1]; n = np.hypot(tx, tz); tx /= n; tz /= n
    rx, rz = -tz * ws, tx * ws          # vers l'extérieur de la piste (côté travail)
    bx, bz = x[k] + rx * 2.7, z[k] + rz * 2.7
    R = raster(c, bx - 14, bz - 14, bx + 14, bz + 14, np.full((57, 57), 0, np.float32) + 0)
    # hauteur des murs : wall - wlo
    W = R['wall'] - R['wlo']; best = None
    for t in np.arange(0, 14, 0.25):
        px, pz = bx + rx * t, bz + rz * t; i, j = int((pz - (bz - 14)) / CELL), int((px - (bx - 14)) / CELL)
        if 0 <= i < W.shape[0] and 0 <= j < W.shape[1] and W[i, j] > 2.0: best = t; break
    print(c, team, 'case→façade', best)
    if os.environ.get('ONE'): break
