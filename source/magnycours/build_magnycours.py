# -*- coding: utf-8 -*-
"""Circuit de Nevers Magny-Cours (Grand Prix, 2019 layout) : GLB → circuit jouable.

    python3 build_magnycours.py <modele.glb> <dossier_sortie> [--only physics|extras|scene] [--analyze] [--debug-centerline]

Produit dans <dossier_sortie> :
    track_magnycours/   surface.json, surface.bin, grassmask.bin, barriers.bin, pitlane.json     (physique, collisions, stands)
    assets/magnycours/  tiles.json, base.gltf, tNN.gltf/.bin, tex/*.webp                          (scène 3D en tuiles)

Même méthode que source/sepang/ et source/marina/ (lecteur GLB sans dépendance 3D, tables explicites, matériaux jamais renommés) ; le public est celui du
modèle (≈ 115 000 silhouettes en cartes à découpe) : pas de crowd.bin.
"""
import json, os, sys, time
import numpy as np
import cv2
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'circuitlib'))
sys.path.insert(0, HERE)

from glbio import Glb, triangles_by_material
import centerline as CL
import physics as PH
import extras as EX
import pit as PT
import scene as SC
import magnycours_tables as T


def log(*a):
    print(*a, flush=True)


def build_centerline(tm, debug_png=None):
    """masque d'asphalte (piste + lignes) → squelette → boucle par plus courts chemins entre T.WAYPOINTS (sens de course), départ à T.START_XZ"""
    S = 0.5
    tris = np.concatenate([tm[m][0][tm[m][1] > 0.5] for m in T.ROAD_MASK if m in tm])
    m, g = CL.road_mask(tris, S=S, open_m=3.0, close_px=9, min_area_m2=400)
    x0, z0, W, H = g['x0'], g['z0'], g['W'], g['H']
    # le muret des stands sépare la piste de la voie des stands : on le retire du masque, dans la zone des stands seulement
    bx0, bz0, bx1, bz1 = T.PIT_CUT_BOX
    wimg = np.zeros((H, W), np.uint8)
    for mi in T.WALL:
        if mi not in tm:
            continue
        t, ny, _ = tm[mi]
        hh = t[:, :, 1].max(1) - t[:, :, 1].min(1)
        ok = (np.abs(ny) < 0.5) & (hh >= 0.3) & (t[:, :, 0].max(1) > bx0) & (t[:, :, 0].min(1) < bx1) & (t[:, :, 2].max(1) > bz0) & (t[:, :, 2].min(1) < bz1)
        for tr in t[ok]:
            pts = np.stack([(tr[:, 0] - x0) / S, (tr[:, 2] - z0) / S], 1)
            cv2.polylines(wimg, [(pts * 16).astype(np.int32)], True, 255, 1, cv2.LINE_8, shift=4)
    wimg = cv2.dilate(wimg, np.ones((3, 3), np.uint8))
    box = np.zeros_like(wimg); box[int((bz0 - z0) / S):int((bz1 - z0) / S), int((bx0 - x0) / S):int((bx1 - x0) / S)] = 255
    m = m.copy(); m[(wimg > 0) & (box > 0)] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    n, lab, stats, _ = cv2.connectedComponentsWithStats((m > 0).astype(np.uint8), connectivity=8)
    keep = np.zeros(n, bool); keep[1:] = stats[1:, cv2.CC_STAT_AREA] * S * S >= 400
    m = (keep[lab] * 255).astype(np.uint8)
    sk = CL.skeletonize(m > 0)
    dt = distance_transform_edt(m > 0)
    Gr, XY, hw = CL.build_graph(sk, dt, S)
    via = [((x - x0) / S, (z - z0) / S) for x, z in T.WAYPOINTS]
    path = CL.route(Gr, XY, via, hw=hw, min_hw=getattr(T, 'WAYPOINT_MIN_HW', 5.0), log=log)
    C, L = CL.centerline_from_route(path, XY, x0, z0, S)
    net = CL.turning(C)
    ov = CL.self_overlap(C)
    log('ligne centrale : N=%d, longueur %.1f m, tournant total %.0f°, recoupements %d' % (len(C), L, np.degrees(net), ov))
    if debug_png:
        img = np.zeros((H, W, 3), np.uint8); img[m > 0] = (90, 90, 90); img[sk] = (0, 0, 120)
        P = np.stack([(C[:, 0] - x0) / S, (C[:, 1] - z0) / S], 1).astype(np.int32)
        cv2.polylines(img, [P], True, (0, 255, 255), 2)
        for k, (x, z) in enumerate(T.WAYPOINTS):
            cv2.circle(img, (int((x - x0) / S), int((z - z0) / S)), 7, (0, 255, 0), -1)
        sc = 0.5; img = cv2.resize(img, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
        cv2.imwrite(debug_png, img)
    if net < 0:
        C = C[::-1].copy()
    dd, i0 = cKDTree(C).query(np.array(T.START_XZ, float))
    if dd > 25:
        raise SystemExit('ligne de départ à %.1f m de la ligne centrale : START_XZ à revoir' % dd)
    C = np.roll(C, -int(i0), axis=0)
    return C, L


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--') and not (sys.argv[sys.argv.index(a) - 1] == '--only')]
    if len(args) < 2:
        raise SystemExit(__doc__)
    glb_path, out = args[0], args[1]
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    trackdir = os.path.join(out, 'track_magnycours'); scenedir = os.path.join(out, 'assets', 'magnycours')
    t0 = time.time()
    glb = Glb(glb_path)
    tm = triangles_by_material(glb.world_primitives())
    log('GLB : %d matériaux (%.1fs)' % (len(tm), time.time() - t0))
    C, L = build_centerline(tm, debug_png='/tmp/mc_centerline.png' if '--debug-centerline' in sys.argv else None)
    if '--debug-centerline' in sys.argv and only is None:
        return
    phys = PH.build_physics(tm, C, L, T, trackdir, log=log, analyze='--analyze' in sys.argv)
    pit = PT.build_pitlane(phys, T, trackdir, phys['rasters'], log=log) if hasattr(T, 'PIT') else None
    if pit is not None:
        phys['grid'] = PT.restore_surface(phys, pit, T, log=log)
        phys['grid'].astype('<u2').tofile(os.path.join(trackdir, 'surface.bin'))
    if only in (None, 'extras'):
        EX.build_barriers(tm, phys, T, phys['origin'], trackdir, pit=pit, log=log)
    if only in (None, 'scene'):
        SC.build_scene(glb_path, os.path.join(trackdir, 'surface.json'), scenedir, T, night=False, copyright=T.COPYRIGHT, generator='w11 build_magnycours.py', log=log)
    log('terminé en %.1fs' % (time.time() - t0))


if __name__ == '__main__':
    main()
