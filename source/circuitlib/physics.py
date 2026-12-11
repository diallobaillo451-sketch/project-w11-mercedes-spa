# -*- coding: utf-8 -*-
"""Physique d'un circuit : surface.json / surface.bin / grassmask.bin au format du jeu (voir source/game/src/track/surface.ts).

Même chaîne que source/sepang/build_physics.py et source/marina/marina_physics.py, mais la ligne centrale vient de l'appelant
(squelette d'une surcouche, ou routage par points de passage : voir centerline.py) et les tables sont celles du circuit :

  T.GROUND     {matériau: type}   surfaces horizontales roulables (types : 0 vide · 1 asphalte · 2 vibreur · 3 tapis · 4 herbe · 5 gravier · 6 eau · 7 mur)
  T.WALL       (matériaux, …)     surfaces verticales d'au moins 0,3 m : murs, rails, pneus, grillages, bâtiments
  T.ROAD_MASK  (matériaux, …)     emprise de la piste (largeur de roulage de part et d'autre de la ligne centrale)
  T.TYPE_NAMES
  facultatifs : T.WIDTH_MAX (demi-largeur max, 14 m) · T.SPLIT_BY_WALLS (retire les murs de l'emprise : sépare la voie des stands de la piste)

Grille : une section tous les ~1 m, 361 cellules de 0,25 m (D0 = −45 m), 16 bits par cellule = ((hauteur relative en cm + 4096) << 3) | type.
"""
import json, os, struct, time
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d, median_filter, minimum_filter1d

from glbio import paint_mask, tangents, resample_closed

ND = 361; D0 = -45.0; DSTEP = 0.25; JC = 180
GM_C0 = 116; GM_W = 130          # herbe 3D : colonnes −16 m … +16 m


def zbuffer(TRI, TM, x0, z0, W, H, S):
    """hauteur max et matériau du dessus pour chaque pixel (triangles tournés vers le haut)"""
    ZB = np.full((H, W), -1e9, np.float32)
    MB = np.zeros((H, W), np.uint8)
    X = (TRI[:, :, 0] - x0) / S; Z = (TRI[:, :, 2] - z0) / S; Y = TRI[:, :, 1]
    ax = np.floor(X.min(1) - 0.5).astype(int); bx = np.ceil(X.max(1) - 0.5).astype(int)
    az = np.floor(Z.min(1) - 0.5).astype(int); bz = np.ceil(Z.max(1) - 0.5).astype(int)
    for k in range(len(TRI)):
        a, b = max(ax[k], 0), min(bx[k], W - 1); c, d = max(az[k], 0), min(bz[k], H - 1)
        if a > b or c > d:
            continue
        gx = (np.arange(a, b + 1) + 0.5)[None, :]; gz = (np.arange(c, d + 1) + 0.5)[:, None]
        px, pz = X[k, 0], Z[k, 0]
        v0x, v0z = X[k, 1] - px, Z[k, 1] - pz; v1x, v1z = X[k, 2] - px, Z[k, 2] - pz
        den = v0x * v1z - v1x * v0z
        if abs(den) < 1e-9:
            continue
        u = ((gx - px) * v1z - v1x * (gz - pz)) / den
        v = (v0x * (gz - pz) - (gx - px) * v0z) / den
        ins = (u >= -1e-4) & (v >= -1e-4) & (u + v <= 1 + 1e-4)
        if not ins.any():
            continue
        y = Y[k, 0] + u * (Y[k, 1] - Y[k, 0]) + v * (Y[k, 2] - Y[k, 0])
        sub = ZB[c:d + 1, a:b + 1]
        better = ins & (y > sub)
        sub[better] = y[better]
        MB[c:d + 1, a:b + 1][better] = TM[k]
    return ZB, MB


def wall_raster(tris_list, x0, z0, W, H, S):
    img = np.zeros((H, W), np.uint8)
    SH = 4
    for tris in tris_list:
        for k in range(len(tris)):
            pts = np.stack([(tris[k, :, 0] - x0) / S, (tris[k, :, 2] - z0) / S], 1)
            cv2.polylines(img, [(pts * (1 << SH)).astype(np.int32)], True, 255, 1, cv2.LINE_8, shift=SH)
    return cv2.dilate(img, np.ones((3, 3), np.uint8))


def fill_rows(vals, valid, interp):
    """remplit les trous de chaque ligne (axe latéral) : interpolation linéaire (hauteurs) ou plus proche valide (types)"""
    n, nd = vals.shape
    out = vals.copy()
    ar = np.arange(nd)
    for i in np.where(~valid.all(1))[0]:
        v = valid[i]
        if not v.any():
            out[i] = np.nan if interp else 0
            continue
        idx = ar[v]
        if interp:
            out[i] = np.interp(ar, idx, vals[i, v])
        else:
            pos = np.searchsorted(idx, ar)
            lo = idx[np.clip(pos - 1, 0, len(idx) - 1)]; hi = idx[np.clip(pos, 0, len(idx) - 1)]
            near = np.where(np.abs(ar - lo) <= np.abs(hi - ar), lo, hi)
            out[i] = vals[i, near]
    return out


def first_run(flags, run=3):
    """premier indice (par ligne) où `run` valeurs vraies consécutives commencent ; −1 si aucun"""
    n = flags.shape[1]
    f = flags[:, :n - run + 1].copy()
    for k in range(1, run):
        f &= flags[:, k:n - run + 1 + k]
    has = f.any(1)
    idx = np.argmax(f, axis=1)
    return np.where(has, idx, -1)


def recenter(C, RM, x0, z0, S, wmax=13.0, iters=3, max_shift=3.5, sigma=12.0, log=print):
    """recentre la ligne centrale sur la largeur réelle de la piste (emprise RM) : le squelette d'une surcouche de gomme suit la trajectoire usée, pas le milieu.
    Décalage latéral (wr − wl)/2 mesuré là où les deux côtés sont fiables (< wmax), lissé le long de la piste ; la section 0 (ligne de départ) reste la section 0."""
    H, W = RM.shape
    dj = D0 + DSTEP * np.arange(ND)
    L = None
    for it in range(iters):
        N = len(C); Tg = tangents(C); R = np.stack([-Tg[:, 1], Tg[:, 0]], 1)
        P = C[:, None, :] + dj[None, :, None] * R[:, None, :]
        px = np.clip(np.floor((P[..., 0] - x0) / S).astype(int), 0, W - 1); pz = np.clip(np.floor((P[..., 1] - z0) / S).astype(int), 0, H - 1)
        outside = RM[pz, px] == 0
        fr = first_run(outside[:, JC:], 4); fl = first_run(outside[:, :JC + 1][:, ::-1], 4)
        wr = np.where(fr >= 0, fr * DSTEP, 99.0); wl = np.where(fl >= 0, fl * DSTEP, 99.0)
        ok = (wr < wmax) & (wl < wmax) & (wr > 1.0) & (wl > 1.0)
        shift = np.clip(np.where(ok, (wr - wl) / 2, 0.0), -max_shift, max_shift)
        w = ok.astype(float)
        num = gaussian_filter1d(shift * w, sigma, mode='wrap'); den = gaussian_filter1d(w, sigma, mode='wrap')
        sh = np.where(den > 0.05, num / np.maximum(den, 1e-6), 0.0)
        before = float(np.abs(wr - wl)[ok].mean() / 2) if ok.any() else 0.0
        start = C[0].copy()
        C2 = C + sh[:, None] * R
        C2, L = resample_closed(np.stack([gaussian_filter1d(C2[:, 0], 1.5, mode='wrap'), gaussian_filter1d(C2[:, 1], 1.5, mode='wrap')], 1), 1.0)
        k = int(np.argmin(np.hypot(*(C2 - start).T)))
        C = np.roll(C2, -k, axis=0)
        log('recentrage %d : décalage moyen |wr−wl|/2 = %.2f m (%d%% des sections fiables), longueur %.1f m' % (it + 1, before, 100 * ok.mean(), L))
    return C, L


def _up(tm, m, nymin):
    tris, ny, _ar = tm[m]
    return tris, ny > nymin


def build_physics(tm, C, L, T, trackdir, origin_hint=None, log=print, analyze=False):
    """tm : {matériau: (triangles Nx3x3 monde, normale_y, aire)} ; C : ligne centrale fermée (N×2, repère GLB), démarrant à la ligne de départ.
    Écrit surface.json / surface.bin / grassmask.bin dans trackdir ; renvoie un dict pour la voie des stands et les extras."""
    t0 = time.time()
    N = len(C); ds = L / N
    Tg = tangents(C)
    Rv = np.stack([-Tg[:, 1], Tg[:, 0]], 1)                      # vecteur « droite » (X, Z), comme surface.ts
    dj = D0 + DSTEP * np.arange(ND)
    wmax = getattr(T, 'WIDTH_MAX', 14.0)

    # 1. rasters : hauteur + matériau du sol, murs, emprise de piste
    S = 0.25
    x0 = np.floor(C[:, 0].min() / 10) * 10 - 60; z0 = np.floor(C[:, 1].min() / 10) * 10 - 60
    x1 = np.ceil(C[:, 0].max() / 10) * 10 + 60; z1 = np.ceil(C[:, 1].max() / 10) * 10 + 60
    W = int((x1 - x0) / S); H = int((z1 - z0) / S)
    inside = lambda tris: (tris[:, :, 0].max(1) > x0) & (tris[:, :, 0].min(1) < x1) & (tris[:, :, 2].max(1) > z0) & (tris[:, :, 2].min(1) < z1)
    # sol principal : le dessus de tout ce qui est roulable ; sol secondaire (T.GROUND_LOW : béton des passerelles, dalles de paddock) : utilisé SEULEMENT là où
    # il n'y a pas de sol principal, sinon le tablier d'une passerelle au-dessus de la piste serait pris pour le sol
    low = set(getattr(T, 'GROUND_LOW', ()))
    def collect(sel):
        TRI = []; TMAT = []
        for m in T.GROUND:
            if m not in tm or (m in low) != sel:
                continue
            tris, ny, _ar = tm[m]
            ok = (ny > 0.2) & inside(tris)
            TRI.append(tris[ok]); TMAT.append(np.full(ok.sum(), m, np.uint8))
        return (np.concatenate(TRI), np.concatenate(TMAT)) if TRI else (np.zeros((0, 3, 3)), np.zeros(0, np.uint8))
    TRI, TMAT = collect(False)
    log('z-buffer %dx%d px, %d triangles de sol…' % (W, H, len(TRI)))
    ZB, MB = zbuffer(TRI, TMAT, x0, z0, W, H, S)
    if low:
        TRI2, TMAT2 = collect(True)
        if len(TRI2):
            ZB2, MB2 = zbuffer(TRI2, TMAT2, x0, z0, W, H, S)
            fill = (ZB < -1e8) & (ZB2 > -1e8)
            ZB[fill] = ZB2[fill]; MB[fill] = MB2[fill]
            del ZB2, MB2
    log('z-buffer fait (%.1fs)' % (time.time() - t0))
    walls_by_mat = {}
    for m in T.WALL:
        if m not in tm:
            continue
        tris, ny, _ar = tm[m]
        hh = tris[:, :, 1].max(1) - tris[:, :, 1].min(1)
        ok = (np.abs(ny) < 0.5) & (hh >= getattr(T, 'WALL_MIN_H', 0.3)) & inside(tris)
        walls_by_mat[m] = tris[ok]
    # seules les surfaces POSÉES AU SOL sont des murs : poutres de pont, passerelles et dessous de tribunes (base à plus de CLEARANCE m au-dessus du sol) n'en sont pas
    clr = getattr(T, 'WALL_CLEARANCE', 1.5)
    for m in list(walls_by_mat):
        tris = walls_by_mat[m]
        if not len(tris):
            continue
        c = tris.mean(1)
        qx = np.clip(np.floor((c[:, 0] - x0) / S).astype(int), 0, W - 1); qz = np.clip(np.floor((c[:, 2] - z0) / S).astype(int), 0, H - 1)
        gh = ZB[qz, qx]
        base = tris[:, :, 1].min(1); top = tris[:, :, 1].max(1)
        keep = (gh < -1e8) | ((base - gh < clr) & (top - gh > 0.25))
        walls_by_mat[m] = tris[keep]
    WR = wall_raster(list(walls_by_mat.values()), x0, z0, W, H, S)
    log('murs : %d triangles verticaux (%.1fs)' % (sum(len(t) for t in walls_by_mat.values()), time.time() - t0))
    rm_tris = [tm[m][0][tm[m][1] > 0.5] for m in T.ROAD_MASK if m in tm]
    rm_tris = [t[inside(t)] for t in rm_tris]
    RM = paint_mask(np.concatenate([t for t in rm_tris if len(t)]), x0, z0, W, H, S)
    if getattr(T, 'SPLIT_BY_WALLS', False):
        RM[WR > 0] = 0                                         # un mur sépare la piste de la voie des stands : pas d'emprise sous le muret
    del TRI, TMAT
    if getattr(T, 'RECENTER', False):
        C, L = recenter(C, RM, x0, z0, S, wmax=wmax, log=log)
        N = len(C); ds = L / N
        Tg = tangents(C); Rv = np.stack([-Tg[:, 1], Tg[:, 0]], 1)

    # 2. sections transversales
    P = C[:, None, :] + dj[None, :, None] * Rv[:, None, :]
    px = np.clip(np.floor((P[..., 0] - x0) / S).astype(int), 0, W - 1)
    pz = np.clip(np.floor((P[..., 1] - z0) / S).astype(int), 0, H - 1)
    h = ZB[pz, px].astype(np.float64)
    mats = MB[pz, px]
    valid = h > -1e8
    lut = np.zeros(256, np.uint8)
    for m, t in T.GROUND.items():
        lut[m] = t
    typ = lut[mats].astype(np.int16)
    h[~valid] = np.nan
    h = fill_rows(h, valid, True)
    typ = fill_rows(typ.astype(float), valid, False).astype(np.int16)
    bad = np.isnan(h).any(1)
    for i in np.where(bad)[0]:
        h[i] = h[i - 1]; typ[i] = typ[i - 1]

    # 3. largeur de la piste (emprise de la piste peinte), de part et d'autre de la ligne centrale
    outside = RM[pz, px] == 0
    fr = first_run(outside[:, JC:], 4); fl = first_run(outside[:, :JC + 1][:, ::-1], 4)
    wr = np.where(fr >= 0, fr * DSTEP, 7.5); wl = np.where(fl >= 0, fl * DSTEP, 7.5)
    wr = np.clip(wr, 2.0, wmax); wl = np.clip(wl, 2.0, wmax)
    wr = gaussian_filter1d(median_filter(wr, 7, mode='wrap'), 2.0, mode='wrap')
    wl = gaussian_filter1d(median_filter(wl, 7, mode='wrap'), 2.0, mode='wrap')

    # 4. murs : première surface verticale (raster de murs) ou saut de hauteur brutal, au-delà du bord de piste
    wallhit = WR[pz, px] > 0
    jump = np.zeros_like(wallhit)
    dh = np.abs(np.diff(h, axis=1))
    jump[:, 1:] = dh > getattr(T, 'JUMP', 0.9)
    hit = wallhit | jump

    def first_wall(side, hitm):
        out = np.full(N, 44.0)
        for i in range(N):
            edge = (wr[i] if side > 0 else wl[i]) + 0.6
            k0 = int(round(edge / DSTEP))
            seg = hitm[i, JC + k0:] if side > 0 else hitm[i, :JC - k0 + 1][::-1]
            idx = np.nonzero(seg)[0]
            if len(idx):
                out[i] = min(44.0, (k0 + idx[0]) * DSTEP)
        return out
    wallR = first_wall(+1, hit); wallL = first_wall(-1, hit)
    if analyze:   # quel matériau forme le premier mur ? (couverture par matériau, en % des stations, par côté)
        rep = {}
        for m, tris in walls_by_mat.items():
            if not len(tris):
                continue
            wm = wall_raster([tris], x0, z0, W, H, S)[pz, px] > 0
            for nm, side, wv in (('R', +1, wallR), ('L', -1, wallL)):
                hm = first_wall(side, wm)
                rep.setdefault(m, {})[nm] = float(np.mean(np.abs(hm - wv) < 0.6))
        log('couverture du premier mur par matériau (R, L) : ' + ' · '.join('%d: %.0f/%.0f%%' % (m, 100 * v['R'], 100 * v['L']) for m, v in sorted(rep.items(), key=lambda kv: -kv[1]['R'] - kv[1]['L'])))
        jr = []
        for side, wv in ((+1, wallR), (-1, wallL)):
            jr.append(float(np.mean(np.abs(first_wall(side, jump) - wv) < 0.6)))
        log('part des murs dus à un saut de hauteur : R %.0f%% L %.0f%%' % (100 * jr[0], 100 * jr[1]))
    # trous du raster de murs (jonctions de faces) : le plus proche mur des 5 stations voisines gagne → pas de brèche de quelques mètres
    wallR = minimum_filter1d(wallR, 5, mode='wrap'); wallL = minimum_filter1d(wallL, 5, mode='wrap')
    wallR = gaussian_filter1d(median_filter(wallR, 5, mode='wrap'), 1.0, mode='wrap')
    wallL = gaussian_filter1d(median_filter(wallL, 5, mode='wrap'), 1.0, mode='wrap')
    wallR = np.maximum(wallR, wr + 0.6); wallL = np.maximum(wallL, wl + 0.6)
    gtyp = typ.copy()                                         # type du sol avant la pose des murs (la voie des stands en a besoin)
    # la case « mur » démarre WALL_PAD avant le mur réel : quand le mur longe la ligne blanche (Montréal), la largeur de roulage vue par la ligne de course
    # (surface.ts : wlR / wrR) laisse ainsi une marge de sécurité ; les barrières réelles (barriers.bin) restent à leur vraie place
    pad = getattr(T, 'WALL_PAD', 0.45)
    for i in range(N):
        kr = JC + int(round(max(wallR[i] - pad, wr[i] + 0.15) / DSTEP)); kl = JC - int(round(max(wallL[i] - pad, wl[i] + 0.15) / DSTEP))
        typ[i, kr:] = 7; typ[i, :kl + 1] = 7
    typ[:, 0] = 7; typ[:, -1] = 7

    # 5. hauteurs relatives au centre (cm), lissage le long de la piste
    cy = gaussian_filter1d(h[:, JC], 2.0, mode='wrap')
    rel = gaussian_filter1d(h - cy[:, None], 1.2, axis=0, mode='wrap')
    rel_cm = np.clip(np.rint(rel * 100), -4096, 4095).astype(np.int32)
    grid = (((rel_cm + 4096) << 3) | typ.astype(np.int32)).astype(np.uint16)

    # 6. origine du monde = ligne de départ (X, Z) et hauteur de la ligne de départ
    ox, oy, oz = C[0, 0], cy[0], C[0, 1]
    cx = C[:, 0] - ox; cz = C[:, 1] - oz; cyo = cy - oy
    os.makedirs(trackdir, exist_ok=True)
    meta = dict(N=int(N), ND=ND, D0=D0, DSTEP=DSTEP, ds=float(ds), length=float(L),
                cx=[round(float(v), 3) for v in cx], cy=[round(float(v), 3) for v in cyo], cz=[round(float(v), 3) for v in cz],
                wl=[round(float(v), 2) for v in wl], wr=[round(float(v), 2) for v in wr],
                wallL=[round(float(v), 2) for v in wallL], wallR=[round(float(v), 2) for v in wallR],
                types=T.TYPE_NAMES, origin=dict(x=float(ox), y=float(oy), z=float(oz)))
    with open(os.path.join(trackdir, 'surface.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    grid.astype('<u2').tofile(os.path.join(trackdir, 'surface.bin'))

    # 7. herbe 3D : 4 bits par cellule, colonnes GM_C0…GM_C0+GM_W
    sub = typ[:, GM_C0:GM_C0 + GM_W]
    slope = np.abs(np.gradient(rel, DSTEP, axis=1))[:, GM_C0:GM_C0 + GM_W]
    v = ((sub == 4) & (slope < 0.6)).astype(np.uint8)
    packed = (v[:, 0::2] | (v[:, 1::2] << 4)).astype(np.uint8)
    with open(os.path.join(trackdir, 'grassmask.bin'), 'wb') as f:
        f.write(struct.pack('<HH', GM_C0, GM_W)); f.write(packed.tobytes())

    # ── rapport ──
    log('surface.bin %d octets · surface.json %d octets' % (os.path.getsize(os.path.join(trackdir, 'surface.bin')), os.path.getsize(os.path.join(trackdir, 'surface.json'))))
    tcount = np.bincount(typ.ravel(), minlength=8)
    log('types (%%) : ' + ' '.join('%s=%.1f' % (T.TYPE_NAMES[k], 100 * tcount[k] / typ.size) for k in range(8)))
    log('largeur piste : gauche %.1f–%.1f (moy %.2f), droite %.1f–%.1f (moy %.2f)' % (wl.min(), wl.max(), wl.mean(), wr.min(), wr.max(), wr.mean()))
    log('murs : gauche %.1f–%.1f (méd %.1f), droite %.1f–%.1f (méd %.1f)' % (wallL.min(), wallL.max(), np.median(wallL), wallR.min(), wallR.max(), np.median(wallR)))
    log('altitude relative au départ : %.1f … %.1f m ; dénivelé local max %.1f %%' % (cyo.min(), cyo.max(), 100 * np.abs(np.diff(cy) / ds).max()))
    log('physique terminée en %.1fs' % (time.time() - t0))
    return dict(N=N, ds=ds, L=L, C=np.stack([cx, cz], 1), Cglb=C.copy(), cy=cyo, wl=wl, wr=wr, wallL=wallL, wallR=wallR,
                origin=(ox, oy, oz), grid=grid, typ=typ, gtyp=gtyp, rel_cm=rel_cm, T=Tg, walls_by_mat=walls_by_mat,
                hit=hit, mask_info=dict(mask=RM, x0=x0, z0=z0, S=S), WR=WR, raster=dict(x0=x0, z0=z0, S=S, W=W, H=H),
                rasters=dict(MB=MB, ZB=ZB, lut=lut, WR=WR, x0=x0, z0=z0, S=S))
