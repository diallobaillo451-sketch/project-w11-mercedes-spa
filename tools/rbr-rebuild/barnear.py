# segments de barrière par (s, d) dans une fenêtre : python3 barnear.py <barriers.bin> s0 s1 d0 d1
import json, numpy as np, sys
from scipy.spatial import cKDTree
d = json.load(open('/workspace/f1-game/rbr9/site/track_redbull/surface.json'))
cx, cz = np.array(d['cx']), np.array(d['cz']); N = d['N']
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
buf = open(sys.argv[1], 'rb').read(); nb = int.from_bytes(buf[0:4], 'little'); S = np.frombuffer(buf, np.float32, nb * 4, 28).reshape(nb, 4)
K = np.frombuffer(buf, np.uint8, nb, 28 + nb * 16)
s0, s1, d0, d1 = map(float, sys.argv[2:6]); kd = cKDTree(np.c_[cx, cz])
M = (S[:, :2] + S[:, 2:]) / 2; ok = np.abs(M[:, 0]) < 1e6
_, ii = kd.query(M[ok]); idx = np.flatnonzero(ok)
dd = -(M[ok, 0] - cx[ii]) * tz[ii] + (M[ok, 1] - cz[ii]) * tx[ii]
dd = ((M[ok, 0] - cx[ii]) * -tz[ii] + (M[ok, 1] - cz[ii]) * tx[ii])
sel = (ii >= s0) & (ii <= s1) & (dd >= d0) & (dd <= d1)
print('segments', nb, 'actifs', ok.sum(), 'dans la fenêtre', sel.sum())
import collections
print(collections.Counter([(int(i) // 10 * 10, int(round(x))) for i, x in zip(ii[sel], dd[sel])]).most_common(40))
