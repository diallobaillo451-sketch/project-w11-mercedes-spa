# -*- coding: utf-8 -*-
"""Physique de Marina Bay : surface.json / surface.bin / grassmask.bin au format du jeu (voir source/game/src/track/surface.ts).

Même chaîne que source/sepang/build_physics.py : ligne centrale fermée (squelette de la surcouche de gomme), z-buffer du sol,
raster des murs, sections transversales tous les ~1 m × 361 cellules de 0,25 m (D0 = -45 m)."""
import json, os, struct, time
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d, median_filter, minimum_filter1d
from scipy.spatial import cKDTree
from marina_core import Glb, triangles_by_material, paint_mask, zhang_suen, resample_closed, tangents
import marina_tables as T

ND = 361; D0 = -45.0; DSTEP = 0.25; JC = 180
GM_C0 = 116; GM_W = 130          # herbe 3D : colonnes -16 m … +16 m


def build_centerline(overlay_tris, S=0.5, sigma=2.5, step=1.0, ccw=True):
    """ligne centrale fermée à 1 m depuis l'emprise de la surcouche ; sens antihoraire (ccw) ou horaire en vue de dessus (X droite, Z bas)"""
    allp = overlay_tris[:, :, [0, 2]].reshape(-1, 2)
    x0 = np.floor(allp[:, 0].min() / 10) * 10 - 20; z0 = np.floor(allp[:, 1].min() / 10) * 10 - 20
    x1 = np.ceil(allp[:, 0].max() / 10) * 10 + 20; z1 = np.ceil(allp[:, 1].max() / 10) * 10 + 20
    W = int((x1 - x0) / S); H = int((z1 - z0) / S)
    ov = paint_mask(overlay_tris, x0, z0, W, H, S)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    m = cv2.morphologyEx(ov, cv2.MORPH_CLOSE, k)
    cnts, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    for i, c in enumerate(cnts):
        if hier[0][i][3] >= 0 and cv2.contourArea(c) < 1600:
            cv2.drawContours(m, [c], -1, 255, -1)
    n, lab, stats, _ = cv2.connectedComponentsWithStats((m > 0).astype(np.uint8), connectivity=8)
    big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    m = ((lab == big) * 255).astype(np.uint8)
    sk = zhang_suen(m > 0)
    ys, xs = np.nonzero(sk)
    XY = np.stack([xs, ys], 1).astype(float)
    tree = cKDTree(XY)
    n = len(XY)
    visited = np.zeros(n, bool)
    order = [0]; visited[0] = True; cur = 0; heading = None
    while True:
        cand = [j for j in tree.query_ball_point(XY[cur], r=3.0) if not visited[j]]
        if not cand:
            break
        c = XY[cand] - XY[cur]; dist = np.linalg.norm(c, axis=1) + 1e-9
        score = -dist if heading is None else (c @ heading) / dist * 2.0 - dist * 0.35
        j = cand[int(np.argmax(score))]
        for q in tree.query_ball_point(XY[j], r=1.6):
            visited[q] = True
        order.append(j)
        if len(order) >= 8:
            h = XY[order[-1]] - XY[order[-8]]; heading = h / (np.linalg.norm(h) + 1e-9)
        cur = j
    path = XY[order]
    gap = np.linalg.norm(path[-1] - path[0]) * S
    left = int((~visited).sum())
    if gap > 4.0 or left > 0.02 * n:
        raise SystemExit('ligne centrale non fermée : trou %.1f m, %d points non visités' % (gap, left))
    XZ = np.stack([x0 + (path[:, 0] + 0.5) * S, z0 + (path[:, 1] + 0.5) * S], 1)
    R, _ = resample_closed(XZ, 0.5)
    Sm = np.stack([gaussian_filter1d(R[:, 0], sigma / 0.5, mode='wrap'), gaussian_filter1d(R[:, 1], sigma / 0.5, mode='wrap')], 1)
    C, L = resample_closed(Sm, step)
    # sens de course : net < 0 = antihoraire à l'écran (X à droite, Z vers le bas)
    Tg = np.roll(C, -1, axis=0) - np.roll(C, 1, axis=0)
    th = np.unwrap(np.arctan2(Tg[:, 1], Tg[:, 0]))
    net = th[-1] - th[0]
    if (net < 0) != bool(ccw):
        C = C[::-1].copy()
    return C, L, dict(mask=m, x0=x0, z0=z0, S=S, turn_deg=float(np.degrees(abs(net))))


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


def narrow_paint_to_kerb(typ, max_w):
    """Les bandes orange du modèle (m17, type 3 « tapis ») sont les vibreurs du vrai circuit : une bande étroite (≤ max_w m en travers de la piste)
    devient un vibreur (type 2) ; les grandes plages peintes (dégagements) restent du tapis. Renvoie le nombre de bandes converties."""
    k = int(round(max_w / DSTEP)); n = 0
    for i in range(typ.shape[0]):
        row = typ[i] == 3
        if not row.any():
            continue
        d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
        for a, b in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
            if b - a <= k:
                typ[i, a:b] = 2; n += 1
    return n


def first_run(flags, run=3):
    """premier indice (par ligne) où `run` valeurs vraies consécutives commencent ; -1 si aucun"""
    n = flags.shape[1]
    f = flags[:, :n - run + 1].copy()
    for k in range(1, run):
        f &= flags[:, k:n - run + 1 + k]
    has = f.any(1)
    idx = np.argmax(f, axis=1)
    return np.where(has, idx, -1)


def build_physics(glb_path, trackdir, debugdir=None, log=print, analyze=False, tm_cache=None):
    t0 = time.time()
    if tm_cache is not None and tm_cache.get('tm') is not None:
        tm = tm_cache['tm']
    else:
        glb = Glb(glb_path)
        prims = glb.world_primitives()
        tm = triangles_by_material(prims)
        if tm_cache is not None:
            tm_cache['tm'] = tm
    log('GLB : %d matériaux utilisés (%.1fs)' % (len(tm), time.time() - t0))

    # 1. ligne centrale fermée
    ov = np.concatenate([tm[m][0][tm[m][1] > 0.5] for m in T.OVERLAY if m in tm])
    C, L, mi = build_centerline(ov, ccw=T.CCW)
    # 2. départ : point de la ligne centrale le plus proche de START_XZ ; s = 0 à cet endroit
    tree = cKDTree(C)
    dd, i0 = tree.query(np.array(T.START_XZ, float))
    if dd > 25:
        raise SystemExit('ligne de départ à %.1f m de la ligne centrale : coordonnées START_XZ à revoir' % dd)
    C = np.roll(C, -int(i0), axis=0)
    N = len(C); ds = L / N
    log('ligne centrale : N=%d, longueur %.1f m, tournant total %.0f°, départ en (%.1f, %.1f)' % (N, L, mi['turn_deg'], C[0, 0], C[0, 1]))

    Tg = tangents(C)
    Rv = np.stack([-Tg[:, 1], Tg[:, 0]], 1)                      # vecteur « droite » (X, Z), comme surface.ts
    dj = D0 + DSTEP * np.arange(ND)

    # 3. rasters : hauteur + matériau du sol, murs, emprise de piste
    S = 0.25
    x0 = np.floor(C[:, 0].min() / 10) * 10 - 60; z0 = np.floor(C[:, 1].min() / 10) * 10 - 60
    x1 = np.ceil(C[:, 0].max() / 10) * 10 + 60; z1 = np.ceil(C[:, 1].max() / 10) * 10 + 60
    W = int((x1 - x0) / S); H = int((z1 - z0) / S)
    inside = lambda tris: (tris[:, :, 0].max(1) > x0) & (tris[:, :, 0].min(1) < x1) & (tris[:, :, 2].max(1) > z0) & (tris[:, :, 2].min(1) < z1)
    TRI = []; TMAT = []
    for m, t in T.GROUND.items():
        if m not in tm:
            continue
        tris, ny, _ar = tm[m]
        ok = (ny > 0.2) & inside(tris)
        TRI.append(tris[ok]); TMAT.append(np.full(ok.sum(), m, np.uint8))
    TRI = np.concatenate(TRI); TMAT = np.concatenate(TMAT)
    log('z-buffer %dx%d px, %d triangles de sol…' % (W, H, len(TRI)))
    ZB, MB = zbuffer(TRI, TMAT, x0, z0, W, H, S)
    log('z-buffer fait (%.1fs)' % (time.time() - t0))
    walls_by_mat = {}
    for m in T.WALL:
        if m not in tm:
            continue
        tris, ny, _ar = tm[m]
        hh = tris[:, :, 1].max(1) - tris[:, :, 1].min(1)
        ok = (np.abs(ny) < 0.5) & (hh >= 0.3) & inside(tris)
        walls_by_mat[m] = tris[ok]
    WR = wall_raster(list(walls_by_mat.values()), x0, z0, W, H, S)
    log('murs : %d triangles verticaux (%.1fs)' % (sum(len(t) for t in walls_by_mat.values()), time.time() - t0))
    RM = paint_mask(np.concatenate([tm[m][0][tm[m][1] > 0.5] for m in T.ROAD_MASK if m in tm and inside(tm[m][0]).any()]), x0, z0, W, H, S)
    del TRI, TMAT

    # 4. sections transversales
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

    nk = narrow_paint_to_kerb(typ, T.KERB_MAX_WIDTH)
    log('vibreurs : %d bandes orange étroites (≤ %.1f m) → type 2' % (nk, T.KERB_MAX_WIDTH))

    # 5. largeur de la piste (emprise de la piste peinte), de part et d'autre de la ligne centrale
    outside = RM[pz, px] == 0
    fr = first_run(outside[:, JC:], 4); fl = first_run(outside[:, :JC + 1][:, ::-1], 4)
    wr = np.where(fr >= 0, fr * DSTEP, 7.5); wl = np.where(fl >= 0, fl * DSTEP, 7.5)
    wr = np.clip(wr, 2.0, 14.0); wl = np.clip(wl, 2.0, 14.0)
    wr = gaussian_filter1d(median_filter(wr, 7, mode='wrap'), 2.0, mode='wrap')
    wl = gaussian_filter1d(median_filter(wl, 7, mode='wrap'), 2.0, mode='wrap')

    # 6. murs : première surface verticale (raster de murs) ou saut de hauteur brutal, au-delà du bord de piste
    wallhit = WR[pz, px] > 0
    jump = np.zeros_like(wallhit)
    dh = np.abs(np.diff(h, axis=1))
    jump[:, 1:] = dh > 0.9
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
    for i in range(N):
        kr = JC + int(round(wallR[i] / DSTEP)); kl = JC - int(round(wallL[i] / DSTEP))
        typ[i, kr:] = 7; typ[i, :kl + 1] = 7
    typ[:, 0] = 7; typ[:, -1] = 7

    # 7. hauteurs relatives au centre (cm), lissage le long de la piste
    cy = gaussian_filter1d(h[:, JC], 2.0, mode='wrap')
    rel = gaussian_filter1d(h - cy[:, None], 1.2, axis=0, mode='wrap')
    rel_cm = np.clip(np.rint(rel * 100), -4096, 4095).astype(np.int32)
    grid = (((rel_cm + 4096) << 3) | typ.astype(np.int32)).astype(np.uint16)

    # 8. origine du monde = ligne de départ (X, Z) et hauteur de la ligne de départ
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

    # 9. herbe 3D : 4 bits par cellule, colonnes GM_C0…GM_C0+GM_W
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

    if debugdir:
        os.makedirs(debugdir, exist_ok=True)
        np.save(os.path.join(debugdir, 'grid.npy'), grid)
        np.save(os.path.join(debugdir, 'typ.npy'), typ)
        np.save(os.path.join(debugdir, 'C.npy'), np.stack([cx, cz], 1))
        np.save(os.path.join(debugdir, 'wall.npy'), np.stack([wallL, wallR, wl, wr], 1))
    return dict(N=N, ds=ds, L=L, C=np.stack([cx, cz], 1), cy=cyo, wl=wl, wr=wr, wallL=wallL, wallR=wallR, origin=(ox, oy, oz), grid=grid, typ=typ, T=Tg,
                mats=mats, rel=rel, Rv=Rv)


if __name__ == '__main__':
    import sys
    build_physics(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None, analyze=True)
