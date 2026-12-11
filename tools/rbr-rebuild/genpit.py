# circuits-fix · voie des stands praticable générée depuis la géométrie des tuiles (raster look.py) :
# bande d'asphalte entre le muret et la façade des garages, entrée / sortie par plus court chemin sur l'asphalte réel,
# cases des 10 équipes réparties devant la façade, surface (type + hauteur) restaurée dans le couloir, barrières ouvertes.
import json, numpy as np, sys, os
from scipy.spatial import cKDTree
from scipy.ndimage import median_filter, distance_transform_edt, gaussian_filter1d, binary_dilation
from skimage.graph import MCP_Geometric
sys.path.insert(0, '/workspace/f1-game/wt_rbr/tools/rbr-rebuild'); from surf import load
c, tdir = sys.argv[1], sys.argv[2]
opt = dict(a.split('=') for a in sys.argv[3:])
OUT = '/workspace/f1-game/rbr9/site/' + tdir
R = np.load(f'/workspace/f1-game/rbr9/geo/{c}_r.npz'); gh, gm, wall, wlo, href = R['gh'], R['gm'], R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0']); mats = list(R['mats'])
d, T, Hs = load(tdir); N, ND, D0, DS, ds = d['N'], d['ND'], d['D0'], d['DSTEP'], d['ds']
cx, cy, cz = map(np.array, (d['cx'], d['cy'], d['cz'])); wl, wr = np.array(d['wl']), np.array(d['wr'])
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
Hh, Ww = gm.shape
# votes : matériaux d'asphalte (grille physique)
V = {}
for i in range(0, N, 2):
    for j in range(0, ND, 3):
        t = T[i, j]
        if t in (0, 7): continue
        dd = D0 + j * DS; x = cx[i] - tz[i] * dd; z = cz[i] + tx[i] * dd
        jx, jz = int((x - x0) / 0.5), int((z - z0) / 0.5)
        if 0 <= jz < Hh and 0 <= jx < Ww and gm[jz, jx] >= 0: V.setdefault(gm[jz, jx], np.zeros(8, int))[t] += 1
asph = set(); unk = set()
for m in range(len(mats)):
    v = V.get(m)
    if v is None or v.sum() < 60: unk.add(m)
    elif (v[1] + v[2] + v[3]) / v.sum() > 0.6: asph.add(m)
# classes de matériaux de la source (extras.w11_class) : l'herbe, le gravier et les arbres ne sont JAMAIS de l'asphalte (îlot d'entrée du RBR)
_cf = f'/workspace/f1-game/rbr9/geo/{c}_classes.json'
if os.path.exists(_cf):
    _cl = json.load(open(_cf)); _bad = {k for k, mm in enumerate(mats) if _cl.get(mm) in ('grass', 'gravel', 'trees')}
    print(c, 'matériaux herbe/gravier/arbres (interdits aux chemins d\'entrée/sortie)', len(_bad))
else: _bad = set()
extra = opt.get('pave', '')
for nm in extra.split(','):
    if nm: asph |= {k for k, mm in enumerate(mats) if mm == nm}
wallm = (wall > href + 0.35) & (wlo < href + 1.3)
ground = (gm >= 0) & (np.abs(gh - href) < 1.6)
mid = np.zeros(len(mats) + 1, bool); mid[list(asph | unk)] = True
pave = ground & mid[np.where(gm >= 0, gm, len(mats))] & ~wallm
def cell(x, z): return int((z - z0) / 0.5), int((x - x0) / 0.5)
def at(i, dd): return cx[i] - tz[i] * dd, cz[i] + tx[i] * dd
span_b, span_f = int(opt.get('back', 700)), int(opt.get('fwd', 500))
stations = [(k % N) for k in range(-span_b, span_f)]
best = None
for sg in ((int(opt['side']),) if 'side' in opt else (1, -1)):
    rows = []
    for i in stations:
        e = wr[i] if sg > 0 else wl[i]
        if 'edge' in opt: e = min(e, float(opt['edge']))   # bord de piste de la grille trop large (voie des stands incluse : Nürburgring)
        k = int(e / 0.5); kw = None
        while k * 0.5 < e + 14 and k < 110:
            jz, jx = cell(*at(i, sg * k * 0.5))
            if 0 <= jz < Hh and 0 <= jx < Ww and wallm[jz, jx]: kw = k; break
            k += 1
        if kw is None: rows.append(None); continue
        k = kw
        def iswall(k):
            jz, jx = cell(*at(i, sg * k * 0.5)); return 0 <= jz < Hh and 0 <= jx < Ww and wallm[jz, jx]
        while k < 110:
            if iswall(k): k += 1; continue
            # muret double (béton + grillage, faces séparées de < 2 m) : on saute jusqu'à la dernière face
            nxt = [q for q in range(k + 1, k + int(float(opt.get('wgap', 2.0)) / 0.5) + 1) if iswall(q)]
            if nxt: k = nxt[-1] + 1; continue
            break
        a = k; gap = 0; b = k
        while k < 130:
            jz, jx = cell(*at(i, sg * k * 0.5))
            if not (0 <= jz < Hh and 0 <= jx < Ww): break
            if wallm[jz, jx]: break
            if pave[jz, jx]: b = k; gap = 0
            else:
                gap += 1
                if gap > 2: break
            k += 1
        w = (b - a) * 0.5
        # façade : au-delà de la bande, pas de sol (toit) ou mur dans les 3 m
        fac = False
        for q in range(b + 1, b + 7):
            jz, jx = cell(*at(i, sg * q * 0.5))
            if 0 <= jz < Hh and 0 <= jx < Ww and (wallm[jz, jx] or gm[jz, jx] < 0 or gh[jz, jx] > href[jz, jx] + 1.6): fac = True; break
        rows.append((kw * 0.5, a * 0.5, b * 0.5, w, fac) if w >= float(opt.get('minw', 8)) else None)
    ok = np.array([r is not None for r in rows])
    # plus longue suite (trous ≤ 10 m comblés)
    okf = ok.copy(); last = -100
    for k in range(len(ok)):
        if ok[k]:
            if 0 < k - last <= 10: okf[last:k] = True
            last = k
    runs, k = [], 0
    while k < len(okf):
        if okf[k]:
            j = k
            while j < len(okf) and okf[j]: j += 1
            runs.append((j - k, k, j)); k = j
        else: k += 1
    if not runs: continue
    L, ka, kb = max(runs)
    if best is None or L > best[0]: best = (L, ka, kb, sg, rows)
if best is None: print(c, 'aucune bande trouvée'); sys.exit(1)
L, ka, kb, sg, rows = best
print(c, 'côté', sg, 'zone', stations[ka], '→', stations[kb - 1], L, 'm')
idx = np.arange(ka, kb)
A = np.array([rows[k][1] if rows[k] else np.nan for k in idx]); B = np.array([rows[k][2] if rows[k] else np.nan for k in idx])
FAC = np.array([bool(rows[k][4]) if rows[k] else False for k in idx])
for arr in (A, B):
    m = np.isnan(arr); arr[m] = np.interp(np.flatnonzero(m), np.flatnonzero(~m), arr[~m])
A = median_filter(A, 31, mode='nearest'); B = median_filter(B, 31, mode='nearest')
if 'maxw' in opt: B = np.minimum(B, A + float(opt['maxw']))   # sols des garages pris pour la voie : largeur bornée
# voie rapide : 3,2 m du muret, la voie de travail (+2,7 m) garde 1,6 m avant la façade
# les cases au plus près de la façade (garages réels) : voie de travail à fgap m de la façade
fg = float(opt.get('fgap', 1.2))
fast = np.maximum(B - 2.7 - fg, A + 2.2) if opt.get('wallside') is None else np.minimum(A + 3.2, B - 2.7 - 1.6)
fast = np.maximum(fast, A + 2.2)
print('largeur bande médiane', float(np.median(B - A)), 'm')
fast = gaussian_filter1d(fast, 8, mode='nearest')
trim = int(opt.get('trim', 12))
zi = [stations[k] for k in idx][trim:-trim]; fast = fast[trim:-trim]; FAC = FAC[trim:-trim]; A = A[trim:-trim]; B = B[trim:-trim]
zx, zz = zip(*[at(i, sg * f) for i, f in zip(zi, fast)])
zx, zz = np.array(zx), np.array(zz)
# entrée / sortie : plus court chemin sur l'asphalte (piste comprise), loin des murs
dt = distance_transform_edt(~binary_dilation(wallm, iterations=1)) * 0.5
cost = np.where(pave | ground & (gm >= 0) & np.isin(gm, list(asph)), 1.0 + 6.0 * np.exp(-np.maximum(0, dt - 1.2) / 0.8), np.inf)
cost[~np.isfinite(cost)] = 1e6; cost[dt < 1.2] = float(opt.get('wallpen', 1e6))
if _bad: cost[np.isin(gm, list(_bad))] = 1e6   # pas de raccourci par l'herbe (îlot entre la piste et l'entrée des stands)
if 'maxd' in opt:   # couloir borné : |d| ≤ maxd (grille physique ±45 m) — interdit les détours derrière les bâtiments
    md = float(opt['maxd']); YY, XX = np.mgrid[0:Hh, 0:Ww]; PX = x0 + (XX.ravel() + .5) * 0.5; PZ = z0 + (YY.ravel() + .5) * 0.5
    _, nn = cKDTree(np.c_[cx, cz]).query(np.c_[PX, PZ]); DD = np.abs((PX - cx[nn]) * (-tz[nn]) + (PZ - cz[nn]) * tx[nn]).reshape(Hh, Ww)
    cost[DD > md] = 1e6; del PX, PZ, nn
def route(i_from, d_from, xg, zg):
    s = cell(*at(i_from, d_from)); g = cell(xg, zg)
    mcp = MCP_Geometric(cost); mcp.find_costs([s], [g]); p = np.array(mcp.traceback(g))
    return x0 + (p[:, 1] + .5) * 0.5, z0 + (p[:, 0] + .5) * 0.5, mcp
L_in, L_out = int(opt.get('lin', 260)), int(opt.get('lout', 260))
ie = (zi[0] - L_in) % N; ix_ = (zi[-1] + L_out) % N
e_in = (wr[ie] if sg > 0 else wl[ie]) - 1.4; e_out = (wr[ix_] if sg > 0 else wl[ix_]) - 1.4
ax_, az_, _ = route(ie, sg * e_in, zx[0], zz[0])
def blend(i_a, d_a, i_b, d_b):
    # voie d'entrée / de sortie lisse : d interpolé (smoothstep) le long des stations — plus de virage à 90° au travers du dégagement
    m = (i_b - i_a) % N; st = [(i_a + k) % N for k in range(m + 1)]; u = np.linspace(0, 1, m + 1); w = u * u * (3 - 2 * u)
    dd_ = d_a + (d_b - d_a) * w; P_ = np.array([at(i, q) for i, q in zip(st, dd_)])
    hit = sum(1 for x, z in P_ if (lambda q: 0 <= q[0] < Hh and 0 <= q[1] < Ww and dt[q] < 0.9)(cell(x, z)))
    return P_[:, 0], P_[:, 1], hit
if opt.get("dbg"): print("dbg ie", ie, "ix", ix_, "zi", zi[0], zi[-1], "ax0", ax_[0], az_[0], "zx0", zx[0], zz[0], "c_ie", cx[ie], cz[ie])
bx_, bz_, _ = route(zi[-1], sg * fast[-1], *at(ix_, sg * e_out))
if opt.get('blend') in ('1', 'in', 'both'):
    bx1, bz1, h1 = blend(ie, sg * e_in, zi[0], sg * fast[0]); print(c, 'entrée lissée · cellules de mur traversées', h1); ax_, az_ = bx1, bz1
if opt.get('blend') in ('1', 'out', 'both'):
    bx2, bz2, h2 = blend(zi[-1], sg * fast[-1], ix_, sg * e_out); print(c, 'sortie lissée · cellules de mur traversées', h2); bx_, bz_ = bx2, bz2
kd = cKDTree(np.c_[cx, cz])
def sd(x, z):
    _, ii = kd.query(np.c_[x, z]); dd = (x - cx[ii]) * (-tz[ii]) + (z - cz[ii]) * tx[ii]; return ii, dd
# on garde du chemin d'entrée la partie qui quitte la piste (dernier point encore sur la chaussée, à 1,5 m du bord)
def offtrack(x, z):
    ii, dd = sd(x, z); e = np.where(sg > 0, wr[ii], wl[ii])
    if 'edge' in opt: e = np.minimum(e, float(opt['edge']))
    return sg * dd > e - 1.6
ia = np.flatnonzero(~offtrack(ax_, az_)); ia = ia[-1] if len(ia) else 0
ib = np.flatnonzero(~offtrack(bx_, bz_)); ib = ib[0] if len(ib) else len(bx_) - 1
X = np.r_[ax_[ia:], zx[1:-1], bx_[:ib + 1]]; Z = np.r_[az_[ia:], zz[1:-1], bz_[:ib + 1]]
# lissage + rééchantillonnage tous les 2 m
seg = np.hypot(np.diff(X), np.diff(Z)); cum = np.r_[0, np.cumsum(seg)]; keep = np.r_[True, seg > 1e-6]; X, Z, cum = X[keep], Z[keep], cum[keep]
L = cum[-1]; u = np.arange(0, L, 2.0); X = np.interp(u, cum, X); Z = np.interp(u, cum, Z)
Xs = gaussian_filter1d(X, float(opt.get('sm', 2.5)), mode='nearest'); Zs = gaussian_filter1d(Z, float(opt.get('sm', 2.5)), mode='nearest')
Xs[:2], Zs[:2], Xs[-2:], Zs[-2:] = X[:2], Z[:2], X[-2:], Z[-2:]
if opt.get('keep') == '1':
    # RÉPARATION : chemin existant (tracé d'entrée/sortie validé) conservé, rééchantillonné tous les 2 m ; cases, surface et barrières refaites
    P0 = json.load(open(f'/workspace/f1-game/rbr9/site/{tdir}/pitlane.json')); X0, Z0 = np.array(P0['x'], float), np.array(P0['z'], float)
    c0 = np.r_[0, np.cumsum(np.hypot(np.diff(X0), np.diff(Z0)))]; u = np.arange(0, c0[-1], 2.0); Xs = np.interp(u, c0, X0); Zs = np.interp(u, c0, Z0); L = c0[-1]
ii, dd = sd(Xs, Zs)
# contrôle : distance aux murs le long du chemin (voie rapide)
jj = [cell(x, z) for x, z in zip(Xs, Zs)]; dw = np.array([dt[q] if 0 <= q[0] < Hh and 0 <= q[1] < Ww else 0 for q in jj])
print(c, 'chemin', len(Xs), 'pts', round(float(L)), 'm · distance mini aux murs', round(float(dw.min()), 2), 'm · |d| max', round(float(np.abs(dd).max()), 1))
cumS = np.r_[0, np.cumsum(np.hypot(np.diff(Xs), np.diff(Zs)))]
# cases : réparties devant la façade (zone centrale), 10 équipes dans l'ordre des garages
zcum = np.interp(np.arange(len(zx)), np.arange(len(zx)), np.r_[0, np.cumsum(np.hypot(np.diff(zx), np.diff(zz)))])
p0 = cKDTree(np.c_[Xs, Zs]).query([zx[0], zz[0]])[1]; off0 = cumS[p0]
fk = np.flatnonzero(FAC); fa, fb = (fk[0], fk[-1]) if len(fk) > 20 else (0, len(zx) - 1)
la, lb = zcum[fa] + off0, zcum[fb] + off0
GO = ['mercedes', 'ferrari', 'redbull', 'mclaren', 'renault', 'alphatauri', 'racingpoint', 'alfaromeo', 'haas', 'williams']
sp = min(14.0, (lb - la - 30) / 10); mid_ = (la + lb) / 2
order = GO[::-1] if opt.get('rev') == '1' else GO
boxes = {t: round(float(mid_ + (k - 4.5) * sp), 1) for k, t in enumerate(order)}
if opt.get('keep') == '1':
    # façade le long du chemin conservé : côté garages (à l'opposé du centre de piste), mur / toit entre +3,8 et +10 m
    ux0 = np.gradient(Xs); uz0 = np.gradient(Zs); ul0 = np.hypot(ux0, uz0) + 1e-9; ux0 /= ul0; uz0 /= ul0; F2 = np.zeros(len(Xs), bool); FD = np.full(len(Xs), np.nan)
    for k in range(len(Xs)):
        i0 = ii[k]; nx_, nz_ = -uz0[k], ux0[k]
        if (Xs[k] - cx[i0]) * nx_ + (Zs[k] - cz[i0]) * nz_ < 0: nx_, nz_ = -nx_, -nz_
        if abs(dd[k]) < (wr[i0] if dd[k] > 0 else wl[i0]) + 4: continue
        for q in np.arange(3.8, 10.01, 0.5):
            jz, jx = cell(Xs[k] + nx_ * q, Zs[k] + nz_ * q)
            if 0 <= jz < Hh and 0 <= jx < Ww and (wallm[jz, jx] or gm[jz, jx] < 0 or gh[jz, jx] > href[jz, jx] + 1.6): F2[k] = True; FD[k] = q; break
    runs, k = [], 0
    while k < len(F2):
        if F2[k]:
            j = k
            while j < len(F2) and (F2[j] or (j + 3 < len(F2) and F2[j + 1:j + 4].any())): j += 1
            runs.append((j - k, k, j)); k = j
        else: k += 1
    if runs:
        _, ka2, kb2 = max(runs); la, lb = cumS[ka2], cumS[min(kb2, len(cumS) - 1)]
        sp = min(14.0, (lb - la - 20) / 10); mid_ = (la + lb) / 2
        boxes = {t: round(float(mid_ + (k - 4.5) * sp), 1) for k, t in enumerate(order)}
        print(c, 'façade (chemin conservé) profondeur médiane', round(float(np.nanmedian(FD)), 1), 'm')
print(c, 'façade', round(float(la)), '→', round(float(lb)), 'm, pas', round(float(sp), 1), 'm')
os.makedirs(OUT, exist_ok=True)
out = dict(note='voie des stands générée (circuits-fix) depuis la géométrie des tuiles : bande entre muret et façade, entrée/sortie par plus court chemin sur l\'asphalte', side=sg,
           x=[round(float(v), 2) for v in Xs], z=[round(float(v), 2) for v in Zs], s=[int(round(i * ds)) for i in ii], d=[round(float(v), 2) for v in dd], length=float(cumS[-1]), boxes=boxes, **({} if opt.get('keep') == '1' else dict(limit=[int(round(((zi[0] - 25) % N) * ds)), int(round(((zi[-1] + 10) % N) * ds))])))
json.dump(out, open(OUT + '/pitlane.json', 'w'))
# surface : couloir de la voie (−2,6 … +5,4 m côté garages) → asphalte, hauteur du modèle
g = np.fromfile(f'/workspace/f1-game/rbr9/site/{tdir}/surface.bin', dtype='<u2').copy(); G = g[:N * ND].reshape(N, ND)
fixed = 0; miss = 0
ux = np.gradient(Xs); uz = np.gradient(Zs); ul = np.hypot(ux, uz) + 1e-9; ux /= ul; uz /= ul
# hauteur LISSE du couloir (anti-rebonds) : par point du chemin, plan h = hk + gk·o ajusté (robuste : objets bas, marquages,
# bordures écartés) sur le sol du modèle, puis lissé le long du chemin (σ ≈ 8 m) — plus de marches entre cellules
HK = np.full(len(Xs), np.nan); GK = np.zeros(len(Xs))
for k in range(len(Xs)):
    i0 = ii[k]; nx_, nz_ = -uz[k], ux[k]
    if (Xs[k] - cx[i0]) * nx_ + (Zs[k] - cz[i0]) * nz_ < 0: nx_, nz_ = -nx_, -nz_
    oo, hh = [], []
    for o in np.arange(-2.5, 5.5, 0.5):
        jz, jx = cell(Xs[k] + nx_ * o, Zs[k] + nz_ * o)
        if 0 <= jz < Hh and 0 <= jx < Ww and gm[jz, jx] >= 0 and abs(gh[jz, jx] - href[jz, jx]) < float(opt.get('hwin', 1.6)): oo.append(o); hh.append(gh[jz, jx])
    if len(hh) < 4: continue
    oo, hh = np.array(oo), np.array(hh); m = np.abs(hh - np.median(hh)) < 0.08
    if m.sum() < 3: m[:] = True
    if np.ptp(oo[m]) > 1.5: GK[k], HK[k] = np.polyfit(oo[m], hh[m], 1)
    else: HK[k] = np.median(hh[m])
okk = ~np.isnan(HK); HK = np.interp(np.arange(len(HK)), np.flatnonzero(okk), HK[okk])
GK = np.clip(GK, -0.04, 0.04)
HK = gaussian_filter1d(HK, 4, mode='nearest'); GK = gaussian_filter1d(GK, 6, mode='nearest')
SK = np.gradient(HK) / np.maximum(1e-3, np.gradient(np.r_[0, np.cumsum(np.hypot(np.diff(Xs), np.diff(Zs)))]))
# cellules de la grille (i, j) → position monde exacte (centre_i + R_i·d_j), puis point du chemin le plus proche :
# écart latéral o (vers les garages) et longitudinal a → hauteur du plan lissé. Plus de collisions d'écriture entre points.
GS = np.zeros(len(Xs)); 
for k in range(len(Xs)):
    i0 = ii[k]; nx_, nz_ = -uz[k], ux[k]
    GS[k] = 1.0 if (Xs[k] - cx[i0]) * nx_ + (Zs[k] - cz[i0]) * nz_ >= 0 else -1.0
cand = set()
for k in range(len(Xs)):
    i0 = ii[k]; j0 = int(round((dd[k] - D0) / DS))
    for di in range(-12, 13):
        for dj in range(-26, 27): 
            j = j0 + dj
            if 0 <= j < ND: cand.add(((i0 + di) % N, j))
cand = np.array(sorted(cand)); ci, cj = cand[:, 0], cand[:, 1]
wx = cx[ci] - tz[ci] * (D0 + cj * DS); wz = cz[ci] + tx[ci] * (D0 + cj * DS)
ptree = cKDTree(np.c_[Xs, Zs]); _, kk = ptree.query(np.c_[wx, wz])
rx_, rz_ = wx - Xs[kk], wz - Zs[kk]
a_ = rx_ * ux[kk] + rz_ * uz[kk]; o_ = (rx_ * -uz[kk] + rz_ * ux[kk]) * GS[kk]
sel = (o_ >= -2.6) & (o_ <= 5.4) & (np.abs(a_) <= 2.5)
for q in np.flatnonzero(sel):
    i, j, k = ci[q], cj[q], kk[q]
    dd_ = D0 + j * DS
    ed_ = (wr[i] if dd_ > 0 else wl[i])
    if T[i, j] in (1, 2, 3) and abs(dd_) < ed_ + 0.5: continue   # piste : inchangée
    if T[i, j] not in (0, 7) and abs(dd_) < ed_ + 3.5: continue   # dégagements / vibreurs au bord de la piste : inchangés (trajectoires des pilotes)
    h = HK[k] + SK[k] * a_[q] + GK[k] * o_[q] - cy[i]
    if 'keeph' in opt and T[i, j] != 0 and abs(dd_) < ed_ + float(opt['keeph']):
        # près de la piste (raccords entrée / sortie, < keeph m du bord) : sol déjà recalé sur la géométrie visible (surfrebuild),
        # on garde sa hauteur, seul le type devient asphalte
        # (le plan lissé du couloir faisait une lèvre de 4–8 cm là où la voie rejoint la piste, ex. sortie du RBR)
        G[i, j] = (int(G[i, j]) & ~7) | 1; fixed += 1; continue
    G[i, j] = (int(round(h / 0.01)) + 4096) << 3 | 1; fixed += 1
g[:N * ND] = G.ravel(); g.tofile(OUT + '/surface.bin')
print(c, 'surface : cellules restaurées', fixed, 'hors grille', miss)
# barrières : segments à moins de 1,9 m de la voie rapide ou de la voie de travail neutralisés (portes d'entrée / sortie, objets dans la voie)
bp = f'/workspace/f1-game/rbr9/site/{tdir}/barriers.bin'
if os.path.exists(bp):
    buf = bytearray(open(bp, 'rb').read()); nb = int.from_bytes(buf[0:4], 'little')
    S = np.frombuffer(buf, np.float32, nb * 4, 28).reshape(nb, 4).copy()
    wx = np.r_[Xs, Xs + 0]; wz = np.r_[Zs, Zs + 0]
    nxs = -uz; nzs = ux; flip = ((Xs - cx[ii]) * nxs + (Zs - cz[ii]) * nzs) < 0; nxs[flip] *= -1; nzs[flip] *= -1
    pts = np.c_[np.r_[Xs, Xs + nxs * 2.7], np.r_[Zs, Zs + nzs * 2.7]]
    # points intermédiaires (pas de 0,5 m)
    dense = []
    for P in (np.c_[Xs, Zs], np.c_[Xs + nxs * 2.7, Zs + nzs * 2.7]):
        for k in range(len(P) - 1):
            for t in np.linspace(0, 1, 5, endpoint=False): dense.append(P[k] + (P[k + 1] - P[k]) * t)
    tr = cKDTree(np.array(dense)); kill = 0
    for k in range(nb):
        a, b = S[k, :2], S[k, 2:]
        qs = [a + (b - a) * t for t in np.linspace(0, 1, 6)]
        if min(tr.query(qs)[0]) < 1.9: S[k] = 1e7; kill += 1
    buf[28:28 + nb * 16] = S.astype(np.float32).tobytes(); open(OUT + '/barriers.bin', 'wb').write(buf)
    print(c, 'barrières neutralisées', kill, '/', nb)
