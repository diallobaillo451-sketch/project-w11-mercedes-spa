# -*- coding: utf-8 -*-
"""Ajoute les vibreurs (type 2) à un surface.bin de Marina Bay DÉJÀ construit, sans refaire toute la chaîne.

Les bandes orange du modèle (m17) sont stockées en type 3 « tapis ». En travers de la piste, une bande de largeur <= KERB_MAX_WIDTH (2,6 m) est un
vibreur du vrai circuit (éléments orange) : on la passe en type 2 (vibration, son, secousse). Même règle que marina_physics.narrow_paint_to_kerb :
utile pour patcher le surface.bin déjà déployé (ses murs / hauteurs ne changent pas).

Usage : python3 marina_kerbs.py <surface.bin> [sortie.bin] [--corners-only [courbure]]
  (ND, DSTEP, centre de piste lus dans le surface.json voisin)
  --corners-only : vibreurs seulement dans les virages (courbure lissée > 0,004 rad/m, +/- 12 m autour), pas le long des lignes droites.
  À lancer sur le surface.bin D'ORIGINE (une bande déjà passée en vibreur n'est pas rétablie en tapis). Rejouer sur le même fichier ne change plus rien."""
import json, os, sys
import numpy as np

KERB_MAX_WIDTH = 2.6


def corner_rows(meta, thr, pad=12, win=15):
    """stations de la piste situées dans un virage (courbure lissée > thr rad/m), élargies de `pad` stations de chaque côté"""
    cx = np.array(meta['cx'], float); cz = np.array(meta['cz'], float); ds = meta['ds']
    n = len(cx); idx = np.arange(n)
    dx = cx[(idx + 1) % n] - cx[(idx - 1) % n]; dz = cz[(idx + 1) % n] - cz[(idx - 1) % n]
    th = np.unwrap(np.arctan2(dz, dx)); k = np.abs(np.gradient(th)) / ds
    k = np.convolve(np.concatenate([k[-win:], k, k[:win]]), np.ones(win) / win, mode='same')[win:-win]
    m = k > thr
    out = m.copy()
    for s in range(1, pad + 1):
        out |= np.roll(m, s) | np.roll(m, -s)
    return out


def patch(path_in, path_out=None, corners_only=False, thr=0.004):
    meta = json.load(open(os.path.join(os.path.dirname(os.path.abspath(path_in)), 'surface.json')))
    N, ND, step = meta['N'], meta['ND'], meta['DSTEP']
    g = np.fromfile(path_in, '<u2')
    assert g.size == N * ND, 'surface.bin : %d cellules, attendu %d' % (g.size, N * ND)
    g = g.reshape(N, ND)
    typ = (g & 7).astype(np.int16)
    ok = corner_rows(meta, thr) if corners_only else np.ones(N, bool)
    k = int(round(KERB_MAX_WIDTH / step)); n = 0
    for i in range(N):
        row = typ[i] == 3
        if not ok[i] or not row.any():
            continue
        d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
        for a, b in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
            if b - a <= k:
                g[i, a:b] = (g[i, a:b] & ~np.uint16(7)) | np.uint16(2); n += 1
    out = path_out or path_in
    g.astype('<u2').tofile(out)
    t = (g & 7).ravel(); c = np.bincount(t, minlength=8)
    print('%d bandes → vibreur%s · cellules : vibreur %.3f%%, tapis %.3f%% · écrit %s' % (n, ' (virages seulement)' if corners_only else '', 100 * c[2] / t.size, 100 * c[3] / t.size, out))
    return n


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    if not a:
        raise SystemExit(__doc__)
    co = '--corners-only' in sys.argv
    thr = 0.004
    if co:
        i = sys.argv.index('--corners-only')
        if i + 1 < len(sys.argv):
            try: thr = float(sys.argv[i + 1]); a = [x for x in a if x != sys.argv[i + 1]]
            except ValueError: pass
    patch(a[0], a[1] if len(a) > 1 else None, co, thr)
