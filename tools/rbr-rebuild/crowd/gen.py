"""Public des tribunes, tous circuits : détection géométrique des gradins + places assises.
Signature d'un gradin (indépendante des noms de matériaux, absents sur la plupart des modèles) : en une place donnée, une
marche horizontale à la hauteur h, une marche PLUS BASSE (h − 0,15…1,1 m) du côté de la piste et une marche PLUS HAUTE
(h + 0,15…1,1 m) du côté opposé, et rien au-dessus sur 1,3 m (pas sous une dalle). Les places existantes valides sont gardées,
les tribunes vides sont remplies, les places flottantes / enterrées / hors gradin sont retirées.
Sortie : <track>/crowd.bin (uint32 n + n × float32 x y z lacet) dans le repère scène du jeu."""
import sys, os, json, time, numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__)); import gltfgeo
from audit import MAP, GHP, read_crowd
RES = 0.5; L = 5; MAXD = 320.0
def run(cid, out_root):
    t0 = time.time(); td, sd = MAP[cid]
    S = json.load(open(f'{GHP}/{td}/surface.json')); C = np.c_[S['cx'], S['cz']]
    tree = cKDTree(C)
    tris = gltfgeo.circuit_tris(f'{GHP}/assets/{sd}')
    T = []
    for (t, m, nn) in tris:
        n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); Ln = np.linalg.norm(n, axis=1) + 1e-12
        T.append(t[np.abs(n[:, 1] / Ln) > 0.9])
    T = np.concatenate(T); del tris
    print(cid, 'tris', len(T), flush=True)
    d, _ = tree.query(T.mean(1)[:, [0, 2]]); T = T[d < MAXD + 60]
    lo = C.min(0) - MAXD; hi = C.max(0) + MAXD
    W, H = int((hi[0] - lo[0]) / RES) + 1, int((hi[1] - lo[1]) / RES) + 1
    R = np.full((H, W, L), np.nan, np.float32); cnt = np.zeros((H, W), np.uint8)
    for t in T:
        xz = t[:, [0, 2]]; mn = np.maximum(np.floor((xz.min(0) - lo) / RES).astype(int), 0); mx = np.minimum(np.floor((xz.max(0) - lo) / RES).astype(int), [W - 1, H - 1])
        if (mx < mn).any() or (mx - mn + 1).prod() > 400000: continue
        ii, jj = np.meshgrid(np.arange(mn[0], mx[0] + 1), np.arange(mn[1], mx[1] + 1)); px = lo[0] + (ii + 0.5) * RES; pz = lo[1] + (jj + 0.5) * RES
        a, b, c = xz; v0 = b - a; v1 = c - a; den = v0[0] * v1[1] - v0[1] * v1[0]
        if abs(den) < 1e-10: continue
        v2x = px - a[0]; v2z = pz - a[1]
        l1 = (v2x * v1[1] - v2z * v1[0]) / den; l2 = (v0[0] * v2z - v0[1] * v2x) / den
        k = (l1 >= -1e-6) & (l2 >= -1e-6) & (l1 + l2 <= 1 + 1e-6)
        if not k.any(): continue
        y = (t[0, 1] + l1[k] * (t[1, 1] - t[0, 1]) + l2[k] * (t[2, 1] - t[0, 1])).astype(np.float32); I = jj[k]; J = ii[k]
        rows = R[I, J].astype(np.float32); dup = np.any(np.abs(rows - y[:, None]) < 0.06, axis=1); c = cnt[I, J]; ok = ~dup & (c < L)
        R[I[ok], J[ok], c[ok]] = y[ok]; cnt[I[ok], J[ok]] += 1
    t1 = time.time()
    def layers_at(x, z):
        j = np.clip(((x - lo[0]) / RES).astype(int), 0, W - 1); i = np.clip(((z - lo[1]) / RES).astype(int), 0, H - 1); return R[i, j]
    ii, jj = np.nonzero(cnt)
    xs = lo[0] + (jj + 0.5) * RES; zs = lo[1] + (ii + 0.5) * RES
    d, ci = tree.query(np.c_[xs, zs]); keep = (d > 9) & (d < MAXD); ii, jj, xs, zs, d, ci = ii[keep], jj[keep], xs[keep], zs[keep], d[keep], ci[keep]
    to = (C[ci] - np.c_[xs, zs]) / (d[:, None] + 1e-9)
    Lc = R[ii, jj]; seats = []
    def has(x, z, h, a, b):
        dy = layers_at(x, z) - h[:, None]; return np.any((dy > a) & (dy < b), axis=1)
    for l in range(L):
        h = Lc[:, l]; v = ~np.isnan(h)
        if not v.any(): continue
        x, z, hh, tx, tz = xs[v], zs[v], h[v], to[v, 0], to[v, 1]
        low = has(x + tx * 1.0, z + tz * 1.0, hh, -1.1, -0.15) | has(x + tx * 1.5, z + tz * 1.5, hh, -1.1, -0.15)
        high = has(x - tx * 1.0, z - tz * 1.0, hh, 0.15, 1.1) | has(x - tx * 1.5, z - tz * 1.5, hh, 0.15, 1.1)
        dy = Lc[v] - hh[:, None]; clear = ~np.any((dy > 0.2) & (dy < 1.3), axis=1)
        ok = low & high & clear
        seats.append(np.c_[x[ok], hh[ok], z[ok], tx[ok], tz[ok]])
    G = np.concatenate(seats) if seats else np.zeros((0, 5))
    rng = np.random.default_rng(2020 + len(cid))
    if len(G):
        kt = cKDTree(G[:, [0, 2]]); nb = kt.query_ball_point(G[:, [0, 2]], 4.0, return_length=True); G = G[nb >= 30]
    if len(G):   # v2 : toits / façades en escalier exclus — une tribune reste à moins de 22 m au-dessus de la piste voisine
        _, gi = tree.query(G[:, [0, 2]]); rel = G[:, 1] - np.asarray(S['cy'])[gi]; G = G[(rel > float(os.environ.get('MINREL', '-2'))) & (rel < 22)]   # MINREL (v3, Montréal / Magny-Cours) : plus de spectateurs debout au pied / sur le haut des barrières
    if os.environ.get('ONLYNEAR') and os.path.exists(f'{GHP}/{td}/crowd.bin') and len(G):
        # RBR : le modèle a des talus en terrasses (pris pour des gradins) → places assises seulement sur les tribunes de la source
        A0 = read_crowd(f'{GHP}/{td}/crowd.bin'); dn, _ = cKDTree(A0[:, [0, 2]]).query(G[:, [0, 2]]); G = G[dn < float(os.environ['ONLYNEAR'])]
    nstand = len(G)
    G = G[rng.random(len(G)) < 0.72]
    jit = (rng.random((len(G), 2)) - 0.5) * 0.18; G[:, 0] += jit[:, 0]; G[:, 2] += jit[:, 1]
    new = np.c_[G[:, 0], G[:, 1], G[:, 2], np.arctan2(G[:, 3], -G[:, 4])]
    old = np.zeros((0, 4)); kept = 0; n_old = 0; cp = f'{GHP}/{td}/crowd.bin'
    if os.path.exists(cp):
        A = read_crowd(cp); n_old = len(A)
        dy = A[:, 1][:, None] - layers_at(A[:, 0], A[:, 2]); on = np.any(np.abs(dy) < 0.25, axis=1)
        near_stand = (cKDTree(G[:, [0, 2]]).query(A[:, [0, 2]])[0] < 1.2) if len(G) else np.zeros(len(A), bool)
        good = (on & near_stand) if near_stand.mean() > 0.6 else on   # gradins bien détectés : les places hors gradin (toits, passerelles) partent
        old = A[good]; kept = int(good.sum())
        if len(old) and len(new):
            dn, _ = cKDTree(old[:, [0, 2]]).query(new[:, [0, 2]]); new = new[dn > 2.5]
    out = np.concatenate([old, new]).astype(np.float32)
    if len(out) > 45000: out = out[np.random.default_rng(5).choice(len(out), 45000, replace=False)]
    os.makedirs(f'{out_root}/{td}', exist_ok=True)
    with open(f'{out_root}/{td}/crowd.bin', 'wb') as f: f.write(np.array([len(out)], np.uint32).tobytes()); f.write(out.tobytes())
    st = dict(circuit=cid, old=n_old, kept=kept, stand_cells=nstand, added=int(len(new)), total=int(len(out)), raster_s=round(t1 - t0), total_s=round(time.time() - t0))
    print(json.dumps(st), flush=True); return st
if __name__ == '__main__':
    for c in sys.argv[2].split(','): run(c, sys.argv[1])
