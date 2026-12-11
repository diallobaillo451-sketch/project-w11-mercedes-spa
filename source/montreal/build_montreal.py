# -*- coding: utf-8 -*-
"""Circuit Gilles Villeneuve (Montréal, 2019 layout) : GLB → circuit jouable.

    python3 build_montreal.py <modele.glb> <dossier_sortie> [--only physics|extras|pit|scene]

Produit dans <dossier_sortie> :
    track_montreal/   surface.json, surface.bin, grassmask.bin, barriers.bin, crowd.bin, pitlane.json     (physique, collisions, stands)
    assets/montreal/  tiles.json, base.gltf, tNN.gltf/.bin, tex/*.webp                                     (scène 3D en tuiles)

Même méthode que source/sepang/ et source/marina/ : lecteur GLB sans dépendance 3D, tables explicites (montreal_tables.py), matériaux jamais renommés.
"""
import json, os, sys, time, io
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'circuitlib'))
sys.path.insert(0, HERE)

from glbio import Glb, triangles_by_material
import centerline as CL
import physics as PH
import extras as EX
import pit as PT
import scene as SC
import montreal_tables as T

# ligne de départ/arrivée : point (x, z) du modèle (trait blanc au bout de la grille, ligne droite des stands), ramené à la ligne centrale
START_XZ = (226.9, 612.0)


def log(*a):
    print(*a, flush=True)


def load_model(glb_path):
    t0 = time.time()
    glb = Glb(glb_path)
    prims = glb.world_primitives()
    tm = triangles_by_material(prims)
    # GradientMat : texture moitié herbe / moitié asphalte → on classe chaque triangle d'après la couleur au centre de ses UV
    tex = js_image(glb, T.GRADIENT)
    arr = np.asarray(tex.convert('RGB')).astype(int); Hh, Ww = arr.shape[:2]
    tri_a, tri_g = [], []
    for mat, Wd, F, UV, _id in prims:
        if mat != T.GRADIENT or UV is None:
            continue
        A, B, Cc = Wd[F[:, 0]], Wd[F[:, 1]], Wd[F[:, 2]]
        uv = (UV[F[:, 0]] + UV[F[:, 1]] + UV[F[:, 2]]) / 3.0
        u = np.mod(uv[:, 0], 1.0); v = np.mod(uv[:, 1], 1.0)
        col = arr[np.minimum((v * Hh).astype(int), Hh - 1), np.minimum((u * Ww).astype(int), Ww - 1)]
        grass = (col[:, 1] > col[:, 2] + 20) & (col[:, 1] >= col[:, 0])
        n = np.cross(B - A, Cc - A); nl = np.linalg.norm(n, axis=1) + 1e-12
        tr = np.stack([A, B, Cc], 1); ny = n[:, 1] / nl; ar = nl / 2
        tri_g.append((tr[grass], ny[grass], ar[grass])); tri_a.append((tr[~grass], ny[~grass], ar[~grass]))
    for vid, lst in ((T.GRADIENT_GRASS, tri_g), (T.GRADIENT_ASPHALT, tri_a)):
        tm[vid] = tuple(np.concatenate([x[k] for x in lst]) for k in range(3))
    del tm[T.GRADIENT]
    log('GLB : %d matériaux, GradientMat → %d triangles d\'asphalte + %d d\'herbe (%.1fs)' % (len(tm), len(tm[T.GRADIENT_ASPHALT][0]), len(tm[T.GRADIENT_GRASS][0]), time.time() - t0))
    return glb, tm


def js_image(glb, mat):
    js = glb.js
    src = js['textures'][js['materials'][mat]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
    v = js['bufferViews'][js['images'][src]['bufferView']]
    im = Image.open(io.BytesIO(bytes(glb.bin[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]))); im.load()
    return im


def build_centerline(tm):
    """ligne centrale = squelette de la surcouche de gomme (une seule boucle fermée, sens horaire), départ à START_XZ"""
    tris = tm[0][0][tm[0][1] > 0.5]
    m, g = CL.road_mask(tris, S=0.5, open_m=0, close_px=9, min_area_m2=100)
    sk = CL.skeletonize(m > 0)
    XZ = CL.trace_loop(sk, g['S'], g['x0'], g['z0'])
    C, L = CL.smooth_closed(XZ)
    net = CL.turning(C)
    if net < 0:                                   # sens de course : horaire en vue de dessus (X droite, Z bas), comme le vrai circuit
        C = C[::-1].copy()
    from scipy.spatial import cKDTree
    dd, i0 = cKDTree(C).query(np.array(START_XZ, float))
    if dd > 25:
        raise SystemExit('ligne de départ à %.1f m de la ligne centrale : START_XZ à revoir' % dd)
    C = np.roll(C, -int(i0), axis=0)
    log('ligne centrale : N=%d, longueur %.1f m, tournant total %.0f°, départ en (%.1f, %.1f)' % (len(C), L, np.degrees(abs(net)), C[0, 0], C[0, 1]))
    return C, L


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) < 2:
        raise SystemExit(__doc__)
    glb_path, out = args[0], args[1]
    only = None
    if '--only' in sys.argv:
        only = sys.argv[sys.argv.index('--only') + 1]
    trackdir = os.path.join(out, 'track_montreal'); scenedir = os.path.join(out, 'assets', 'montreal')
    t0 = time.time()
    glb, tm = load_model(glb_path)
    C, L = build_centerline(tm)
    phys = PH.build_physics(tm, C, L, T, trackdir, log=log, analyze='--analyze' in sys.argv)
    pit = PT.build_pitlane(phys, T, trackdir, phys['rasters'], log=log)
    if pit is not None:
        phys['grid'] = PT.restore_surface(phys, pit, T, log=log)
        phys['grid'].astype('<u2').tofile(os.path.join(trackdir, 'surface.bin'))
    if only in (None, 'extras'):
        EX.build_barriers(tm, phys, T, phys['origin'], trackdir, pit=pit, log=log)
    if only in (None, 'scene'):
        SC.build_scene(glb_path, os.path.join(trackdir, 'surface.json'), scenedir, T, night=False, copyright=T.COPYRIGHT, generator='w11 build_montreal.py', log=log)
    log('terminé en %.1fs' % (time.time() - t0))


if __name__ == '__main__':
    main()
