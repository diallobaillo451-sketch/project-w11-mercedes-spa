# -*- coding: utf-8 -*-
"""Génère les vibreurs de Marina Bay sur TOUS les virages (le modèle n'en porte que sur ~17 % de la piste : bandes orange).

Entrées  : <track>/surface.json + surface.bin (construits par build_marina.py, ou ceux déjà déployés), facultatif pitlane.json (sinon valeurs mesurées de Marina Bay)
Sorties  : <track>/surface.bin (cellules de vibreur = type 2, hauteurs inchangées) + <track>/kerbs.json (géométrie : le jeu dessine le ruban,
           src/render/kerbs.ts)

Méthode (tout vient de la géométrie de la piste, rien n'est posé « à la main ») :
 1. courbure signée de la ligne centrale (lissage gaussien) → virages = séquences de même signe avec courbure ≥ CURV_LO, pic ≥ CURV_HI et angle ≥ MIN_ANGLE ;
    deux virages de même sens séparés par moins de GAP_MERGE m sont un seul virage ; un virage de sens opposé juste après = chicane (vibreurs aux deux apex).
 2. vibreur d'apex sur le côté INTÉRIEUR (côté du sens de rotation), centré sur l'apex, longueur ∝ arc du virage (MIN_LEN..MAX_LEN) ;
    vibreur de sortie sur le côté EXTÉRIEUR pour les virages ≥ EXIT_ANGLE, de l'apex+25 % de l'arc jusqu'à 6 m après la fin du virage.
 3. posés juste à l'extérieur de la ligne blanche (largeur de piste wl/wr, bornée comme le fait le jeu), sur la zone goudronnée entre la ligne et le mur ;
    largeur KERB_W (1,0 m) réduite pour garder 0,35 m avant le mur ; pas de vibreur si moins de MIN_W de place ; extrémités en biseau (ENDS m).
 4. une station est refusée si une cellule du vibreur n'est pas du goudron (herbe, gravier, mur, vide), ou si le modèle a DÉJÀ un vibreur / une peinture
    de ce côté (bandes orange = types 2/3) : on ne double pas ce que le fichier de Marina Bay contient ; pas de vibreur côté stands à l'approche de l'entrée ni après la sortie de la voie des stands.
 5. cellules des vibreurs → type 2 (seulement sur du goudron, type 1) ; kerbs.json = tableaux (décalage intérieur e, largeur w) par station.
Idempotent : les vibreurs générés lors d'une passe précédente (listés dans kerbs.json) sont d'abord remis en type 1.

Usage : python3 marina_kerbgen.py <dossier track_marina> [--report]"""
import json, math, os, sys
import numpy as np
from scipy.ndimage import gaussian_filter1d

KERB_W = 1.0          # largeur d'un vibreur (m)
MIN_W = 0.45          # en dessous, pas de place : pas de vibreur
WALL_GAP = 0.35       # marge conservée avant le mur (m)
ENDS = 3.0            # longueur des extrémités en biseau (m)
CURV_LO = 0.0040      # rad/m : un virage commence / finit sous cette courbure lissée
CURV_HI = 0.0085      # rad/m : un virage doit atteindre ce pic (rayon ≤ ~118 m)
MIN_ANGLE = math.radians(15)
GAP_MERGE = 14.0      # m
SIGMA = 4.0           # m, lissage de la courbure
MIN_LEN, MAX_LEN = 12.0, 60.0
EXIT_ANGLE = math.radians(float(os.environ.get('EXIT_DEG', '38')))
ALLOW = tuple(int(x) for x in os.environ.get('ALLOW', '1').split(','))
BANDS = os.environ.get('BANDS', '1') == '1'
EXIT_EXTRA = 6.0
MIN_SEG = 8           # stations
EDGE_K = 0.20         # rad/m : courbure max de la ligne blanche mesurée (dans l'espace). Un vrai apex serré reste < 0,17 (rayon ≥ 6 m) ; une bosse de raccord
                      # (jonction avec une voie annexe, la mesure de largeur « saute ») dépasse 0,3. Au-delà = pas un vrai bord, pas de vibreur
EDGE_PAD = 6          # stations ajoutées de chaque côté d'un point refusé
# voie des stands de Marina Bay (mesurée dans pitlane.json) : utilisée si le fichier est absent (un build neuf ne le contient pas) → même résultat dans les deux cas
PIT_DEFAULT = dict(side=-1, entry=4785, exit=186)
PIT_BEFORE, PIT_AFTER = 80.0, 40.0   # m : fenêtre sans vibreur côté stands avant / après l'entrée, et (miroir) avant / après la sortie de la voie des stands


def load(track):
    meta = json.load(open(os.path.join(track, 'surface.json')))
    g = np.fromfile(os.path.join(track, 'surface.bin'), '<u2')
    assert g.size == meta['N'] * meta['ND'], 'surface.bin incohérent avec surface.json'
    return meta, g.reshape(meta['N'], meta['ND'])


def signed_curvature(meta):
    cx = np.array(meta['cx'], float); cz = np.array(meta['cz'], float); n = len(cx); ds = meta['ds']
    i = np.arange(n); a = (i + 2) % n; b = (i - 2) % n
    tx = cx[a] - cx[b]; tz = cz[a] - cz[b]
    th = np.unwrap(np.arctan2(tz, tx))
    k = np.gradient(th) / ds
    k = gaussian_filter1d(k, SIGMA / ds, mode='wrap')
    return k   # > 0 : la trajectoire tourne vers la droite (vecteur R = (-tz, tx) du jeu)


def find_corners(k, ds):
    n = len(k); lo = CURV_LO
    quiet = int(np.argmin(gaussian_filter1d(np.abs(k), 15, mode='wrap')))
    idx = (np.arange(n) + quiet) % n          # parcours à partir d'un point calme (pas de virage à cheval sur la couture)
    kk = k[idx]
    runs = []; s = None; sg = 0
    for t in range(n + 1):
        on = t < n and abs(kk[t]) >= lo
        cur = int(np.sign(kk[t])) if on else 0
        if s is not None and (not on or cur != sg):
            runs.append([s, t - 1, sg]); s = None
        if on and s is None:
            s = t; sg = cur
    # fusion des segments de même signe proches
    merged = []
    for r in runs:
        if merged and merged[-1][2] == r[2] and (r[0] - merged[-1][1]) * ds <= GAP_MERGE:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    out = []
    for a, b, sg in merged:
        seg = kk[a:b + 1]
        ang = abs(float(np.sum(seg)) * ds)
        pk = float(np.max(np.abs(seg)))
        if pk < CURV_HI or ang < MIN_ANGLE:
            continue
        w = np.abs(seg); apex = a + int(np.argmax(gaussian_filter1d(w, 3 / ds)))
        out.append(dict(a=a, b=b, sg=sg, apex=apex, ang=ang, pk=pk))
    # retour aux indices de station du tour
    for c in out:
        for key in ('a', 'b', 'apex'):
            c[key] = int((c[key] + quiet) % n)
    out.sort(key=lambda c: c['apex'])
    return out


def pit_windows(track, meta):
    """(côté des stands, [(début, fin) en stations])  : approche de l'entrée (arrivée sur le raccord, élargissements, flèches) et sortie de la voie des stands.
    Le couloir pitlane.json donne le raccord d'entrée (1er point), de sortie (dernier point) et son côté (signe de d) ; (None, []) si absent."""
    ds = meta['ds']; p = os.path.join(track, 'pitlane.json')
    ent, ext, side = PIT_DEFAULT['entry'], PIT_DEFAULT['exit'], PIT_DEFAULT['side']
    if os.path.exists(p):
        try:
            d = json.load(open(p)); x = np.array(d['x'], float); z = np.array(d['z'], float); dd = np.array(d.get('d', [side]), float)
            cx = np.array(meta['cx']); cz = np.array(meta['cz'])
            ent = int(np.argmin((cx - x[0]) ** 2 + (cz - z[0]) ** 2)); ext = int(np.argmin((cx - x[-1]) ** 2 + (cz - z[-1]) ** 2))
            side = 1 if float(np.median(dd)) >= 0 else -1
        except Exception:
            pass
    wb, wa = int(PIT_BEFORE / ds), int(PIT_AFTER / ds)
    return side, [(ent - wb, ent + wa), (ext - wa, ext + wb)]


def in_windows(i, wins, n):
    for a, b in wins:
        if ((i - a) % n) <= ((b - a) % n):
            return True
    return False


def wrap_dist(a, b, n):
    d = abs(a - b) % n
    return min(d, n - d)


def revert_previous(track, g, meta):
    p = os.path.join(track, 'kerbs.json')
    if not os.path.exists(p):
        return 0
    try:
        prev = json.load(open(p))
    except Exception:
        return 0
    N, ND, D0, DS = meta['N'], meta['ND'], meta['D0'], meta['DSTEP']; n = 0
    for sgm in prev.get('seg', []):
        side = sgm['side']
        for k, (e, w) in enumerate(zip(sgm['e'], sgm['w'])):
            i = (sgm['i0'] + k) % N
            for j in cells(side, e, w, D0, DS, ND):
                if (g[i, j] & 7) == 2:
                    g[i, j] = (g[i, j] & ~np.uint16(7)) | np.uint16(1); n += 1
    return n


def cells(side, e, w, D0, DS, ND):
    """indices de colonnes dont le nœud est dans [e, e+w] du côté `side`"""
    if w <= 0:
        return []
    lo, hi = e, e + w
    d_lo, d_hi = (lo, hi) if side > 0 else (-hi, -lo)
    # le jeu lit la grille aux NŒUDS (colonne j = décalage D0 + j·DS, cf. TrackSurface.sample) : on prend les colonnes dont le nœud tombe dans [lo, hi]
    j0 = int(math.ceil((d_lo - D0) / DS - 1e-9)); j1 = int(math.floor((d_hi - D0) / DS + 1e-9))
    return [j for j in range(max(0, j0), min(ND - 1, j1) + 1)]


def generate(track, report=False, log=print):
    try:
        if not BANDS: raise RuntimeError('désactivé (BANDS=0)')
                              # les bandes orange étroites du modèle (type 3) deviennent d'abord des vibreurs (type 2) : même règle que marina_physics
        import marina_kerbs
        marina_kerbs.patch(os.path.join(track, 'surface.bin'))
    except Exception as ex:
        log('bandes orange → vibreurs : ignoré (%s)' % ex)
    meta, g = load(track)
    N, ND, D0, DS, ds = meta['N'], meta['ND'], meta['D0'], meta['DSTEP'], meta['ds']
    nrev = revert_previous(track, g, meta)
    if nrev:
        log('vibreurs précédents remis en goudron : %d cellules' % nrev)
    typ = (g & 7).astype(np.int8)
    wl = np.array(meta['wl'], float); wr = np.array(meta['wr'], float); WL = np.array(meta['wallL'], float); WR = np.array(meta['wallR'], float)
    # même bornage que le jeu (TrackSurface) : la largeur de piste ne dépasse jamais « mur − 0,3 »
    wl = np.minimum(wl, np.maximum(1.2, WL - 0.3)); wr = np.minimum(wr, np.maximum(1.2, WR - 0.3))
    edge = {1: wr, -1: wl}; wall = {1: WR, -1: WL}
    cxa = np.array(meta['cx'], float); cza = np.array(meta['cz'], float); ii = np.arange(N)
    tx = cxa[(ii + 2) % N] - cxa[(ii - 2) % N]; tz = cza[(ii + 2) % N] - cza[(ii - 2) % N]; nn = np.hypot(tx, tz); tx /= nn; tz /= nn
    rough = {}
    for sd in (1, -1):
        X = gaussian_filter1d(cxa + sd * (-tz) * edge[sd], 1.2, mode='wrap'); Z = gaussian_filter1d(cza + sd * tx * edge[sd], 1.2, mode='wrap')
        ex = np.gradient(X); ez = np.gradient(Z); th = np.unwrap(np.arctan2(ez, ex))
        ke = gaussian_filter1d(np.gradient(th) / np.maximum(np.hypot(ex, ez), 1e-3), 1.5, mode='wrap')
        r = np.abs(ke) > EDGE_K
        for _ in range(EDGE_PAD):
            r = r | np.roll(r, 1) | np.roll(r, -1)
        rough[sd] = r
    k = signed_curvature(meta)
    corners = find_corners(k, ds)
    pit_side, pit_win = pit_windows(track, meta)
    log('virages détectés : %d (courbure ≥ %.4f rad/m, angle ≥ %d°)' % (len(corners), CURV_HI, round(math.degrees(MIN_ANGLE))))
    segs = []; rows = []
    for ci, c in enumerate(corners, 1):
        arc = ((c['b'] - c['a']) % N) * ds
        inside = c['sg']                 # +1 : droite
        R = 1.0 / max(c['pk'], 1e-6)
        want = []
        # apex (intérieur)
        L = float(np.clip(arc * 0.75, MIN_LEN, MAX_LEN))
        a0 = c['apex'] - L * 0.45 / ds; a1 = c['apex'] + L * 0.55 / ds
        want.append(('apex', inside, a0, a1))
        # sortie (extérieur)
        if c['ang'] >= EXIT_ANGLE:
            x0 = c['apex'] + 0.25 * arc / ds; x1 = c['b'] + EXIT_EXTRA / ds
            if (x1 - x0) * ds >= 10:
                want.append(('sortie', -inside, x0, x1))
        for kind, side, s0, s1 in want:
            i0 = int(round(s0)); i1 = int(round(s1)); stations = []
            for t in range(i0, i1 + 1):
                i = t % N
                e = float(edge[side][i]); space = float(wall[side][i]) - e
                kw = min(KERB_W, space - WALL_GAP)
                flag = ''
                if kw < MIN_W:
                    ok = False; flag = 'place'
                elif rough[side][i]:
                    ok = False; flag = 'raccord'
                else:
                    ok = True
                    cl = cells(side, e, kw, D0, DS, ND)
                    if not cl:
                        ok = False; flag = 'vide'
                    else:
                        tt = typ[i, cl]
                        if np.any((tt == 2) | (tt == 3)):
                            ok = False; flag = 'modele'      # le fichier a déjà une bande orange / un vibreur ici
                        elif np.any(~np.isin(tt, ALLOW)):
                            ok = False; flag = 'sol'
                        else:
                            # le modèle peint aussi un vibreur à proximité immédiate : bande orange voisine, jusqu'à 3,5 m au-delà du vibreur OU en deçà de la ligne
                            # (la largeur de piste mesurée englobe parfois la peinture orange : le vibreur se retrouverait de l'autre côté de la bande)
                            far = cells(side, e + kw, 3.5, D0, DS, ND) + cells(side, max(1.0, e - 3.5), min(3.5, e - 1.0), D0, DS, ND)
                            if far and np.any(np.isin(typ[i, far], (2, 3))):
                                ok = False; flag = 'modele'
                if ok and side == pit_side and in_windows(i, pit_win, N):
                    ok = False; flag = 'stands'
                stations.append((t, ok, e, kw, flag))
            # sous-segments contigus valides
            runs = []; cur = []
            for st in stations:
                if st[1]:
                    cur.append(st)
                else:
                    if cur: runs.append(cur); cur = []
            if cur: runs.append(cur)
            ref = [s for s in stations]
            nbad = {f: sum(1 for s in ref if s[4] == f) for f in ('place', 'modele', 'sol', 'stands', 'vide', 'raccord')}
            kept = 0
            for run in runs:
                if len(run) < MIN_SEG:
                    continue
                n = len(run); ramp = max(1, int(round(ENDS / ds)))
                es = np.array([r[2] for r in run]); ws = np.array([r[3] for r in run])
                # lissage léger du décalage (la largeur de piste mesurée est légèrement bruitée) puis re-bornage par le mur
                if n >= 7:
                    es = gaussian_filter1d(es, 1.5, mode='nearest')
                prof = np.ones(n)
                for q in range(n):
                    prof[q] = min(1.0, (q + 0.5) / ramp, (n - q - 0.5) / ramp)
                prof = np.clip(prof, 0.15, 1.0)
                w = ws * prof
                segs.append(dict(corner=ci, kind=kind, side=int(side), i0=int(run[0][0] % N), e=[round(float(v), 3) for v in es], w=[round(float(v), 3) for v in w]))
                kept += n
            rows.append((ci, kind, 'D' if side > 0 else 'G', int(i0 % N), round((i1 - i0) * ds), kept, {f: v for f, v in nbad.items() if v}))
        c['arc'] = arc
    # écriture des cellules (goudron seulement) et du fichier de géométrie
    nset = 0
    for sgm in segs:
        for q, (e, w) in enumerate(zip(sgm['e'], sgm['w'])):
            i = (sgm['i0'] + q) % N
            for j in cells(sgm['side'], e, w, D0, DS, ND):
                if (g[i, j] & 7) in ALLOW:
                    g[i, j] = (g[i, j] & ~np.uint16(7)) | np.uint16(2); nset += 1
    g.astype('<u2').tofile(os.path.join(track, 'surface.bin'))
    json.dump(dict(v=1, N=N, ds=ds, seg=segs), open(os.path.join(track, 'kerbs.json'), 'w'), separators=(',', ':'))
    tot = sum(len(s['e']) for s in segs)
    log('vibreurs générés : %d segments · %d stations (~%d m) · %d cellules type 2' % (len(segs), tot, round(tot * ds), nset))
    if report:
        log('virage  type    côté  début  long  stations posées  refus')
        for r in rows:
            log('  %2d   %-6s   %s   %5d  %4d  %5d           %s' % r)
    return dict(corners=corners, segs=segs, rows=rows, curvature=k)


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    if not a:
        raise SystemExit(__doc__)
    generate(a[0], report='--report' in sys.argv)
