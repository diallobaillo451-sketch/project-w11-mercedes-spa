# -*- coding: utf-8 -*-
"""Réalisme d'un circuit : barrières réelles (barriers.bin) et public des tribunes (crowd.bin).

Formats = ceux lus par le jeu :
- crowd.bin    : uint32 n, puis n × float32 (x, y, z, lacet) — voir source/game/src/render/crowd.ts ;
- barriers.bin : en-tête 28 octets (n, nc, x0, z0, C=8 m, gw, réservé), n segments (x1 z1 x2 z2), n types, hachage spatial
                 (clés, décalages, indices) — voir source/game/src/track/barriers.ts.
Types de barrière : 1 pneus · 2 rail · 3 béton · 4 objet. Tout est en repère jeu : monde du GLB moins l'origine (ligne de départ).

Tables du circuit utilisées : T.BARRIER_KIND {matériau: type}, T.WALL_PRIORITY (du moins au plus prioritaire), T.SEATS (facultatif).
"""
import os, struct, time
import numpy as np
import cv2
from scipy.spatial import cKDTree


def build_crowd(tm, C, origin, trackdir, T, log=print):
    """une personne assise tous les ~0,36 m² de marche de tribune (matériau T.SEATS), tournée vers la piste"""
    t0 = time.time()
    rng = np.random.default_rng(11)
    tree = cKDTree(C)                                    # C : ligne centrale, repère GLB (X, Z)
    pts = []
    for mat in getattr(T, 'SEATS', ()):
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
    if not pts:
        return 0
    P = np.concatenate(pts)
    cell = np.floor(P[:, [0, 2]] / 0.42).astype(np.int64)    # éclaircissement : pas deux personnes à moins de 0,42 m
    _, keep = np.unique(cell, axis=0, return_index=True)
    P = P[np.sort(keep)]
    d, i = tree.query(P[:, [0, 2]])
    to = C[i] - P[:, [0, 2]]
    to /= np.linalg.norm(to, axis=1)[:, None] + 1e-9
    yaw = np.arctan2(to[:, 0], -to[:, 1])                # le jeu oriente par (π − lacet) : visage = (sin lacet, −cos lacet)
    out = np.stack([P[:, 0] - origin[0], P[:, 1] - origin[1], P[:, 2] - origin[2], yaw], 1).astype(np.float32)
    with open(os.path.join(trackdir, 'crowd.bin'), 'wb') as f:
        f.write(struct.pack('<I', len(out))); f.write(out.tobytes())
    log('public : %d personnes, %.1f Ko (%.1fs)' % (len(out), os.path.getsize(os.path.join(trackdir, 'crowd.bin')) / 1024, time.time() - t0))
    return len(out)


def footprints(walls, C, T, maxd=55.0):
    """segments au sol (x1 z1 x2 z2 type, repère GLB) des surfaces verticales posées au sol (phys['walls_by_mat']), dédoublonnés"""
    tree = cKDTree(C)
    seg = {}
    for mat in T.WALL_PRIORITY:                          # du moins au plus prioritaire : un type plus prioritaire écrase l'autre
        if mat not in walls:
            continue
        P = walls[mat][:, :, [0, 2]]
        if len(P) == 0:
            continue
        d01 = np.linalg.norm(P[:, 0] - P[:, 1], axis=1); d12 = np.linalg.norm(P[:, 1] - P[:, 2], axis=1); d02 = np.linalg.norm(P[:, 0] - P[:, 2], axis=1)
        m0 = (d01 >= d12) & (d01 >= d02); m1 = (~m0) & (d12 >= d02)
        A = np.where(m0[:, None], P[:, 0], np.where(m1[:, None], P[:, 1], P[:, 0]))
        B = np.where(m0[:, None], P[:, 1], np.where(m1[:, None], P[:, 2], P[:, 2]))
        L = np.linalg.norm(B - A, axis=1)
        dd, _ = tree.query((A + B) / 2)
        good = (L > 0.05) & (dd < getattr(T, 'BARRIER_MAXD', {}).get(mat, maxd))
        kind = T.BARRIER_KIND[mat]
        for a, b in zip(A[good], B[good]):
            qa = (int(round(a[0] / 0.05)), int(round(a[1] / 0.05))); qb = (int(round(b[0] / 0.05)), int(round(b[1] / 0.05)))
            if qa > qb:
                qa, qb = qb, qa; a, b = b, a
            seg[(qa, qb)] = (a[0], a[1], b[0], b[1], kind)
    return np.array(list(seg.values()), dtype=np.float64)


def merge_chains(S, tol=0.12, ang_deg=3.0):
    """fusionne les segments d'un même type mis bout à bout et alignés (écart ≤ tol m, angle ≤ ang_deg) : un mur de 1 000 panneaux → quelques segments"""
    if len(S) == 0:
        return S
    out = []
    cosmin = np.cos(np.radians(ang_deg))
    for kind in np.unique(S[:, 4]):
        K = S[S[:, 4] == kind]
        n = len(K)
        q = lambda x, z: (int(round(x * 20)), int(round(z * 20)))            # 5 cm
        ends = {}
        for i in range(n):
            ends.setdefault(q(K[i, 0], K[i, 1]), []).append((i, 0)); ends.setdefault(q(K[i, 2], K[i, 3]), []).append((i, 1))
        used = np.zeros(n, bool)
        for i0 in range(n):
            if used[i0]:
                continue
            used[i0] = True
            a = np.array([K[i0, 0], K[i0, 1]]); b = np.array([K[i0, 2], K[i0, 3]])
            for side in (0, 1):                                                  # 0 : on prolonge au-delà de b ; 1 : au-delà de a
                while True:
                    tip, base = (b, a) if side == 0 else (a, b)
                    dv = tip - base; dl = np.hypot(*dv)
                    if dl < 1e-9:
                        break
                    dv = dv / dl
                    best = None; bestc = cosmin
                    for j, e in ends.get(q(tip[0], tip[1]), []):
                        if used[j]:
                            continue
                        far = np.array([K[j, 2], K[j, 3]]) if e == 0 else np.array([K[j, 0], K[j, 1]])
                        v = far - tip; vl = np.hypot(*v)
                        if vl < 1e-9:
                            continue
                        c = float(np.dot(v / vl, dv))
                        if c < bestc:
                            continue
                        # écart du nouveau point à la droite (base → tip)
                        dev = abs((far[0] - base[0]) * dv[1] - (far[1] - base[1]) * dv[0])
                        if dev > tol:
                            continue
                        best = (j, far); bestc = c
                    if best is None:
                        break
                    used[best[0]] = True
                    if side == 0:
                        b = best[1]
                    else:
                        a = best[1]
            out.append((a[0], a[1], b[0], b[1], kind))
    return np.array(out, dtype=np.float64)


def drop_under(S, soft, hard, dist=0.9):
    """retire les segments de type `soft` (ex. grillage = 4) qui longent de près un segment de type `hard` (ex. mur béton = 3) : le mur porte la collision"""
    A = S[S[:, 4] == soft]; Hd = S[S[:, 4] == hard]
    if len(A) == 0 or len(Hd) == 0:
        return S
    tree = cKDTree(_densify(Hd, 0.4))
    keep = np.ones(len(A), bool)
    P = np.stack([np.stack([A[:, 0] + (A[:, 2] - A[:, 0]) * t, A[:, 1] + (A[:, 3] - A[:, 1]) * t], 1) for t in (0.0, 0.5, 1.0)])
    d = np.stack([tree.query(p)[0] for p in P])
    keep = d.max(0) > dist
    return np.concatenate([S[S[:, 4] != soft], A[keep]])


def _densify(S, step=0.5):
    pts = []
    for a in S:
        L = float(np.hypot(a[2] - a[0], a[3] - a[1]))
        m = max(2, int(L / step) + 1)
        t = np.linspace(0, 1, m)[:, None]
        pts.append(np.hstack([a[0] + (a[2] - a[0]) * t, a[1] + (a[3] - a[1]) * t]))
    return np.concatenate(pts) if pts else np.zeros((0, 2))


def build_barriers(tm, phys, T, origin, trackdir, pit=None, skip_virtual=None, log=print):
    """barriers.bin : barrières réelles + garde-fou virtuel (contour « premier mur ») là où aucune barrière réelle n'existe.
    skip_virtual(i) -> bool : stations où le garde-fou virtuel de droite est retiré (zone des stands : les vrais murs suffisent)"""
    t0 = time.time()
    C = phys['Cglb']
    S = footprints(phys['walls_by_mat'], C, T)
    log('barrières : %d segments bruts' % len(S))
    for soft, hard in getattr(T, 'DROP_UNDER', ()):
        n0 = len(S); S = drop_under(S, soft, hard)
        log('barrières : %d segments de type %d retirés (portés par un type %d)' % (n0 - len(S), soft, hard))
    n0 = len(S); S = merge_chains(S)
    log('barrières : fusion des chaînes alignées %d → %d segments' % (n0, len(S)))
    if pit is not None:
        # portes : le couloir d'entrée et celui de sortie de la voie des stands sont dégagés (le muret des stands reste entier)
        from pit import clip_barriers
        P_ = pit['path']; ia, ib = pit['zone']
        N_ = phys['N']
        sp = pit['s']
        tail = getattr(T, 'PIT', {}).get('gate_tail', 0); head = getattr(T, 'PIT', {}).get('gate_head', 0)
        zone = ((sp - (ia + head)) % N_ <= ((ib - tail) - (ia + head)) % N_)    # points de la voie rapide (derrière le muret), hors extrémités élargies en portes
        gate_pts = P_[~zone]
        gate_pts_keep = gate_pts
        if skip_virtual is None:
            pit_side = getattr(T, 'PIT', {}).get('side', 1)
            def skip_virtual(i, sg, _a=ia, _b=ib, _n=N_, _side=pit_side):
                return sg == _side and (i - _a) % _n <= (_b - _a) % _n

    # 1. jamais de mur sur la chaussée : on retire tout segment qui touche l'emprise de la piste (dilatée de 0,5 m)
    mi = phys['mask_info']
    mk = cv2.dilate(mi['mask'], np.ones((3, 3), np.uint8)); ms = mi['S']
    ctree0 = cKDTree(C); Tg0 = phys['T']; R0 = np.stack([-Tg0[:, 1], Tg0[:, 0]], 1)
    def hit(X, Z):
        px = np.clip(np.floor((X - mi['x0']) / ms).astype(int), 0, mk.shape[1] - 1)
        pz = np.clip(np.floor((Z - mi['z0']) / ms).astype(int), 0, mk.shape[0] - 1)
        on_mask = mk[pz, px] > 0
        P = np.stack([X, Z], 1); dd, ii = ctree0.query(P)
        lat = np.einsum('ij,ij->i', P - C[ii], R0[ii])
        in_track = (dd < 25) & (lat > -phys['wl'][ii] + 0.35) & (lat < phys['wr'][ii] - 0.35)
        return in_track if getattr(T, 'SPLIT_BY_WALLS', False) else (on_mask | in_track)
    bad = np.zeros(len(S), bool)
    for t in np.linspace(0, 1, 6):
        bad |= hit(S[:, 0] + (S[:, 2] - S[:, 0]) * t, S[:, 1] + (S[:, 3] - S[:, 1]) * t)
    removed = int(bad.sum())
    S = S[~bad]
    # 2. garde-fou virtuel : le contour « premier mur » (wallL / wallR) comble les trous, sauf là où une vraie barrière existe déjà
    N = phys['N']; Tg = phys['T']; R = np.stack([-Tg[:, 1], Tg[:, 0]], 1)
    real_pts = cKDTree(_densify(S)) if len(S) else None
    virt = []
    ctree = cKDTree(C)
    for wall, sg in ((phys['wallR'], 1.0), (phys['wallL'], -1.0)):
        wall = np.minimum(wall, 36.0)                    # au-delà, la courbe décalée se replie dans les épingles
        P = C + sg * wall[:, None] * R
        dn, _ = ctree.query(P)
        okp = dn >= wall - 1.5                           # à l'intérieur d'une épingle la courbe décalée se replie : points incohérents écartés
        for i in range(0, N, 2):
            j = (i + 2) % N
            if skip_virtual is not None and skip_virtual(i, sg):
                continue
            if not (okp[i] and okp[j]):
                continue
            mid = (P[i] + P[j]) / 2
            if hit(np.array([P[i, 0], P[j, 0], mid[0]]), np.array([P[i, 1], P[j, 1], mid[1]])).any():
                continue
            if real_pts is not None:
                d, _ = real_pts.query(np.array([P[i], mid, P[j]]))
                if d.max() < 1.2:                        # une vraie barrière couvre déjà ce tronçon
                    continue
            virt.append((P[i, 0], P[i, 1], P[j, 0], P[j, 1], 3))
    if virt:
        S = np.concatenate([S, np.array(virt, dtype=np.float64)])
    if pit is not None:
        from pit import clip_barriers
        from pit import drop_posts
        n0 = len(S); S = clip_barriers(S, gate_pts_keep, half=getattr(T, 'PIT', {}).get('gate_half', 3.6))
        log('barrières : portes d\'entrée/sortie des stands, %d → %d segments' % (n0, len(S)))
        S, nposts = drop_posts(S, pit['path'])
        log('barrières : %d petits segments (poteaux, pieds de passerelle) retirés le long de la voie des stands' % nposts)
    n = len(S)
    log('barrières : %d retirés (sur la piste), %d virtuels, %d au total' % (removed, len(virt), n))
    # 3. repère jeu
    S[:, 0] -= origin[0]; S[:, 2] -= origin[0]; S[:, 1] -= origin[2]; S[:, 3] -= origin[2]
    seg = S[:, :4].astype(np.float32); kind = S[:, 4].astype(np.uint8)
    # 4. hachage spatial 8 m, marge 1,6 m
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
    with open(os.path.join(trackdir, 'barriers.bin'), 'wb') as f:
        f.write(struct.pack('<IIfffII', n, len(ks), x0, z0, CS, gw, 0))
        f.write(seg.tobytes()); f.write(kind.tobytes()); f.write(b'\0' * ((4 - n % 4) % 4))
        f.write(ks.tobytes()); f.write(off.tobytes()); f.write(idx.tobytes())
    size = os.path.getsize(os.path.join(trackdir, 'barriers.bin'))
    cnt = np.diff(off)
    kc = np.bincount(kind, minlength=5)
    log('barrières : %d cellules, %.1f segments/cellule (max %d), %.0f Ko ; types pneus/rail/béton/objet = %d/%d/%d/%d (%.1fs)' % (len(ks), cnt.mean(), cnt.max(), size / 1024, kc[1], kc[2], kc[3], kc[4], time.time() - t0))
    return n
