#!/usr/bin/env python3
"""Analyseur statique des murs invisibles — un appel pour tous les circuits.

Entrées par circuit :
  * collision : <track>/barriers.bin (segments 2D rails/murs/pneus/objets, ce que la physique utilise) ;
  * grille physique : <track>/surface.json + surface.bin (types 1 asphalte, 2 vibreur, 3 peinture, 4 herbe, 5 gravier, 7 objet) ;
  * voie des stands : <track>/pitlane.json (chemin x/z) ;
  * géométrie visible : cf/geo/<circuit>.json/.bin (tuiles rendues, export_tiles.mjs) → faces verticales ≥ 0,3 m.

Contrôles :
  * segment de collision sans mur visible à moins de TOL (magenta) ;
  * segment qui coupe la surface roulable (asphalte / vibreur / lignes blanches) ou le chemin des stands (entrée, voie, sortie) ;
  * long mur visible au bord de la piste sans collision (orange) ;
  * chemin des stands sur des cellules non roulables (objet / hors grille) ou avec marche de hauteur.
Sorties : <out>/<circuit>.png (carte d'ensemble), <out>/<circuit>_zN.png (zooms sur les alertes), <out>/<circuit>.json, <out>/rapport.txt
Usage : analyse.py [--root STAGE] [--out DIR] [--fix OVERLAY] [circuits…]
  --fix : écrit <OVERLAY>/<track>/barriers.bin avec les segments bloquants non adossés neutralisés (x=z=1e7, index conservé).
"""
import json, os, sys, struct, argparse, numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw

CIRCUITS = {  # id → (dossier piste, géométrie cf/geo)
    'spa': 'track', 'monza': 'track_monza', 'barcelona': 'track_barcelona', 'sepang': 'track_sepang', 'silverstone': 'track_silverstone',
    'marina': 'track_marina', 'redbull': 'track_redbull', 'bahrain': 'track_bahrain', 'hungaroring': 'track_hungaroring',
    'interlagos': 'track_interlagos', 'imola': 'track_imola_2024', 'albertpark': 'track_albert_park_2018', 'nurburgring': 'track_nurburgring',
    'shanghai': 'track_shanghai', 'yas': 'track_yas', 'magnycours': 'track_magnycours', 'montreal': 'track_montreal'}
GEO = os.environ.get('GEO', '/workspace/f1-game/cf/geo')
C = 0.25          # raster (m)
TOL = 0.9         # un segment est adossé si une face visible est à moins de TOL
MINH = 0.3        # hauteur minimale d'une face visible pour compter comme mur
CAR = 1.1         # demi-largeur voiture
PITW = 2.5        # couloir des stands : chemin ± 2,5 m (voie rapide ; la voie de travail est vérifiée par le dégagement)

def load_surface(tdir):
    m = json.load(open(tdir + '/surface.json'))
    N, ND = m['N'], m['ND']; g = np.fromfile(tdir + '/surface.bin', np.uint16)[:N * ND].reshape(N, ND)
    T = (g & 7).astype(np.uint8); H = ((g >> 3).astype(np.float32) - 4096) * 0.01
    cx, cz = np.array(m['cx'], np.float64), np.array(m['cz'], np.float64)
    tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
    return m, T, H, cx, cz, tx, tz

def load_barriers(p):
    b = open(p, 'rb').read(); n = struct.unpack('<I', b[:4])[0]
    return np.frombuffer(b, np.float32, n * 4, 28).reshape(n, 4).astype(np.float64), np.frombuffer(b, np.uint8, n, 28 + n * 16)

def tiles(name):
    P = json.load(open(f'{GEO}/{name}.json')); B = open(f'{GEO}/{name}.bin', 'rb').read()
    for p in P:
        pos = np.frombuffer(B, np.float32, p['nv'] * 3, p['off']).reshape(-1, 3)
        idx = np.frombuffer(B, np.uint32, p['ni'], p['off'] + p['nv'] * 12).reshape(-1, 3)
        yield p, pos, idx

class Grid:
    def __init__(s, x0, z0, x1, z1): s.x0, s.z0 = x0, z0; s.W, s.H = int((x1 - x0) / C) + 1, int((z1 - z0) / C) + 1
    def ij(s, x, z): return ((np.asarray(z) - s.z0) / C).astype(np.int64), ((np.asarray(x) - s.x0) / C).astype(np.int64)
    def ok(s, i, j): return (i >= 0) & (i < s.H) & (j >= 0) & (j < s.W)

def visible_walls(name, G):
    yhi = np.full(G.H * G.W, -1e9, np.float32); ylo = np.full(G.H * G.W, 1e9, np.float32)
    for p, pos, idx in tiles(name):
        A, B, D = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
        nr = np.cross(B - A, D - A); nl = np.linalg.norm(nr, axis=1) + 1e-12
        v = (np.abs(nr[:, 1]) / nl < 0.35)
        if not v.any(): continue
        A, B, D = A[v], B[v], D[v]
        lo = np.minimum(np.minimum(A[:, 1], B[:, 1]), D[:, 1]); hi = np.maximum(np.maximum(A[:, 1], B[:, 1]), D[:, 1])
        k = hi - lo > 0.02
        A, B, D, lo, hi = A[k], B[k], D[k], lo[k], hi[k]
        for P0, P1 in ((A, B), (B, D), (D, A)):
            L = np.hypot(P1[:, 0] - P0[:, 0], P1[:, 2] - P0[:, 2]); ns = np.minimum(np.ceil(L / (C * 0.8)).astype(np.int64) + 1, 4000)
            r = np.repeat(np.arange(len(L)), ns); t = (np.arange(ns.sum()) - np.repeat(np.cumsum(ns) - ns, ns)) / np.repeat(np.maximum(ns - 1, 1), ns)
            x = P0[r, 0] + (P1[r, 0] - P0[r, 0]) * t; z = P0[r, 2] + (P1[r, 2] - P0[r, 2]) * t
            i, j = G.ij(x, z); o = G.ok(i, j); f = i[o] * G.W + j[o]
            np.maximum.at(yhi, f, hi[r[o]]); np.minimum.at(ylo, f, lo[r[o]])
    span = (yhi - ylo).reshape(G.H, G.W)
    return span, ylo.reshape(G.H, G.W), yhi.reshape(G.H, G.W)

def analyse(cid, root, out, fix=None, focus=None):
    tdir = f'{root}/{CIRCUITS[cid]}'
    m, T, Hh, cx, cz, tx, tz = load_surface(tdir); N, ND, D0, DS = m['N'], m['ND'], m['D0'], m['DSTEP']
    S, K = load_barriers(tdir + '/barriers.bin'); live = S[:, 0] < 1e6
    pit = json.load(open(tdir + '/pitlane.json')) if os.path.exists(tdir + '/pitlane.json') else None
    D = D0 + np.arange(ND) * DS
    X = cx[:, None] - tz[:, None] * D[None]; Z = cz[:, None] + tx[:, None] * D[None]
    x0, z0 = min(X.min(), S[live, 0].min(), S[live, 2].min()) - 20, min(Z.min(), S[live, 1].min(), S[live, 3].min()) - 20
    x1, z1 = max(X.max(), S[live, 0].max(), S[live, 2].max()) + 20, max(Z.max(), S[live, 1].max(), S[live, 3].max()) + 20
    G = Grid(x0, z0, x1, z1)
    # roulable : asphalte / vibreur / peinture contigus à la ligne centrale (comme la physique)
    drv = np.zeros((G.H, G.W), bool); kerb = np.zeros((G.H, G.W), bool)
    jc = int(round(-D0 / DS)); okT = (T == 1) | (T == 2) | (T == 3)
    lab, _ = ndimage.label(okT); keep = np.unique(lab[:, jc]); keep = keep[keep > 0]; conn = np.isin(lab, keep)
    for sub in (0, 0.5):   # deux décalages pour boucher les trous de rasterisation
        Xs = cx[:, None] - tz[:, None] * (D[None] + sub * DS); Zs = cz[:, None] + tx[:, None] * (D[None] + sub * DS)
        i, j = G.ij(Xs, Zs); o = G.ok(i, j)
        drv[i[o & conn], j[o & conn]] = True; kb = o & conn & ((T == 2) | (T == 3)); kerb[i[kb], j[kb]] = True
    drv = ndimage.binary_closing(drv, iterations=2)
    # bande de piste : bords de piste (surface.json wl/wr) + 1 m — là où un mur invisible arrête une voiture en course
    band = np.zeros((G.H, G.W), bool); wl_, wr_ = np.array(m['wl']), np.array(m['wr'])
    inb = (D[None] >= -(wl_[:, None] + 1.0)) & (D[None] <= wr_[:, None] + 1.0)
    for sub in (0, 0.5):
        Xs = cx[:, None] - tz[:, None] * (D[None] + sub * DS); Zs = cz[:, None] + tx[:, None] * (D[None] + sub * DS)
        i, j = G.ij(Xs, Zs); o = G.ok(i, j) & inb; band[i[o], j[o]] = True
    band = ndimage.binary_closing(band, iterations=2)
    # chemin des stands (densifié 0,25 m)
    pp = None
    if pit:
        px, pz = np.array(pit['x']), np.array(pit['z']); L = np.r_[0, np.cumsum(np.hypot(np.diff(px), np.diff(pz)))]
        u = np.arange(0, L[-1], 0.25); pp = np.c_[np.interp(u, L, px), np.interp(u, L, pz)]; pL = u
    span, ylo, yhi = visible_walls(cid, G)
    # sol : hauteur de la grille physique, prolongée au plus proche hors grille ; un mur visible doit descendre jusqu'au sol
    gnd = np.full((G.H, G.W), np.nan, np.float32); cy = np.array(m['cy'])
    i, j = G.ij(X, Z); o = G.ok(i, j); gnd[i[o], j[o]] = (Hh + cy[:, None])[o]
    miss = np.isnan(gnd)
    if miss.any():
        _, (ii_, jj_) = ndimage.distance_transform_edt(miss, return_indices=True); gnd = gnd[ii_, jj_]
    # partie visible au-dessus du sol : de max(ylo, sol) à yhi, au moins MINH, et le bas du mur à moins de 0,8 m du sol (pas un pont / portique)
    above = yhi - np.maximum(ylo, gnd); grounded = ylo - gnd < 0.8
    span = np.where(grounded, above, 0); vis = span >= MINH
    dvis = ndimage.distance_transform_edt(~vis) * C
    # segments
    rep = dict(circuit=cid, segments=int(live.sum()), unbacked=[], blocking=[], pit_issues=[], walls_without_collision=[])
    idx = np.nonzero(live)[0]; a, b = S[idx, :2], S[idx, 2:]
    Ls = np.hypot(*(b - a).T); ns = np.maximum(2, np.ceil(Ls / 0.25).astype(int) + 1)
    r = np.repeat(np.arange(len(idx)), ns); t = (np.arange(ns.sum()) - np.repeat(np.cumsum(ns) - ns, ns)) / np.repeat(ns - 1, ns)
    qx, qz = a[r, 0] + (b[r, 0] - a[r, 0]) * t, a[r, 1] + (b[r, 1] - a[r, 1]) * t
    qi, qj = G.ij(qx, qz); o = G.ok(qi, qj); qi, qj = np.clip(qi, 0, G.H - 1), np.clip(qj, 0, G.W - 1)
    backed_pt = o & (dvis[qi, qj] <= TOL); on_drv = o & band[qi, qj]; on_kerb = o & kerb[qi, qj] & band[qi, qj]
    frac_back = np.bincount(r, backed_pt, len(idx)) / ns
    n_drv = np.bincount(r, on_drv, len(idx)); n_kerb = np.bincount(r, on_kerb, len(idx))
    on_pit = np.zeros(len(idx), bool)
    if pp is not None:
        tr = cKDTree(pp); dd, kk = tr.query(np.c_[qx, qz]); hit = dd < PITW
        on_pit = np.bincount(r, hit, len(idx)) > 0
        pit_s = np.full(len(idx), -1.0); np.maximum.at(pit_s, r[hit], pL[kk[hit]])
    unb = frac_back < 0.5
    blocking = (n_drv > 0) | on_pit
    seg_state = np.zeros(len(S), np.uint8)   # 0 mort, 1 adossé, 2 non adossé, 3 bloquant adossé, 4 bloquant non adossé
    seg_state[idx] = np.where(blocking, np.where(unb, 4, 3), np.where(unb, 2, 1))
    for k in np.nonzero(unb)[0]: rep['unbacked'].append(dict(seg=int(idx[k]), x=round(float(a[k, 0]), 1), z=round(float(a[k, 1]), 1), len=round(float(Ls[k]), 2), kind=int(K[idx[k]]), backed=round(float(frac_back[k]), 2), on_track=bool(n_drv[k] > 0), on_kerb=bool(n_kerb[k] > 0), on_pit=bool(on_pit[k])))
    for k in np.nonzero(blocking)[0]: rep['blocking'].append(dict(seg=int(idx[k]), x=round(float(a[k, 0]), 1), z=round(float(a[k, 1]), 1), len=round(float(Ls[k]), 2), kind=int(K[idx[k]]), backed=round(float(frac_back[k]), 2), on_track=bool(n_drv[k] > 0), on_kerb=bool(n_kerb[k] > 0), on_pit=bool(on_pit[k]), pit_s=round(float(pit_s[k]), 1) if pp is not None and on_pit[k] else None))
    # dégagement le long du chemin des stands : distance au segment de collision le plus proche, à gauche et à droite
    if pp is not None:
        segp = np.c_[qx, qz]; tr2 = cKDTree(segp); dd2, kk2 = tr2.query(pp, k=24)
        tdir_ = np.gradient(pp, axis=0); tdir_ /= np.linalg.norm(tdir_, axis=1)[:, None] + 1e-9
        rel = segp[kk2] - pp[:, None]; lat = tdir_[:, None, 0] * rel[..., 1] - tdir_[:, None, 1] * rel[..., 0]
        BIG = 99.
        left = np.where(lat > 0, dd2, BIG).min(1); right = np.where(lat <= 0, dd2, BIG).min(1)
        rep['pit_clearance'] = dict(min_left=round(float(left.min()), 2), min_right=round(float(right.min()), 2), min_width=round(float((np.minimum(left, 20) + np.minimum(right, 20)).min()), 2))
        narrow = (np.minimum(left, right) < 1.3) | (np.minimum(left, 20) + np.minimum(right, 20) < 3.2)
        labn, nn = ndimage.label(narrow)
        for q in range(1, nn + 1):
            w = np.nonzero(labn == q)[0]; k0 = w[np.argmin(np.minimum(left, right)[w])]
            rep['pit_issues'].append(dict(s0=round(float(pL[w[0]]), 1), s1=round(float(pL[w[-1]]), 1), x=round(float(pp[k0, 0]), 1), z=round(float(pp[k0, 1]), 1), kind=f'passage étroit g {left[k0]:.1f} m / d {right[k0]:.1f} m'))
        # murs visibles en travers du chemin (sans collision : la voiture les traverse ; avec : elle est bloquée)
        pi_, pj_ = G.ij(pp[:, 0], pp[:, 1]); ok_ = G.ok(pi_, pj_)
        cross = np.zeros(len(pp), bool); cross[ok_] = vis[pi_[ok_], pj_[ok_]] & (span[pi_[ok_], pj_[ok_]] >= 0.6)
        labc, nc_ = ndimage.label(cross)
        for q in range(1, nc_ + 1):
            w = np.nonzero(labc == q)[0]; k0 = w[len(w) // 2]
            rep['pit_issues'].append(dict(s0=round(float(pL[w[0]]), 1), s1=round(float(pL[w[-1]]), 1), x=round(float(pp[k0, 0]), 1), z=round(float(pp[k0, 1]), 1), kind='mur visible sur le chemin'))
    # chemin des stands : type de la grille physique sous le chemin + marche de hauteur
    if pp is not None:
        from scipy.spatial import cKDTree as KD
        ctr = KD(np.c_[cx, cz]); _, ii = ctr.query(pp)
        d = (pp[:, 0] - cx[ii]) * -tz[ii] + (pp[:, 1] - cz[ii]) * tx[ii]
        jj = np.round((d - D0) / DS).astype(int); inside = (d > D0 + 1) & (d < D0 + (ND - 1) * DS - 1)   # mur de sécurité de la physique 1 m avant le bord de grille (vehicle.ts)
        tp = np.where(inside, T[ii, np.clip(jj, 0, ND - 1)], 0); hp = np.where(inside, Hh[ii, np.clip(jj, 0, ND - 1)] + np.array(m['cy'])[ii], np.nan)
        bad = (~inside) | (tp == 7) | (tp == 0)
        step = np.r_[0, np.abs(np.diff(hp))]; bad |= step > 0.15
        lab1, nl = ndimage.label(bad)
        for q in range(1, nl + 1):
            w = np.nonzero(lab1 == q)[0]
            if len(w) < 3 and not (step[w] > 0.15).any(): continue
            rep['pit_issues'].append(dict(s0=round(float(pL[w[0]]), 1), s1=round(float(pL[w[-1]]), 1), x=round(float(pp[w[0], 0]), 1), z=round(float(pp[w[0], 1]), 1),
                                          kind='bord de grille physique (mur invisible |d| > %.0f m)' % (-D0 - 1) if not inside[w].all() else ('objet' if (tp[w] == 7).any() else ('marche %.2f m' % step[w].max() if (step[w] > 0.15).any() else 'type 0'))))
    # murs visibles sans collision : faces ≥ 0,6 m à moins de 2,5 m de la surface roulable, sans segment à 1,2 m, amas ≥ 4 m
    coll = np.zeros((G.H, G.W), bool)
    li = idx[seg_state[idx] > 0]; ci, cj = G.ij(qx, qz); oo = G.ok(ci, cj); coll[ci[oo], cj[oo]] = True
    dcoll = ndimage.distance_transform_edt(~coll) * C
    ddrv = ndimage.distance_transform_edt(~drv) * C
    dband = ndimage.distance_transform_edt(~band) * C
    cand = (span >= 0.6) & (dband <= 2.5) & (dband > 0.3) & (dcoll > 1.2)
    lab2, nl2 = ndimage.label(ndimage.binary_dilation(cand, iterations=2))
    if nl2:
        cnt = ndimage.sum(cand, lab2, range(1, nl2 + 1)); cms = ndimage.center_of_mass(cand, lab2, range(1, nl2 + 1))
        for q in np.nonzero(cnt * C >= 4)[0]:
            ci0, cj0 = cms[q]; wi, wj = np.nonzero(cand & (lab2 == q + 1))
            rep['walls_without_collision'].append(dict(x=round(G.x0 + cj0 * C, 1), z=round(G.z0 + ci0 * C, 1), len=round(float(cnt[q] * C), 1),
                                                       pts=[[round(float(G.x0 + (b + .5) * C), 2), round(float(G.z0 + (a + .5) * C), 2)] for a, b in zip(wi, wj)]))
    # résumé
    crit = [s for s in rep['blocking'] if s['backed'] < 0.5]
    rep['summary'] = dict(segments=rep['segments'], unbacked=len(rep['unbacked']), blocking=len(rep['blocking']), blocking_unbacked=len(crit),
                          blocking_pit=sum(1 for s in rep['blocking'] if s['on_pit']), blocking_kerb=sum(1 for s in rep['blocking'] if s['on_kerb']),
                          pit_issues=len(rep['pit_issues']), walls_without_collision=len(rep['walls_without_collision']))
    # images
    os.makedirs(out, exist_ok=True)
    def render(i0, i1, j0, j1, scale, path, marks=()):
        sub = (slice(i0, i1), slice(j0, j1)); h, w = i1 - i0, j1 - j0
        img = np.full((h, w, 3), 18, np.uint8)
        img[drv[sub]] = (48, 48, 52); img[band[sub]] = (78, 78, 84); img[(kerb & band)[sub]] = (150, 150, 150)
        img[vis[sub]] = (40, 190, 60)
        im = Image.fromarray(img[::-1]).resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.NEAREST); dr = ImageDraw.Draw(im)
        def P(x, z): return ((x - G.x0) / C - j0) * scale, (i1 - (z - G.z0) / C) * scale
        if pp is not None: dr.line([P(*q) for q in pp[::4]], fill=(60, 120, 255), width=max(2, int(scale * 1.5)))
        col = {1: (220, 40, 40), 2: (255, 0, 255), 3: (255, 150, 0), 4: (255, 0, 255)}
        for st in (1, 3, 2, 4):
            for k in np.nonzero(seg_state == st)[0]:
                dr.line([P(S[k, 0], S[k, 1]), P(S[k, 2], S[k, 3])], fill=col[st], width=max(1, int(scale * (1.2 if st < 2 else 2.2))))
        for (x, z, c_) in marks:
            X_, Y_ = P(x, z); rr = 6 * max(1, scale / 2); dr.ellipse([X_ - rr * 3, Y_ - rr * 3, X_ + rr * 3, Y_ + rr * 3], outline=c_, width=3)
        im.save(path)
    marks = [(s['x'], s['z'], (255, 255, 0)) for s in crit] + [(p['x'], p['z'], (0, 220, 255)) for p in rep['pit_issues']] + [(w['x'], w['z'], (255, 150, 0)) for w in rep['walls_without_collision']]
    sc = min(1.0, 4000 / max(G.H, G.W))
    # vue d'ensemble : sous-échantillonnée (1 px ≈ C/sc m)
    stp = max(1, int(round(1 / sc)))
    def render_overview(path):
        img = np.full((G.H, G.W, 3), 18, np.uint8); img[drv] = (48, 48, 52); img[band] = (78, 78, 84); img[kerb & band] = (150, 150, 150)
        visd = ndimage.binary_dilation(vis, iterations=stp // 2) if stp > 1 else vis
        img[visd] = (40, 190, 60)
        im = Image.fromarray(img[::-1][::stp, ::stp]); dr = ImageDraw.Draw(im)
        def P(x, z): return (x - G.x0) / C / stp, (G.H - (z - G.z0) / C) / stp
        if pp is not None: dr.line([P(*q) for q in pp[::4]], fill=(60, 120, 255), width=4)
        col = {1: (220, 40, 40), 2: (255, 0, 255), 3: (255, 150, 0), 4: (255, 0, 255)}
        for st in (1, 3, 2, 4):
            for k in np.nonzero(seg_state == st)[0]: dr.line([P(S[k, 0], S[k, 1]), P(S[k, 2], S[k, 3])], fill=col[st], width=1 if st == 1 else 3)
        for (x, z, c_) in marks:
            X_, Y_ = P(x, z); dr.ellipse([X_ - 14, Y_ - 14, X_ + 14, Y_ + 14], outline=c_, width=3)
        dr.rectangle([0, 0, 520, 120], fill=(0, 0, 0)); sm = rep['summary']
        dr.text((8, 6), f"{cid}  rouge=collision  vert=mur visible  magenta=collision sans mur  orange=bloquant adosse  bleu=stands", fill=(255, 255, 255))
        dr.text((8, 26), f"segments {sm['segments']}  sans mur {sm['unbacked']}  bloquants {sm['blocking']} (dont sans mur {sm['blocking_unbacked']}, stands {sm['blocking_pit']}, vibreurs {sm['blocking_kerb']})", fill=(255, 255, 255))
        dr.text((8, 46), f"chemin des stands : {sm['pit_issues']} anomalies   murs visibles sans collision : {sm['walls_without_collision']}", fill=(255, 255, 255))
        dr.text((8, 66), "cercles : jaune=bloquant sans mur  cyan=chemin stands  orange=mur sans collision", fill=(255, 255, 255))
        im.save(path)
    if focus:
        fx, fz, fr, fo = focus; i0 = max(0, int((fz - fr - G.z0) / C)); j0 = max(0, int((fx - fr - G.x0) / C))
        render(i0, min(G.H, i0 + int(2 * fr / C)), j0, min(G.W, j0 + int(2 * fr / C)), 4, fo, marks); return rep
    render_overview(f'{out}/{cid}.png')
    # zooms : amas d'alertes (rayon 40 m) — stands d'abord
    zs = []
    pts = [(s['x'], s['z']) for s in crit] + [(p['x'], p['z']) for p in rep['pit_issues']]
    if pp is not None:
        zs.append((pp[0, 0], pp[0, 1], 'entree_stands')); zs.append((pp[-1, 0], pp[-1, 1], 'sortie_stands'))
    for (x, z) in pts:
        if all(np.hypot(x - a_, z - b_) > 50 for a_, b_, _ in zs): zs.append((x, z, 'alerte'))
    rep['zooms'] = []
    if pp is not None:   # vue de toute la voie des stands
        i0 = max(0, int((pp[:, 1].min() - 25 - G.z0) / C)); i1 = min(G.H, int((pp[:, 1].max() + 25 - G.z0) / C))
        j0 = max(0, int((pp[:, 0].min() - 25 - G.x0) / C)); j1 = min(G.W, int((pp[:, 0].max() + 25 - G.x0) / C))
        p = f'{out}/{cid}_stands.png'; render(i0, i1, j0, j1, min(2.5, 2400 / max(i1 - i0, j1 - j0)), p, marks); rep['zooms'].append(p)
    for n_, (x, z, tag) in enumerate(zs[:14]):
        i0, j0 = G.ij(z * 0 + x - 40, z - 40); i0 = int(((z - 40) - G.z0) / C); j0 = int(((x - 40) - G.x0) / C)
        i0, j0 = max(0, i0), max(0, j0); i1, j1 = min(G.H, i0 + int(80 / C)), min(G.W, j0 + int(80 / C))
        p = f'{out}/{cid}_z{n_:02d}_{tag}.png'; render(i0, i1, j0, j1, 2.5, p, marks); rep['zooms'].append(p)
    json.dump(rep, open(f'{out}/{cid}.json', 'w'), indent=1, ensure_ascii=False)
    if fix:
        kill = [s['seg'] for s in rep['blocking'] if s['backed'] < 0.5]
        if kill:
            buf = bytearray(open(tdir + '/barriers.bin', 'rb').read()); n = struct.unpack('<I', buf[:4])[0]
            A = np.frombuffer(buf, np.float32, n * 4, 28).reshape(n, 4).copy(); A[kill] = 1e7
            buf[28:28 + n * 16] = A.tobytes(); od = f'{fix}/{CIRCUITS[cid]}'; os.makedirs(od, exist_ok=True)
            open(od + '/barriers.bin', 'wb').write(buf)
        rep['summary']['fixed'] = len(kill)
    return rep

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--root', default='/workspace/f1-game/stage_cf'); ap.add_argument('--out', default='/workspace/f1-game-shots/cf/invisible')
    ap.add_argument('--fix', default=None); ap.add_argument('ids', nargs='*'); A = ap.parse_args()
    ids = A.ids or list(CIRCUITS); lines = []
    for cid in ids:
        if not os.path.exists(f'{GEO}/{cid}.json'): lines.append(f'{cid}: pas de géométrie exportée (export_tiles.mjs)'); print(lines[-1]); continue
        r = analyse(cid, A.root, A.out, A.fix); s = r['summary']
        lines.append(f"{cid:12s} seg {s['segments']:6d}  sans mur {s['unbacked']:5d}  bloquants {s['blocking']:4d} (sans mur {s['blocking_unbacked']:4d}, stands {s['blocking_pit']:3d}, vibreurs {s['blocking_kerb']:3d})  stands-anomalies {s['pit_issues']:2d}  murs sans coll {s['walls_without_collision']:3d}" + (f"  corrigés {s['fixed']}" if 'fixed' in s else ''))
        print(lines[-1], flush=True)
    open(f'{A.out}/rapport.txt', 'a').write('\n'.join(lines) + '\n')

def crop(cid, root, x, z, r=30, out='/tmp/crop.png'):
    """vue de détail (m) d'un point : appel manuel, mêmes couleurs que les cartes"""
    import types
    rep = analyse(cid, root, '/tmp/_crop', None, focus=(x, z, r, out))
    return out
