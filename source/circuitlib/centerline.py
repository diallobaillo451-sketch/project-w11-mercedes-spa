# -*- coding: utf-8 -*-
"""Ligne centrale fermée d'un circuit à partir de l'emprise de son asphalte.

Les modèles « layout » ont plusieurs routes dans le même asphalte (voie des stands, routes de liaison, parkings). Le squelette
de l'emprise est donc un GRAPHE, pas une boucle : on le parcourt par plus courts chemins entre des points de passage donnés dans
l'ordre de course (coordonnées du modèle). Le coût d'un pas est divisé par la demi-largeur locale, ce qui fait préférer la piste
(large) aux chemins étroits quand deux routes se valent.
"""
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d, distance_transform_edt
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from glbio import paint_mask, zhang_suen, resample_closed


def skeletonize(mask_bool):
    try:
        from skimage.morphology import skeletonize as _sk
        return _sk(mask_bool)
    except Exception:                                     # scikit-image absent : Zhang-Suen (numpy pur, plus lent)
        return zhang_suen(mask_bool)


def road_mask(tris, S=0.5, margin=40.0, open_m=3.0, close_px=9, min_area_m2=400.0):
    """masque d'asphalte (uint8 0/255) + repère ; ouverture morphologique pour retirer les sentiers plus étroits que `open_m`"""
    allp = tris[:, :, [0, 2]].reshape(-1, 2)
    x0 = np.floor(allp[:, 0].min() / 10) * 10 - margin; z0 = np.floor(allp[:, 1].min() / 10) * 10 - margin
    x1 = np.ceil(allp[:, 0].max() / 10) * 10 + margin; z1 = np.ceil(allp[:, 1].max() / 10) * 10 + margin
    W = int((x1 - x0) / S); H = int((z1 - z0) / S)
    m = paint_mask(tris, x0, z0, W, H, S)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_px, close_px))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k)
    if open_m > 0:
        d = max(3, int(round(open_m / S)) | 1)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (d, d)))
    n, lab, stats, _ = cv2.connectedComponentsWithStats((m > 0).astype(np.uint8), connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] * S * S >= min_area_m2
    m = (keep[lab] * 255).astype(np.uint8)
    return m, dict(x0=x0, z0=z0, S=S, W=W, H=H)


def build_graph(skel, dt, S):
    """graphe 8-voisins des pixels du squelette ; coût = longueur / demi-largeur locale (m)"""
    ys, xs = np.nonzero(skel)
    idx = -np.ones(skel.shape, np.int64)
    idx[ys, xs] = np.arange(len(ys))
    rows, cols, cost = [], [], []
    hw = np.maximum(dt[ys, xs] * S, 1.0)
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        y2 = ys + dy; x2 = xs + dx
        ok = (y2 >= 0) & (y2 < skel.shape[0]) & (x2 >= 0) & (x2 < skel.shape[1])
        a = np.nonzero(ok)[0]
        b = idx[y2[a], x2[a]]
        good = b >= 0
        a, b = a[good], b[good]
        L = np.hypot(dy, dx) * S
        c = L / ((hw[a] + hw[b]) * 0.5)
        rows += [a, b]; cols += [b, a]; cost += [c, c]
    n = len(ys)
    G = coo_matrix((np.concatenate(cost), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()
    return G, np.stack([xs, ys], 1).astype(float), hw


def route(G, XY, via_px, hw=None, min_hw=4.5, log=print):
    """plus courts chemins successifs entre points de passage (pixels), boucle fermée ; renvoie la liste des indices de nœuds.
    Un point de passage s'accroche au pixel du squelette le plus proche dont la demi-largeur locale est ≥ min_hw m : jamais sur un éperon ou une route étroite."""
    if hw is not None:
        good = np.nonzero(hw >= min_hw)[0]
        tree = cKDTree(XY[good]); remap = good
    else:
        tree = cKDTree(XY); remap = np.arange(len(XY))
    nodes = []
    for p in via_px:
        d, j = tree.query(p)
        j = int(remap[j])
        nodes.append(int(j))
        if d * 1.0 > 40:
            log('  ! point de passage à %.0f px du squelette : %s' % (d, p))
    path = []
    for a, b in zip(nodes, nodes[1:] + nodes[:1]):
        dist, pred = dijkstra(G, directed=False, indices=a, return_predecessors=True)
        if not np.isfinite(dist[b]):
            raise SystemExit('aucun chemin entre deux points de passage consécutifs (squelette non connexe)')
        seg = [b]
        while seg[-1] != a:
            seg.append(int(pred[seg[-1]]))
        seg = seg[::-1]
        path += seg[:-1]
    return path


def centerline_from_route(path, XY, x0, z0, S, sigma=2.5, step=1.0):
    P = XY[path]
    XZ = np.stack([x0 + (P[:, 0] + 0.5) * S, z0 + (P[:, 1] + 0.5) * S], 1)
    R, _ = resample_closed(XZ, 0.5)
    Sm = np.stack([gaussian_filter1d(R[:, 0], sigma / 0.5, mode='wrap'), gaussian_filter1d(R[:, 1], sigma / 0.5, mode='wrap')], 1)
    C, L = resample_closed(Sm, step)
    return C, L


def turning(C):
    Tg = np.roll(C, -1, axis=0) - np.roll(C, 1, axis=0)
    th = np.unwrap(np.arctan2(Tg[:, 1], Tg[:, 0]))
    return float(th[-1] - th[0])        # > 0 : sens horaire en vue de dessus (X droite, Z bas)


def self_overlap(C, min_sep_m=6.0, min_gap_idx=120, step=1.0):
    """points de la ligne qui repassent à moins de min_sep_m d'un point éloigné de plus de min_gap_idx stations (boucle qui se recoupe)"""
    tree = cKDTree(C)
    N = len(C)
    bad = 0
    for i, nb in enumerate(tree.query_ball_point(C, r=min_sep_m)):
        for j in nb:
            g = abs(i - j); g = min(g, N - g)
            if g > min_gap_idx:
                bad += 1; break
    return bad


def trace_loop(skel, S, x0, z0):
    """boucle fermée simple (tous les pixels de degré 2) : parcours de proche en proche ; renvoie la polyligne (X, Z) du modèle"""
    ys, xs = np.nonzero(skel)
    XY = np.stack([xs, ys], 1).astype(float)
    tree = cKDTree(XY)
    n = len(XY)
    nbrs = [[j for j in tree.query_ball_point(XY[i], r=1.5) if j != i] for i in range(n)]
    order = [0]; prev = -1; cur = 0
    seen = np.zeros(n, bool); seen[0] = True
    while True:
        nxt = [j for j in nbrs[cur] if not seen[j]]
        if not nxt:
            break
        # préfère le voisin direct (4-connexe) puis la diagonale
        nxt.sort(key=lambda j: np.hypot(*(XY[j] - XY[cur])))
        j = nxt[0]
        seen[j] = True; order.append(j); cur = j
    if seen.sum() < 0.98 * n:
        raise SystemExit('squelette non réduit à une boucle simple : %d / %d pixels parcourus' % (seen.sum(), n))
    P = XY[order]
    return np.stack([x0 + (P[:, 0] + 0.5) * S, z0 + (P[:, 1] + 0.5) * S], 1)


def smooth_closed(XZ, sigma=2.5, step=1.0):
    R, _ = resample_closed(XZ, 0.5)
    Sm = np.stack([gaussian_filter1d(R[:, 0], sigma / 0.5, mode='wrap'), gaussian_filter1d(R[:, 1], sigma / 0.5, mode='wrap')], 1)
    return resample_closed(Sm, step)
