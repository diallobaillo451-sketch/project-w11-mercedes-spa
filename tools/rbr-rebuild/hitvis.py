# chocs de sweep.ts : y a-t-il un mur VISIBLE (raster du modèle) à moins de 1 m du point d'impact ?
import sys, re, numpy as np
R = np.load('/workspace/f1-game/rbr9/geo/redbull_full_r.npz'); wall, wlo, href = R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0'])
vis = (wall > href + 0.25) & (wlo < href + 1.5)
for line in sys.stdin:
    m = re.search(r'xz (-?[\d.]+) (-?[\d.]+)', line)
    if not m: print(line.rstrip()); continue
    x, z = float(m[1]), float(m[2]); jx, jz = int((x - x0) / 0.5), int((z - z0) / 0.5)
    w = vis[max(0, jz - 2):jz + 3, max(0, jx - 2):jx + 3].any()
    print(('mur visible ' if w else 'INVISIBLE   ') + line.rstrip())
