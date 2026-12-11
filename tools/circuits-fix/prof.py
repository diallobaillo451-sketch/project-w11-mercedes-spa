import json, numpy as np, sys
sys.path.insert(0, '/workspace/f1-game/cf/pit'); from surf import load
c, tdir = sys.argv[1], sys.argv[2]; a, b, st = map(int, sys.argv[3:6]); side = int(sys.argv[6]) if len(sys.argv) > 6 else 0
R = np.load(f'/workspace/f1-game/cf/geo/{c}_r.npz'); gh, gm, wall, wlo, href = R['gh'], R['gm'], R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0']); mats = list(R['mats'])
d, T, H = load(tdir); N = d['N']; cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz']))
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
sym = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
used = {}
for i in range(a, b, st):
    i %= N; row = ''
    for sg in ([side] if side else (-1, 1)):
        s = ''
        for k in range(0, 120):
            dd = sg * k * 0.5; x = cx[i] + (-tz[i]) * dd; z = cz[i] + tx[i] * dd
            jx, jz = int((x - x0) / 0.5), int((z - z0) / 0.5)
            if not (0 <= jz < gm.shape[0] and 0 <= jx < gm.shape[1]): s += ' '; continue
            if wall[jz, jx] > href[jz, jx] + 0.4 and wlo[jz, jx] < href[jz, jx] + 1.2: s += '|'; continue
            m = gm[jz, jx]
            if m < 0: s += '.'; continue
            if abs(gh[jz, jx] - href[jz, jx]) > 1.5: s += '^'; continue
            used.setdefault(m, 0); used[m] += 1; s += sym[m % len(sym)]
        row += (s[::-1] + '#' if sg < 0 else s)
    print('%5d %s' % (i, row))
print({sym[m % len(sym)]: mats[m] for m in sorted(used, key=lambda q: -used[q])[:14]})
