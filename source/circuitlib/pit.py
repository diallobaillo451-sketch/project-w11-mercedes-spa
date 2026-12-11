# -*- coding: utf-8 -*-
"""Voie des stands praticable : pitlane.json (chemin x/z/s/d), surface restaurée derrière le muret, porte dans les barrières.

Principe (même format que source/sepang/build_pit.py et public/track_barcelona/pitlane.json, lu par source/game/src/track/pitlane.ts) :

1. ZONE : derrière le muret des stands (premier mur du côté des garages, `wallR`/`wallL`), le modèle a une bande d'asphalte (la voie). Sur chaque
   section de la ligne centrale on mesure la plus longue course d'asphalte (`gtyp` = type du sol AVANT la pose des murs) qui commence juste derrière
   le mur et fait au moins MIN_W mètres. Les sections consécutives forment la zone des stands.
2. CHEMIN : voie rapide = milieu de cette bande, lissé ; entrée et sortie = plus court chemin (A*, scikit-image) sur le vrai asphalte du modèle entre la
   piste et les extrémités de la bande, murs interdits. Le chemin est rééchantillonné tous les 2 m, avec s (abscisse piste) et d (écart latéral, droite > 0).
3. SURFACE : dans le couloir du chemin (±CORRIDOR m), les cases « mur » qui n'en sont pas (sol asphalte du modèle) retrouvent leur type de sol, sinon la voie
   serait « objet » (adhérence 0,6) pour la physique.
4. BARRIÈRES : tout segment qui coupe le couloir de l'entrée ou de la sortie est découpé (porte) ; le muret des stands, lui, reste entier.

Paramètres (tables du circuit, T.PIT) : side (+1 droite, −1 gauche) · s_range (tronçons de la ligne centrale où chercher) · min_w · corridor · limit_margin
"""
import json, os, time
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter, distance_transform_edt
from scipy.spatial import cKDTree

import physics as PH

JC = PH.JC; DSTEP = PH.DSTEP


def _runs(flags):
    """intervalles [a, b) de True consécutifs"""
    f = np.concatenate([[0], flags.astype(np.int8), [0]])
    d = np.diff(f)
    return list(zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]))


def find_zone(phys, side, s_range=None, min_w=6.0, max_w=26.0, log=print):
    """zone des stands : sur chaque section, la voie est la bande d'asphalte comprise entre le muret des stands (premier mur, côté `side`, avec ses grillages
    et poteaux : les surfaces verticales distantes de moins de 3 m forment UN seul mur) et la façade des garages (mur suivant).
    Renvoie (sections valides, écart latéral du milieu de la bande, largeur)"""
    N = phys['N']; g = phys['gtyp']; hit = phys['hit']; wall = phys['wallR'] if side > 0 else phys['wallL']
    ok = np.zeros(N, bool); dc = np.zeros(N); wd = np.zeros(N)
    gap = int(round(3.0 / DSTEP)); marg = int(round(0.4 / DSTEP)); kmax = int(44.0 / DSTEP)
    for i in range(N):
        if s_range is not None and not any(a <= i <= b for a, b in s_range):
            continue
        kw = int(round(wall[i] / DSTEP))
        if kw + gap >= kmax:
            continue
        ks = np.arange(kw, kmax)
        cols = np.clip((JC + side * ks).astype(int), 0, hit.shape[1] - 1)
        hh = np.nonzero(hit[i, cols])[0]
        if len(hh) == 0:
            continue
        # fin du premier mur (amas de surfaces verticales) puis début du mur suivant
        e1 = hh[0]; nxt = None
        for q in hh[1:]:
            if q - e1 > gap:
                nxt = q; break
            e1 = q
        if nxt is None:
            continue
        a_, b_ = ks[e1] + marg, ks[nxt] - marg
        if b_ - a_ < 1 or not (min_w <= (b_ - a_) * DSTEP <= max_w):
            continue
        cc = np.clip((JC + side * np.arange(a_, b_ + 1)).astype(int), 0, g.shape[1] - 1)
        if np.isin(g[i, cc], (1, 3)).mean() < 0.8:               # la bande doit être de l'asphalte
            continue
        ok[i] = True; dc[i] = side * (a_ + b_) / 2 * DSTEP; wd[i] = (b_ - a_) * DSTEP
    return ok, dc, wd


def longest_stretch(ok, min_len=150, max_hole=40):
    """plus longue suite de sections `ok` (trous de moins de max_hole sections tolérés), circulaire"""
    N = len(ok)
    f = ok.copy()
    # comble les petits trous
    runs = _runs(np.concatenate([f, f]))
    holes = []
    for (a1, b1), (a2, b2) in zip(runs, runs[1:]):
        if a2 - b1 <= max_hole:
            f2 = np.concatenate([f, f]); f2[b1:a2] = True
            f = f2[:N] | f2[N:]
    ff = np.concatenate([f, f])
    best = None
    for a, b in _runs(ff):
        if best is None or (b - a) > (best[1] - best[0]):
            best = (a, b)
    if best is None or best[1] - best[0] < min_len:
        return None
    a, b = best
    return int(a), int(min(b, a + N))


def route(cost, start, goal):
    from skimage.graph import route_through_array
    path, c = route_through_array(cost, start, goal, fully_connected=True, geometric=True)
    return np.array(path)


def build_pitlane(phys, T, trackdir, rasters, log=print):
    """écrit pitlane.json ; renvoie dict(path, zone, limit) ou None. `rasters` : dict(MB, lut, WR, x0, z0, S) du monde (hors couloir du chemin : inchangé)"""
    t0 = time.time()
    P = getattr(T, 'PIT')
    side = P.get('side', +1)
    N = phys['N']; C = phys['Cglb']; Tg = phys['T']; R = np.stack([-Tg[:, 1], Tg[:, 0]], 1)
    ok, dc, wd = find_zone(phys, side, P.get('s_range'), P.get('min_w', 6.0), P.get('max_w', 26.0), log=log)
    st = longest_stretch(ok, P.get('min_len', 150), P.get('max_hole', 40))
    if st is None:
        log('voie des stands : aucune bande d\'asphalte derrière le muret (min %.1f m) — abandon' % P.get('min_w', 6.0))
        return None
    a, b = st
    idx = np.arange(a, b) % N
    good = ok[idx]
    # milieu de la bande, comblé et lissé le long de la voie
    dmid = np.interp(np.arange(len(idx)), np.nonzero(good)[0], dc[idx][good])
    dmid = gaussian_filter1d(median_filter(dmid, 9, mode='nearest'), 6.0, mode='nearest')
    lane = C[idx] + dmid[:, None] * R[idx]
    # un mur isolé en travers de la bande (fin de la voie, poteau, séparateur) coupe la voie : on garde la plus longue suite de points dégagés (≥ 1,7 m de tout mur)
    WRr0, x00, z00, S0 = rasters['WR'], rasters['x0'], rasters['z0'], rasters['S']
    pad = 12.0
    xa, za = lane[:, 0].min() - pad, lane[:, 1].min() - pad; xb, zb = lane[:, 0].max() + pad, lane[:, 1].max() + pad
    ci0, cj0 = int(max(0, (xa - x00) / S0)), int(max(0, (za - z00) / S0)); ci1, cj1 = int(min(WRr0.shape[1], (xb - x00) / S0)), int(min(WRr0.shape[0], (zb - z00) / S0))
    ed = distance_transform_edt(~(WRr0[cj0:cj1, ci0:ci1] > 0)).astype(np.float32) * S0
    qx = np.clip(((lane[:, 0] - x00) / S0 - ci0).astype(int), 0, ed.shape[1] - 1); qz = np.clip(((lane[:, 1] - z00) / S0 - cj0).astype(int), 0, ed.shape[0] - 1)
    clr = P.get('min_clear', 1.7) + 0.2
    free = ed[qz, qx] >= clr
    if not free.any():
        log('voie des stands : aucun point de la bande n\'est dégagé — abandon'); return None
    runs = _runs(free)
    if len(runs) > 1:
        log('  obstacles dans la bande (poteaux, panneaux) : suites dégagées s ' + ' · '.join('%d→%d' % (idx[a_], idx[b_ - 1]) for a_, b_ in runs[:10]) + ' ; la voie les contourne (A*)')
    # points guides tous les 25 m le long de la bande ; un guide trop près d'un mur glisse vers la cellule la plus dégagée à moins de 3 m
    def snap_clear(pt, r=3.0):
        ci = int(round((pt[0] - x00) / S0)) - ci0; cj = int(round((pt[1] - z00) / S0)) - cj0
        rr = int(r / S0)
        sub = ed[max(0, cj - rr):cj + rr + 1, max(0, ci - rr):ci + rr + 1]
        k = np.unravel_index(np.argmax(sub), sub.shape)
        return np.array([x00 + (max(0, ci - rr) + k[1] + ci0 + 0.5) * S0, z00 + (max(0, cj - rr) + k[0] + cj0 + 0.5) * S0])
    gi = sorted(set(list(range(0, len(lane), 25)) + [len(lane) - 1]))
    guide = [lane[k] if free[k] else snap_clear(lane[k]) for k in gi]
    a, b = int(idx[0]), int(idx[-1])
    zone_s = (int(idx[0]), int(idx[-1]))
    log('voie des stands : zone s = %d … %d (%d m), milieu à d = %.1f … %.1f m, bande %.1f m (médiane)' % (zone_s[0], zone_s[1], len(idx), np.abs(dmid).min(), np.abs(dmid).max(), np.median(wd[idx][wd[idx] > 0])))

    # 2. entrée / sortie : A* sur l'asphalte du modèle (fenêtre locale), murs interdits
    MB, lut, WRr, x0, z0, S = rasters['MB'], rasters['lut'], rasters['WR'], rasters['x0'], rasters['z0'], rasters['S']
    Hh, Ww = MB.shape
    def window(pa, pb, pad=40.0):
        xa, za = min(pa[0], pb[0]) - pad, min(pa[1], pb[1]) - pad; xb, zb = max(pa[0], pb[0]) + pad, max(pa[1], pb[1]) + pad
        return int(max(0, (xa - x0) / S)), int(max(0, (za - z0) / S)), int(min(Ww, (xb - x0) / S)), int(min(Hh, (zb - z0) / S))
    typ_w = np.where(rasters['ZB'] > -1e8, lut[MB], 0)                  # type du sol (0 si aucun sol)
    def link(p_track, p_lane, name):
        i0, j0, i1, j1 = window(p_track, p_lane)
        ty = typ_w[j0:j1, i0:i1]; wl_ = WRr[j0:j1, i0:i1] > 0
        cost = np.full(ty.shape, 40.0, np.float32)
        cost[np.isin(ty, (1, 3))] = 1.0; cost[ty == 2] = 1.6; cost[np.isin(ty, (4, 5))] = 14.0
        # 1 m de marge autour des murs, chaussée large préférée
        near = distance_transform_edt(~wl_) * S
        # murs : très coûteux mais franchissables (fin du muret des stands, pied de passerelle : la porte découpée dans les barrières rend le passage réel)
        cost[near < 2.4] = 25.0; cost[near < 1.8] = 250.0; cost[near < 1.2] = 2500.0; cost[wl_] = 6000.0
        dtw = distance_transform_edt(np.isin(ty, (1, 3))) * S
        cost = cost * (1.0 + 2.5 / np.maximum(dtw, 0.5))
        st_ = (int((p_track[1] - z0) / S) - j0, int((p_track[0] - x0) / S) - i0); en_ = (int((p_lane[1] - z0) / S) - j0, int((p_lane[0] - x0) / S) - i0)
        for q in (st_, en_):
            q = (min(max(q[0], 0), cost.shape[0] - 1), min(max(q[1], 0), cost.shape[1] - 1))
        st_ = (min(max(st_[0], 0), cost.shape[0] - 1), min(max(st_[1], 0), cost.shape[1] - 1)); en_ = (min(max(en_[0], 0), cost.shape[0] - 1), min(max(en_[1], 0), cost.shape[1] - 1))
        cost[max(0, st_[0] - 8):st_[0] + 9, max(0, st_[1] - 8):st_[1] + 9] = np.minimum(cost[max(0, st_[0] - 8):st_[0] + 9, max(0, st_[1] - 8):st_[1] + 9], 3.0)
        cost[max(0, en_[0] - 8):en_[0] + 9, max(0, en_[1] - 8):en_[1] + 9] = np.minimum(cost[max(0, en_[0] - 8):en_[0] + 9, max(0, en_[1] - 8):en_[1] + 9], 3.0)
        path = route(cost, st_, en_)
        out = np.stack([x0 + (path[:, 1] + i0 + 0.5) * S, z0 + (path[:, 0] + j0 + 0.5) * S], 1)
        raw_cost = float(cost[path[:, 0], path[:, 1]].sum() * S)
        if name:
            log('  %s : %d points, coût %.0f, longueur %.0f m' % (name, len(out), raw_cost, np.hypot(*np.diff(out, axis=0).T).sum()))
        return out
    lin = P.get('lead_in', 110); lout = P.get('lead_out', 110)
    ia = (a - lin) % N; ib = (b + lout) % N
    via_in = [np.array(v, float) for v in P.get('entry_via', [])]
    via_out = [np.array(v, float) for v in P.get('exit_via', [])]
    if via_in:                                                       # l'entrée part de la piste quelques mètres avant le point de bifurcation donné
        k0 = int(cKDTree(C).query(via_in[0])[1]); ia = (k0 - P.get('entry_lead', 25)) % N
    if via_out:
        k1 = int(cKDTree(C).query(via_out[-1])[1]); ib = (k1 + P.get('exit_lead', 25)) % N
    track_in = C[ia] + side * min(P.get('join_d', 2.0), phys['wr'][ia] if side > 0 else phys['wl'][ia]) * R[ia]
    track_out = C[ib] + side * min(P.get('join_d', 2.0), phys['wr'][ib] if side > 0 else phys['wl'][ib]) * R[ib]
    log('entrée : de s=%d (%.1f, %.1f) à la voie ; sortie : de la voie à s=%d (%.1f, %.1f)' % (ia, track_in[0], track_in[1], ib, track_out[0], track_out[1]))
    def clr_at(pt):
        ci = int(round((pt[0] - x00) / S0)) - ci0; cj = int(round((pt[1] - z00) / S0)) - cj0
        return float(ed[min(max(cj, 0), ed.shape[0] - 1), min(max(ci, 0), ed.shape[1] - 1)])
    log('  guides : %d points ; dégagement premier %.2f m, dernier %.2f m (dernier en (%.1f, %.1f), piste en (%.1f, %.1f))' % (len(guide), clr_at(guide[0]), clr_at(guide[-1]), guide[-1][0], guide[-1][1], track_out[0], track_out[1]))
    chain_in = [track_in] + via_in + [guide[0]]
    pin = np.concatenate([link(chain_in[0], chain_in[1], 'entrée' if len(chain_in) == 2 else None)] + [link(a_, b_, None)[1:] for a_, b_ in zip(chain_in[1:-1], chain_in[2:])])
    mids = [link(a_, b_, None) for a_, b_ in zip(guide[:-1], guide[1:])]
    chain_out = [guide[-1]] + via_out + [track_out]
    pout = np.concatenate([link(chain_out[0], chain_out[1], 'sortie' if len(chain_out) == 2 else None)] + [link(a_, b_, None)[1:] for a_, b_ in zip(chain_out[1:-1], chain_out[2:])])
    way = np.concatenate([pin] + [m_[1:] for m_ in mids] + [pout[1:]])
    n_before = len(way); way = remove_loops(way)
    if len(way) != n_before:
        log('  boucles et éperons coupés : %d → %d points' % (n_before, len(way)))
    # ré-échantillonnage 2 m + lissage (garde les extrémités)
    seg = np.hypot(*np.diff(way, axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)])
    n = max(8, int(cum[-1] / 2.0) + 1); u = np.linspace(0, cum[-1], n)
    xs = np.interp(u, cum, way[:, 0]); zs = np.interp(u, cum, way[:, 1])
    sx = gaussian_filter1d(xs, 4.0, mode='nearest'); sz = gaussian_filter1d(zs, 4.0, mode='nearest')
    sx[:3], sz[:3] = xs[:3], zs[:3]; sx[-3:], sz[-3:] = xs[-3:], zs[-3:]
    pts = np.stack([sx, sz], 1)
    # le lissage ne doit jamais rapprocher le chemin d'un mur : là où il le fait, on garde le point brut (A* : au moins 1,6 m de tout mur)
    raw = np.stack([xs, zs], 1)
    pts = keep_clear(pts, raw, WRr, x0, z0, S, clear=P.get('min_clear', 1.7))
    pts = repair_clearance(pts, WRr, x0, z0, S, min_clear=P.get('min_clear', 1.7), log=log)
    # 3. s et d de chaque point
    tree = cKDTree(C)
    dd, ii = tree.query(pts)
    lat = np.einsum('ij,ij->i', pts - C[ii], R[ii])
    s_arr = ii.astype(int)
    length = float(np.hypot(*np.diff(pts, axis=0).T).sum())
    ox, oy, oz = phys['origin']
    out = dict(note='voie des stands de %s : milieu de la bande d\'asphalte derrière le muret (zone s=%d–%d), entrée/sortie par A* sur l\'asphalte du modèle (source/circuitlib/pit.py)' % (P.get('name', ''), zone_s[0], zone_s[1]),
               way=['%d:%.1f' % (ia, side * 2.0), '%d:%.1f' % (zone_s[0], float(np.median(dmid[:20]))), '%d:%.1f' % (zone_s[1], float(np.median(dmid[-20:]))), '%d:%.1f' % (ib, side * 2.0)],
               x=[round(float(v - ox), 2) for v in pts[:, 0]], z=[round(float(v - oz), 2) for v in pts[:, 1]],
               s=[int(v) for v in s_arr], d=[round(float(v), 2) for v in lat], length=round(length, 1))
    with open(os.path.join(trackdir, 'pitlane.json'), 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    # limiteur : premier point dont |d| dépasse le muret → dernier
    wallv = P.get('limit_wall', 10.5)
    inside = np.nonzero(np.abs(lat) >= wallv)[0]
    limit = (int(s_arr[inside[0]]), int(s_arr[inside[-1]])) if len(inside) else (zone_s[0], zone_s[1])
    log('pitlane.json : %d points, %.0f m ; |d| max %.1f m ; limiteur s = %d … %d (%.0f s) (%.1fs)' % (len(pts), length, np.abs(lat).max(), limit[0], limit[1], 0, time.time() - t0))
    return dict(path=pts, lat=lat, s=s_arr, zone=zone_s, limit=limit, length=length, entry=(ia, int(ia)), exit=(ib, int(ib)), lane_len=len(idx))


def remove_loops(pts, tol=1.2, min_gap=6):
    """coupe les boucles et éperons du chemin (il repasse à moins de tol m d'un de ses points antérieurs) : un point de guidage dépassé puis recontourné ne doit pas laisser d'épingle"""
    out = []; i = 0; n = len(pts)
    while i < n:
        out.append(pts[i])
        d = np.hypot(*(pts[i + min_gap:] - pts[i]).T) if i + min_gap < n else np.array([])
        j = np.nonzero(d < tol)[0]
        i = (i + min_gap + int(j[-1])) if len(j) else i + 1
        if len(j):
            continue
    return np.array(out)


def keep_clear(smooth, raw, WRr, x0, z0, S, clear=1.7):
    """point lissé si son dégagement au mur est suffisant, sinon point brut ; puis un lissage léger accepté seulement là où il ne rapproche pas du mur"""
    pad = 12.0
    allp = np.concatenate([smooth, raw])
    xa, za = allp[:, 0].min() - pad, allp[:, 1].min() - pad; xb, zb = allp[:, 0].max() + pad, allp[:, 1].max() + pad
    i0, j0 = int(max(0, (xa - x0) / S)), int(max(0, (za - z0) / S)); i1, j1 = int(min(WRr.shape[1], (xb - x0) / S)), int(min(WRr.shape[0], (zb - z0) / S))
    edt = distance_transform_edt(~(WRr[j0:j1, i0:i1] > 0)).astype(np.float32) * S
    def at(P):
        q = np.clip(((P[:, 0] - x0) / S - i0).astype(int), 0, edt.shape[1] - 1); r = np.clip(((P[:, 1] - z0) / S - j0).astype(int), 0, edt.shape[0] - 1)
        return edt[r, q]
    out = np.where((at(smooth) >= clear)[:, None], smooth, raw)
    for _ in range(3):
        Q = out.copy(); Q[1:-1] = 0.25 * out[:-2] + 0.5 * out[1:-1] + 0.25 * out[2:]
        out = np.where((at(Q) >= np.minimum(at(out), clear))[:, None], Q, out)
    return out


def repair_clearance(pts, WRr, x0, z0, S, min_clear=1.9, iters=40, log=print):
    """écarte du mur les points du chemin qui en sont à moins de min_clear m (le lissage peut rapprocher une courbe d'un mur) : descente le long du gradient
    de la distance au mur, déplacement limité à 0,4 m par passe, puis lissage léger"""
    pad = 12.0
    xa, za = pts[:, 0].min() - pad, pts[:, 1].min() - pad; xb, zb = pts[:, 0].max() + pad, pts[:, 1].max() + pad
    i0, j0 = int(max(0, (xa - x0) / S)), int(max(0, (za - z0) / S)); i1, j1 = int(min(WRr.shape[1], (xb - x0) / S)), int(min(WRr.shape[0], (zb - z0) / S))
    wall = WRr[j0:j1, i0:i1] > 0
    edt = distance_transform_edt(~wall).astype(np.float32) * S
    gy, gx = np.gradient(edt)
    def at(A, P):
        q = np.clip(((P[:, 0] - x0) / S - i0).astype(int), 0, A.shape[1] - 1); r = np.clip(((P[:, 1] - z0) / S - j0).astype(int), 0, A.shape[0] - 1)
        return A[r, q]
    P = pts.copy(); worst0 = float(at(edt, P).min())
    for _ in range(iters):
        d = at(edt, P)
        bad = d < min_clear
        if not bad.any():
            break
        g = np.stack([at(gx, P), at(gy, P)], 1); gn = np.linalg.norm(g, axis=1, keepdims=True) + 1e-9
        step = np.minimum(0.4, min_clear - d)[:, None] * (g / gn)
        P[bad] += step[bad]
        # lissage léger le long du chemin pour garder une courbe douce (extrémités fixes)
        Q = P.copy(); Q[1:-1] = 0.25 * P[:-2] + 0.5 * P[1:-1] + 0.25 * P[2:]; P = np.where(bad[:, None] | np.roll(bad, 1)[:, None] | np.roll(bad, -1)[:, None], Q, P)
    worst1 = float(at(edt, P).min())
    log('  dégagement du chemin : distance minimale au mur %.2f → %.2f m' % (worst0, worst1))
    return P


def restore_surface(phys, pit, T, corridor=7.0, log=print):
    """cases « mur » dans le couloir du chemin dont le sol modèle est de l'asphalte : on leur rend leur type (la voie ne doit pas être « objet »)"""
    P = getattr(T, 'PIT'); N = phys['N']
    C = phys['Cglb']; Tg = phys['T']; R = np.stack([-Tg[:, 1], Tg[:, 0]], 1)
    dj = PH.D0 + DSTEP * np.arange(PH.ND)
    pts = pit['path']
    tree = cKDTree(pts)
    # sections concernées : celles dont le centre est à moins de 60 m d'un point du chemin
    cand = np.unique(np.concatenate([np.asarray(v, dtype=int) for v in cKDTree(C).query_ball_point(pts, r=48.0)])).astype(int)
    typ = phys['typ']; gtyp = phys['gtyp']; changed = 0
    wr_ = phys['WR']; r_ = phys['raster']
    for i in cand:
        P_ = C[i][None, :] + dj[:, None] * R[i][None, :]
        d, _ = tree.query(P_)
        px = np.clip(np.floor((P_[:, 0] - r_['x0']) / r_['S']).astype(int), 0, r_['W'] - 1); pz = np.clip(np.floor((P_[:, 1] - r_['z0']) / r_['S']).astype(int), 0, r_['H'] - 1)
        onwall = wr_[pz, px] > 0
        m = (d < corridor) & (typ[i] == 7) & np.isin(gtyp[i], (1, 2, 3, 4, 5)) & (~onwall)
        # la voie elle-même doit être de l'asphalte (une bande d'herbe dans le couloir reste de l'herbe)
        typ[i, m] = gtyp[i, m]; changed += int(m.sum())
        # le muret lui-même est de l'objet : 1 case d'épaisseur reste 7 (onwall) — les cases entre muret et garages sont rendues ci-dessus
    # le grid uint16 doit être régénéré avec les nouveaux types
    rel_cm = phys['rel_cm']
    phys['grid'] = (((rel_cm + 4096) << 3) | typ.astype(np.int32)).astype(np.uint16)
    log('surface des stands : %d cases rendues à leur type de sol (couloir ±%.0f m)' % (changed, corridor))
    return phys['grid']


def drop_posts(S, path, max_len=5.0, dist=2.4):
    """retire les petits segments isolés (poteaux, panneaux, pieds de passerelle : moins de max_len m) à moins de `dist` m du chemin des stands : une voie
    ne doit pas être bloquée par un lampadaire ; les vrais murs (plus longs) restent"""
    L = np.hypot(S[:, 2] - S[:, 0], S[:, 3] - S[:, 1])
    tree = cKDTree(path)
    near = np.zeros(len(S), bool)
    for t in (0.0, 0.5, 1.0):
        d, _ = tree.query(np.stack([S[:, 0] + (S[:, 2] - S[:, 0]) * t, S[:, 1] + (S[:, 3] - S[:, 1]) * t], 1))
        near |= d < dist
    drop = near & (L < max_len)
    return S[~drop], int(drop.sum())


def clip_barriers(S, path, half=3.4, step=0.5):
    """découpe (porte) les segments qui traversent le couloir d'un chemin ; S : (n, 5) x1 z1 x2 z2 type ; renvoie les segments restants"""
    tree = cKDTree(path)
    out = []
    for a in S:
        L = float(np.hypot(a[2] - a[0], a[3] - a[1]))
        m = max(2, int(L / step) + 1)
        t = np.linspace(0, 1, m)
        P = np.stack([a[0] + (a[2] - a[0]) * t, a[1] + (a[3] - a[1]) * t], 1)
        d, _ = tree.query(P)
        inside = d < half
        if not inside.any():
            out.append(a); continue
        k = 0
        while k < m:
            if inside[k]:
                k += 1; continue
            j = k
            while j + 1 < m and not inside[j + 1]:
                j += 1
            if t[j] - t[k] > 0 and (t[j] - t[k]) * L >= 0.4:
                out.append((P[k, 0], P[k, 1], P[j, 0], P[j, 1], a[4]))
            k = j + 1
    return np.array(out, dtype=np.float64)
