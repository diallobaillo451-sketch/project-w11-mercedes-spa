"""audit du public : chaque place doit reposer sur une surface horizontale de tribune (|dy| < 0,25 m)"""
import sys, os, glob, numpy as np, json
sys.path.insert(0, os.path.dirname(__file__)); import gltfgeo
import os as _os
GHP = _os.environ.get('GHP', '/workspace/f1-game/ghp')
MAP = {'montreal': ('track_montreal', 'montreal'), 'magnycours': ('track_magnycours', 'magnycours'), 'spa': ('track', 'spa'), 'monza': ('track_monza', 'monza'), 'barcelona': ('track_barcelona', 'barcelona'), 'sepang': ('track_sepang', 'sepang'), 'silverstone': ('track_silverstone', 'silverstone'),
 'marina': ('track_marina', 'marina'), 'redbull': ('track_redbull', 'redbull'), 'bahrain': ('track_bahrain', 'bahrain'), 'hungaroring': ('track_hungaroring', 'hungaroring'), 'interlagos': ('track_interlagos', 'interlagos'),
 'imola': ('track_imola_2024', 'imola_2024'), 'albertpark': ('track_albert_park_2018', 'albert_park_2018'), 'nurburgring': ('track_nurburgring', 'nurburgring'), 'shanghai': ('track_shanghai', 'shanghai'), 'yas': ('track_yas', 'yas')}
def read_crowd(p):
    b = open(p, 'rb').read(); n = np.frombuffer(b, np.uint32, 1)[0]; return np.frombuffer(b, np.float32, n * 4, 4).reshape(n, 4).astype(np.float64)
class Up:
    """triangles orientés vers le haut, hachage 2 m"""
    def __init__(self, tris, mats, ny_min=0.6, C=2.0):
        T = []; M = []
        for (t, m, nn) in tris:
            e1 = t[:, 1] - t[:, 0]; e2 = t[:, 2] - t[:, 0]; n = np.cross(e1, e2); L = np.linalg.norm(n, axis=1) + 1e-12; ny = n[:, 1] / L
            ok = np.abs(ny) > ny_min   # deux sens (normales parfois inversées)
            T.append(t[ok]); M += [m] * int(ok.sum())
        self.T = np.concatenate(T); self.M = np.array(M); self.C = C
        mn = self.T[:, :, [0, 2]].min(1); mx = self.T[:, :, [0, 2]].max(1)
        self.cells = {}
        i0 = np.floor(mn / C).astype(int); i1 = np.floor(mx / C).astype(int)
        for k in range(len(self.T)):
            if (i1[k] - i0[k]).max() > 40: continue
            for a in range(i0[k, 0], i1[k, 0] + 1):
                for b in range(i0[k, 1], i1[k, 1] + 1): self.cells.setdefault((a, b), []).append(k)
    def heights(self, x, z):
        ks = self.cells.get((int(np.floor(x / self.C)), int(np.floor(z / self.C))), [])
        out = []
        for k in ks:
            t = self.T[k]; a, b, c = t[:, [0, 2]]; v0 = b - a; v1 = c - a; v2 = np.array([x, z]) - a
            d = v0[0] * v1[1] - v0[1] * v1[0]
            if abs(d) < 1e-12: continue
            l1 = (v2[0] * v1[1] - v2[1] * v1[0]) / d; l2 = (v0[0] * v2[1] - v0[1] * v2[0]) / d
            if l1 < -1e-4 or l2 < -1e-4 or l1 + l2 > 1 + 1e-4: continue
            out.append((t[0, 1] + l1 * (t[1, 1] - t[0, 1]) + l2 * (t[2, 1] - t[0, 1]), k))
        return out
if __name__ == '__main__':
    res = {}
    for cid in sys.argv[1].split(','):
        td, sd = MAP[cid]; cp = f'{GHP}/{td}/crowd.bin'
        if not os.path.exists(cp): res[cid] = 'NO crowd.bin'; print(cid, res[cid]); continue
        A = read_crowd(cp); tris = gltfgeo.circuit_tris(f'{GHP}/assets/{sd}'); U = Up(tris, None)
        S = A[np.random.default_rng(1).choice(len(A), min(4000, len(A)), replace=False)]
        dys = []
        for x, y, z, _ in S:
            h = U.heights(x, z)
            below = [y - hy for hy, _ in h if hy <= y + 0.6]
            dys.append(min(below, key=abs) if below else 99)
        d = np.array(dys)
        res[cid] = dict(n=len(A), ok=float(np.mean(np.abs(d) < 0.25)), float_=float(np.mean((d > 0.25) & (d < 90))), none=float(np.mean(d >= 90)), buried=float(np.mean(d < -0.25)), med=float(np.median(d[d < 90])) if (d < 90).any() else None)
        print(cid, res[cid], flush=True)
    json.dump(res, open('/workspace/f1-game/crowdfix/audit.json', 'w'), indent=1)
