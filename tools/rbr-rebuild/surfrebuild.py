# Red Bull Ring · hauteurs de la grille physique recalculées sur le sol VISIBLE (triangles quasi horizontaux de la géométrie rendue,
# hauteur exacte au point par barycentre). La source (zip) était ~10 cm sous la piste visible, avec des trous (s≈180–200, bord gauche,
# jusqu'à 3 m). Types de sol (asphalte, vibreur, herbe…) conservés. Sans sol visible au point : hauteur source + décalage médian.
import json, numpy as np, sys, os
from scipy.ndimage import median_filter
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild')
from surf import load
c, tdir = sys.argv[1], sys.argv[2]
G = '/workspace/f1-game/rbr9/geo/'; SITE = '/workspace/f1-game/rbr9/site/' + tdir + '/'
d, T, H = load(tdir); N, ND, D0, DS = d['N'], d['ND'], d['D0'], d['DSTEP']
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz']))
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
off = D0 + np.arange(ND) * DS
X = (cx[:, None] - tz[:, None] * off[None]).ravel(); Z = (cz[:, None] + tx[:, None] * off[None]).ravel()
P0 = (cy[:, None] + H).ravel()
_A = cy[:, None] + H; _W = np.r_[_A[-10:], _A, _A[:10]]; ref = median_filter(_W, size=(21, 41), mode='nearest')[10:-10].ravel()
B = 1.0; kx = np.floor(X / B).astype(np.int64); kz = np.floor(Z / B).astype(np.int64)
order = np.lexsort((kx, kz)); key = kz[order] * 100000 + kx[order]
QQ, YY = [], []
P = json.load(open(G + c + '.json')); BIN = open(G + c + '.bin', 'rb').read()
x0, x1, z0, z1 = X.min(), X.max(), Z.min(), Z.max()
ntri = 0
for p in P:
    pos = np.frombuffer(BIN, np.float32, p['nv'] * 3, p['off']).reshape(-1, 3).astype(np.float64)
    idx = np.frombuffer(BIN, np.uint32, p['ni'], p['off'] + p['nv'] * 12).reshape(-1, 3)
    A, Bv, C = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    nr = np.cross(Bv - A, C - A); nl = np.linalg.norm(nr, axis=1) + 1e-12; ny = np.abs(nr[:, 1]) / nl
    mnx = np.minimum(np.minimum(A[:, 0], Bv[:, 0]), C[:, 0]); mxx = np.maximum(np.maximum(A[:, 0], Bv[:, 0]), C[:, 0])
    mnz = np.minimum(np.minimum(A[:, 2], Bv[:, 2]), C[:, 2]); mxz = np.maximum(np.maximum(A[:, 2], Bv[:, 2]), C[:, 2])
    sel = np.where((ny > 0.5) & (mxx >= x0) & (mnx <= x1) & (mxz >= z0) & (mnz <= z1))[0]
    for k in sel:
        a, b, e = A[k], Bv[k], C[k]
        cand = []
        for bz in range(int(np.floor(mnz[k] / B)), int(np.floor(mxz[k] / B)) + 1):
            lo = np.searchsorted(key, bz * 100000 + int(np.floor(mnx[k] / B))); hi = np.searchsorted(key, bz * 100000 + int(np.floor(mxx[k] / B)), 'right')
            if hi > lo: cand.append(order[lo:hi])
        if not cand: continue
        q = np.concatenate(cand); px, pz = X[q], Z[q]
        den = (b[2] - e[2]) * (a[0] - e[0]) + (e[0] - b[0]) * (a[2] - e[2])
        if abs(den) < 1e-12: continue
        l1 = ((b[2] - e[2]) * (px - e[0]) + (e[0] - b[0]) * (pz - e[2])) / den; l2 = ((e[2] - a[2]) * (px - e[0]) + (a[0] - e[0]) * (pz - e[2])) / den; l3 = 1 - l1 - l2
        ins = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        if not ins.any(): continue
        q = q[ins]; y = l1[ins] * a[1] + l2[ins] * b[1] + l3[ins] * e[1]
        ok = (y > ref[q] - 12) & (y < ref[q] + 12); QQ.append(q[ok]); YY.append(y[ok]); ntri += 1
QQ = np.concatenate(QQ); YY = np.concatenate(YY); o = np.lexsort((-YY, QQ)); QQ, YY = QQ[o], YY[o]
K = 6; C = np.full((X.size, K), np.nan); st = np.searchsorted(QQ, np.arange(X.size)); en = np.searchsorted(QQ, np.arange(X.size), 'right')
for k in range(K): sel = (st + k) < en; C[sel, k] = YY[st[sel] + k]
C = C.reshape(N, ND, K); P0g = P0.reshape(N, ND)
# marche depuis la ligne centrale : à chaque pas latéral (25 cm) on suit le sol visible le plus proche du pas précédent (|Δ| < 0,35 m) ;
# un mur (face verticale, dessus plus haut) ou un étage inférieur (route du tunnel sous la ligne droite) n'est jamais suivi
jc = int(round(-D0 / DS)); h = np.full((N, ND), np.nan); vis = np.zeros((N, ND), bool)
c0 = C[:, jc]; dd0 = np.abs(c0 - P0g[:, jc, None]); dd0[np.isnan(dd0)] = 1e9; sc0 = np.where(dd0 < 0.6, -np.nan_to_num(c0, nan=-1e9), 1e9); k0 = sc0.argmin(1); okc = dd0[np.arange(N), k0] < 0.6
h[:, jc] = np.where(okc, c0[np.arange(N), k0], P0g[:, jc]); vis[:, jc] = okc
for rng_ in (range(jc + 1, ND), range(jc - 1, -1, -1)):
    for j in rng_:
        pj = j - 1 if j > jc else j + 1; prev = h[:, pj]; cj = C[:, j]
        dd = np.abs(cj - prev[:, None]); dd[np.isnan(dd)] = 1e9; sc = np.where(dd < 0.35, -np.nan_to_num(cj, nan=-1e9), 1e9); k = sc.argmin(1); okj = dd[np.arange(N), k] < 0.35   # le plus HAUT des sols continus (revêtement au-dessus du terrain)
        h[:, j] = np.where(okj, cj[np.arange(N), k], prev + (P0g[:, j] - P0g[:, pj])); vis[:, j] = okj
has = vis.ravel(); best = h.ravel()
has = best > -1e8
Tf = T.ravel(); drv = (Tf >= 1) & (Tf <= 3)
dlt = (best - P0)[has & drv]; med = float(np.median(dlt))
print(c, 'triangles', ntri, 'points couverts %.1f %%' % (100 * has.mean()), 'piste couverte %.1f %%' % (100 * has[drv].mean()), 'décalage médian source→visible %+.3f m' % med,
      'p5/p95', np.percentile(dlt, [5, 95]).round(3), 'trous corrigés (> 0,4 m)', int((np.abs(dlt) > 0.4).sum()))
# lissage : on garde la forme fine de la grille source (déjà lissée) et on lui applique l'écart BASSE FRÉQUENCE au visible (σ 4 m × 1 m) ;
# là où il reste > 20 cm (trous, tranchée près de la ligne droite), le sol visible est pris tel quel
from scipy.ndimage import gaussian_filter
Vh = best.reshape(N, ND); Pg = P0.reshape(N, ND); Dl = Vh - Pg; mk = (np.abs(Dl) < 0.3).astype(float)
def gs(a): w = np.r_[a[-30:], a, a[:30]]; return gaussian_filter(w, (4, 4), mode='nearest')[30:-30]
Dsm = gs(Dl * mk) / np.maximum(gs(mk), 1e-3); Hb = Pg + Dsm
hole = np.abs(Vh - Hb) > 0.2; Hb[hole] = Vh[hole]
print('  lissé : trous pris au visible', int(hole.sum()), 'écart résiduel p50/p95 %.3f/%.3f' % tuple(np.percentile(np.abs(Vh - Hb)[(T >= 1) & (T <= 3)], [50, 95])))
# rigoles étroites (≤ 1,25 m en travers, ≤ 3 m le long) sur la bande roulable : fermeture morphologique (bouchées, ≤ 30 cm)
from scipy.ndimage import grey_closing
Hc = grey_closing(np.r_[Hb[-5:], Hb, Hb[:5]], size=(1, 5), mode='nearest')[5:-5]; Hc = grey_closing(np.r_[Hc[-5:], Hc, Hc[:5]], size=(3, 1), mode='nearest')[5:-5]
drv2 = (T >= 1) & (T <= 3); fill = drv2 & (Hc - Hb > 0.02) & (Hc - Hb < 0.3)
print('  rigoles bouchées', int(fill.sum()), 'cellules'); Hb = np.where(fill, Hc, Hb)
Hn = Hb - cy[:, None]
q = np.clip(np.round(Hn / 0.01).astype(np.int64) + 4096, 0, 8191).astype(np.uint16)
g = (q << 3) | T.astype(np.uint16)
if os.environ.get('WRITE'): g.astype('<u2').tofile(SITE + 'surface.bin'); print('écrit', SITE + 'surface.bin')
if os.environ.get('REPORT'):
    import collections
    D = (best - P0).reshape(N, ND); Hs = has.reshape(N, ND)
    w = np.where(Hs & (np.abs(D) > 0.4))
    cl = collections.defaultdict(list)
    for i, j in zip(*w): cl[(i // 25 * 25, int(off[j] // 5 * 5))].append((D[i, j], T[i, j]))
    for k, v in sorted(cl.items(), key=lambda kv: -len(kv[1]))[:25]:
        a = np.array([x[0] for x in v]); print('  s %4d d %+4d n %4d Δ moy %+.2f [%+.2f, %+.2f] types %s' % (k[0], k[1], len(v), a.mean(), a.min(), a.max(), dict(collections.Counter(int(x[1]) for x in v))))
