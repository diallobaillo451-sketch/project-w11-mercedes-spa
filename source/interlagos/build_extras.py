# -*- coding: utf-8 -*-
"""Réalisme d'Interlagos : public des tribunes (crowd.bin), barrières réelles (barriers.bin), voie des stands (pitlane.json).

Formats = ceux lus par le jeu :
- crowd.bin    : uint32 n, puis n × float32 (x, y, z, lacet) — source/game/src/render/crowd.ts ;
- barriers.bin : en-tête 28 octets (n, nc, x0, z0, C=8 m, gw, réservé), n segments (x1 z1 x2 z2), n types, hachage spatial
                 (clés, décalages, indices) — source/game/src/track/barriers.ts ;
- pitlane.json : {x[], z[], s[], d[], length} — chemin de la voie des stands (s, d = abscisse et écart latéral de la piste,
                 d > 0 à droite dans le sens de course) — source/game/src/track/pitlane.ts.
Tout est en repère jeu : monde du GLB moins l'origine (ligne d'arrivée).
"""
import json, os, struct, time
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.spatial import cKDTree
import interlagos_tables as TB

FILL = 0.8            # taux d'occupation des tribunes


# ───────────────────────────── public ─────────────────────────────
def build_crowd(tm, C, origin, trackdir, log=print):
    """une personne assise tous les ~0,36 m² de marche de tribune (matériau SEATS), 80 % des places, tournée vers la piste"""
    t0 = time.time()
    rng = np.random.default_rng(11)
    tree = cKDTree(C)                                    # C : ligne centrale, repère GLB (X, Z)
    pts = []
    for mat in TB.SEATS:
        if mat not in tm:
            continue
        tris, ny, ar = tm[mat]
        ok = ny > 0.85                                   # marches horizontales (les contremarches verticales ne portent pas de places)
        tris, ar = tris[ok], ar[ok]
        for t, a in zip(tris, ar):
            k = int(a / 0.36)
            k += 1 if rng.random() < (a / 0.36 - k) else 0
            if k <= 0:
                continue
            u = rng.random((k, 2)); f = u.sum(1) > 1; u[f] = 1 - u[f]
            pts.append(t[0] + u[:, :1] * (t[1] - t[0]) + u[:, 1:] * (t[2] - t[0]))
    P = np.concatenate(pts)
    cell = np.floor(P[:, [0, 2]] / 0.42).astype(np.int64)  # pas deux personnes à moins de 0,42 m
    _, keep = np.unique(cell, axis=0, return_index=True)
    P = P[np.sort(keep)]
    P = P[rng.random(len(P)) < FILL]
    d, i = tree.query(P[:, [0, 2]])
    to = C[i] - P[:, [0, 2]]
    to /= np.linalg.norm(to, axis=1)[:, None] + 1e-9
    yaw = np.arctan2(to[:, 0], -to[:, 1])                # le jeu oriente par (π − lacet) : visage = (sin lacet, −cos lacet)
    out = np.stack([P[:, 0] - origin[0], P[:, 1] - origin[1], P[:, 2] - origin[2], yaw], 1).astype(np.float32)
    path = os.path.join(trackdir, 'crowd.bin')
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(out))); f.write(out.tobytes())
    log('public : %d personnes, %.1f Ko (%.1fs)' % (len(out), os.path.getsize(path) / 1024, time.time() - t0))
    return len(out)


# ───────────────────────────── barrières ─────────────────────────────
def _footprints(tm, C, maxd=55.0):
    """segments au sol (x1 z1 x2 z2, repère GLB) des surfaces verticales des matériaux de mur, dédoublonnés, avec leur type"""
    tree = cKDTree(C)
    seg = {}
    for mat in TB.WALL_PRIORITY:                         # du moins au plus prioritaire : un type plus prioritaire écrase l'autre
        if mat not in tm:
            continue
        tris, ny, _ar = tm[mat]
        hh = tris[:, :, 1].max(1) - tris[:, :, 1].min(1)
        ok = (np.abs(ny) < 0.5) & (hh >= 0.3)
        P = tris[ok][:, :, [0, 2]]
        if len(P) == 0:
            continue
        d01 = np.linalg.norm(P[:, 0] - P[:, 1], axis=1); d12 = np.linalg.norm(P[:, 1] - P[:, 2], axis=1); d02 = np.linalg.norm(P[:, 0] - P[:, 2], axis=1)
        m0 = (d01 >= d12) & (d01 >= d02); m1 = (~m0) & (d12 >= d02)
        A = np.where(m0[:, None], P[:, 0], np.where(m1[:, None], P[:, 1], P[:, 0]))
        B = np.where(m0[:, None], P[:, 1], np.where(m1[:, None], P[:, 2], P[:, 2]))
        L = np.linalg.norm(B - A, axis=1)
        dd, _ = tree.query((A + B) / 2)
        good = (L > 0.05) & (dd < maxd)
        kind = TB.BARRIER_KIND[mat]
        for a, b in zip(A[good], B[good]):
            qa = (int(round(a[0] / 0.05)), int(round(a[1] / 0.05))); qb = (int(round(b[0] / 0.05)), int(round(b[1] / 0.05)))
            if qa > qb:
                qa, qb = qb, qa; a, b = b, a
            seg[(qa, qb)] = (a[0], a[1], b[0], b[1], kind)
    return np.array(list(seg.values()), dtype=np.float64)


def build_barriers(tm, phys, mask_info, origin, trackdir, log=print, keep_clear=None):
    """keep_clear : points (x, z, repère GLB) à garder libres de tout mur virtuel (axe de la voie des stands, à 3,5 m)"""
    t0 = time.time()
    clear_tree = cKDTree(keep_clear) if keep_clear is not None else None
    C = phys['Cglb']
    S = _footprints(tm, C)
    log('barrières : %d segments bruts' % len(S))
    # 1. jamais de mur sur la chaussée : on retire tout segment qui touche l'emprise de la piste (dilatée de 0,5 m)
    mk = cv2.dilate(mask_info['mask'], np.ones((3, 3), np.uint8)); ms = mask_info['S']
    def hit(X, Z):
        px = np.clip(np.floor((X - mask_info['x0']) / ms).astype(int), 0, mk.shape[1] - 1)
        pz = np.clip(np.floor((Z - mask_info['z0']) / ms).astype(int), 0, mk.shape[0] - 1)
        return mk[pz, px] > 0
    bad = np.zeros(len(S), bool)
    for t in np.linspace(0, 1, 6):
        bad |= hit(S[:, 0] + (S[:, 2] - S[:, 0]) * t, S[:, 1] + (S[:, 3] - S[:, 1]) * t)
    removed = int(bad.sum())
    S = S[~bad]
    # 2. garde-fou : le contour « premier mur » (wallL / wallR) sert de barrière continue là où le modèle n'a pas de mur
    N = phys['N']; T = phys['T']; R = np.stack([-T[:, 1], T[:, 0]], 1)
    virt = []
    ctree = cKDTree(C)
    for wall, sg in ((phys['wallR'], 1.0), (phys['wallL'], -1.0)):
        wall = np.minimum(wall, 36.0)                    # au-delà, la courbe décalée se replie dans les épingles
        P = C + sg * wall[:, None] * R
        dn, _ = ctree.query(P)
        okp = dn >= wall - 1.5                           # à l'intérieur d'une épingle la courbe décalée se replie : on l'ignore
        if clear_tree is not None:                       # jamais de mur virtuel en travers de la voie des stands
            okp &= clear_tree.query(P)[0] > 6.0
        for i in range(0, N, 2):
            j = (i + 2) % N
            if okp[i] and okp[j] and (clear_tree is None or clear_tree.query(((P[i] + P[j]) / 2)[None])[0][0] > 6.0) and not hit(np.array([P[i, 0], P[j, 0], (P[i, 0] + P[j, 0]) / 2]), np.array([P[i, 1], P[j, 1], (P[i, 1] + P[j, 1]) / 2])).any():
                virt.append((P[i, 0], P[i, 1], P[j, 0], P[j, 1], 3))
    S = np.concatenate([S, np.array(virt, dtype=np.float64)])
    n = len(S)
    log('barrières : %d retirés (sur la piste), %d virtuels, %d au total' % (removed, len(virt), n))
    S[:, 0] -= origin[0]; S[:, 2] -= origin[0]; S[:, 1] -= origin[2]; S[:, 3] -= origin[2]
    seg = S[:, :4].astype(np.float32); kind = S[:, 4].astype(np.uint8)
    # hachage spatial 8 m, marge 1,6 m
    CS = 8.0; mg = 1.6
    x0 = float(np.floor(min(seg[:, 0].min(), seg[:, 2].min()) / CS) * CS - CS); z0 = float(np.floor(min(seg[:, 1].min(), seg[:, 3].min()) / CS) * CS - CS)
    gw = int(np.ceil((max(seg[:, 0].max(), seg[:, 2].max()) - x0) / CS)) + 3
    cells = {}
    for k in range(n):
        x1, z1, x2, z2 = (float(v) for v in seg[k])
        L = max(abs(x2 - x1), abs(z2 - z1))
        m = max(2, int(L / 2.0) + 2)
        keys = set()
        for t in np.linspace(0, 1, m):
            px = x1 + (x2 - x1) * t; pz = z1 + (z2 - z1) * t
            for ox in (-mg, mg):
                for oz in (-mg, mg):
                    gx = int(np.floor((px + ox - x0) / CS)); gy = int(np.floor((pz + oz - z0) / CS))
                    if gx >= 0 and gy >= 0:
                        keys.add(gy * gw + gx)
        for key in keys:
            cells.setdefault(key, []).append(k)
    ks = np.array(sorted(cells), dtype=np.uint32)
    off = np.zeros(len(ks) + 1, dtype=np.uint32)
    idx = []
    for a, key in enumerate(ks):
        lst = cells[int(key)]
        idx.extend(lst); off[a + 1] = off[a] + len(lst)
    idx = np.array(idx, dtype=np.uint32)
    path = os.path.join(trackdir, 'barriers.bin')
    with open(path, 'wb') as f:
        f.write(struct.pack('<IIfffII', n, len(ks), x0, z0, CS, gw, 0))
        f.write(seg.tobytes()); f.write(kind.tobytes()); f.write(b'\0' * ((4 - n % 4) % 4))
        f.write(ks.tobytes()); f.write(off.tobytes()); f.write(idx.tobytes())
    cnt = np.diff(off)
    log('barrières : %d cellules, %.1f segments/cellule (max %d), %.0f Ko (%.1fs)' % (len(ks), cnt.mean(), cnt.max(), os.path.getsize(path) / 1024, time.time() - t0))
    return dict(n=n, seg=seg, kind=kind)


# ───────────────────────────── voie des stands ─────────────────────────────
def _lane_runs(mats_row, dj, ja, jb, minw):
    on = mats_row[ja:jb] == 90
    out = []; st = None
    for k in range(len(on) + 1):
        v = on[k] if k < len(on) else False
        if v and st is None:
            st = k
        if not v and st is not None:
            w = (k - st) * 0.25
            if w >= minw:
                out.append((dj[ja + st], dj[ja + k - 1], w))      # (bord extérieur, bord intérieur, largeur) ; d croît vers la piste
            st = None
    return out


def build_pitlane(phys, trackdir, log=print):
    """axe de la voie rapide (asphalte M90 hors piste, à gauche) suivi station par station, puis raccordé à la piste aux deux bouts"""
    t0 = time.time()
    mats = phys['mats']; N = phys['N']; C = phys['Cglb']; T = phys['T']; tm = phys['tm']
    R = np.stack([-T[:, 1], T[:, 0]], 1)
    ox, oy, oz = phys['origin']
    dj = -45.0 + 0.25 * np.arange(mats.shape[1])
    ja = int((-44.0 + 45.0) / 0.25); jb = int((-6.5 + 45.0) / 0.25)
    # début : première station (à partir de 3700 m) où une bande ≥ 4 m touche la piste (bord intérieur à moins de 9,6 m de l'axe)
    s_e = None
    for k in range(int(0.86 * N), N + int(0.35 * N)):
        i = k % N
        r = [x for x in _lane_runs(mats[i], dj, ja, jb, 4.0) if x[1] >= -9.6]
        if r:
            s_e = k; break
    if s_e is None:
        raise SystemExit('entrée de la voie des stands introuvable')
    # suivi continu vers l'avant
    ser = []; d_prev = None; lost = 0; k = s_e
    while k < s_e + int(0.5 * N):
        i = k % N
        r = _lane_runs(mats[i], dj, ja, jb, 3.0)
        if d_prev is not None:
            r = [x for x in r if abs((x[1] - min(x[2], 6.2) / 2) - d_prev) <= 3.6]
        elif r:
            r = [x for x in r if x[1] >= -9.6]
        if not r:
            lost += 1
            if lost >= 3:
                break
            k += 1; continue
        lost = 0
        best = min(r, key=lambda x: abs(x[1]) if d_prev is None else abs((x[1] - min(x[2], 6.2) / 2) - d_prev))
        d_c = best[1] - min(best[2], 6.2) / 2                 # axe de la voie rapide (≤ 6,2 m de large), même si la bande fusionne avec l'aire des garages
        if k > s_e + 400 and best[1] > -7.2:                  # la bande rejoint le bord de la piste : fin de la voie
            break
        ser.append((k, d_c)); d_prev = d_c; k += 1
    ks = np.array([a for a, _ in ser], float); ds_ = np.array([b for _, b in ser], float)
    s_x = int(ks[-1])
    ds_ = median_filter(ds_, 9, mode='nearest'); ds_ = gaussian_filter1d(ds_, 4.0, mode='nearest')
    # raccord à la piste : 70 m en entrée, 45 m en sortie, loi lisse
    def smooth(t): return t * t * (3 - 2 * t)
    LIN, LOUT = 70, 45
    k_in = np.arange(s_e - LIN, s_e); d_in = -1.5 + (ds_[0] + 1.5) * smooth((k_in - (s_e - LIN)) / LIN)
    k_out = np.arange(s_x + 1, s_x + 1 + LOUT); d_out = ds_[-1] + (-1.5 - ds_[-1]) * smooth((k_out - s_x) / LOUT)
    K = np.concatenate([k_in, ks, k_out]); D = np.concatenate([d_in, ds_, d_out])
    idx = (K.astype(int)) % N
    P = C[idx] + D[:, None] * R[idx]                          # repère GLB
    # sur-échantillonnage 2 m le long du chemin
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1); cum = np.r_[0, np.cumsum(seg)]
    u = np.arange(0, cum[-1], 2.0); u = np.r_[u, cum[-1]]
    X = np.interp(u, cum, P[:, 0]); Z = np.interp(u, cum, P[:, 1])
    Sk = np.interp(u, cum, K); Dk = np.interp(u, cum, D)
    path = dict(x=[round(float(v - ox), 2) for v in X], z=[round(float(v - oz), 2) for v in Z],
                s=[int(round(v)) % N for v in Sk], d=[round(float(v), 2) for v in Dk], length=round(float(cum[-1]), 1))
    with open(os.path.join(trackdir, 'pitlane.json'), 'w') as f:
        json.dump(path, f, separators=(',', ':'))
    # étendue du muret des stands (M62 / M19 / M83) → zone de limitation à 80 km/h
    tree = cKDTree(C); ws = []
    for m in (62, 19):
        if m in tm:
            c = tm[m][0].mean(1)[:, [0, 2]]
            dd, ii = tree.query(c); ws.append(ii[dd < 40])
    wi = np.concatenate(ws)
    off = ((wi - 0 + N // 2) % N) - N // 2                    # centré sur la ligne d'arrivée (indice 0)
    wall_a, wall_b = int(off.min()) % N, int(off.max())
    zone = dict(entry_s=int(s_e) % N, exit_s=int(s_x) % N, wall_from=wall_a, wall_to=wall_b, limitFromS=(wall_a - 15) % N, limitToS=(wall_b + 10) % N)
    log('voie des stands : entrée s=%d, sortie s=%d, longueur %.0f m, muret de s=%d à s=%d → limite 80 km/h de s=%d à s=%d (%.1fs)' %
        (zone['entry_s'], zone['exit_s'], path['length'], wall_a, wall_b, zone['limitFromS'], zone['limitToS'], time.time() - t0))
    return zone, path
