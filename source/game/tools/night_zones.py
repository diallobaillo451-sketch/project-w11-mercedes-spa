#!/usr/bin/env python3
"""Carte de lumière de nuit PAR ZONES (Marina Bay, Yas Marina) : lightmap.png RGB = éclairement × couleur de la zone.

Recherche (docs/ROADMAP_AAA.md, « Éclairage de nuit : recherche ») :
  - Marina Bay : ~1 600 projecteurs Philips ArenaVision LED (DZ Engineering) sur un portique à 10 m, tous les 4 m d'un seul côté,
    ~3 000 lux sur la piste, 5 700 K depuis 2023 (4 200 K avant), IRC 85-90 ; la FIA privilégie l'UNIFORMITÉ à l'intensité.
    Hors piste : la ville (lampadaires chauds, façades coloniales et Fullerton éclairées en blanc chaud/doré, ponts éclairés).
  - Yas Marina : Musco, ~4 300-4 700 luminaires sur ~100-120 mâts de 4 à 43 m, ~1 500 lux verticaux sur la piste, éclairage
    uniforme « comme en plein jour » ; 496 luminaires à couleur variable (accents des mâts, spectacles de lumière) ;
    tunnel de sortie des stands éclairé par des réglettes de plafond (type station-service) ; l'hôtel W (ex-Yas Hotel) enjambe la piste
    avec sa résille de ~5 000 LED RGBW (vagues lentes, couleurs « éthérées »).
L'ancienne carte (Yas) ne venait que des 142 lampadaires du modèle : la ligne droite des stands et la ligne opposée étaient presque noires.
Ici : couloir uniforme le long de toute la piste (bord + murs + dégagements), rythme léger des mâts, et une table de zones
(gain, température de couleur de la piste, couleur de la lumière parasite hors piste) le long de l'abscisse s.

  python3 tools/night_zones.py marina <dossier piste> [ancienne lightmap.png pour le rythme]
  python3 tools/night_zones.py yas    <dossier piste>
"""
import json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage


def _bb(k):
    t = k / 100.0
    r = 255.0 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.1 if t <= 66 else 288.1 * (t - 60) ** -0.0755
    b = 255.0 if t >= 66 else (0.0 if t <= 19 else 138.5 * math.log(t - 10) - 305.0)
    return np.clip(np.array([r, g, b]) / 255.0, 0, 1) ** 2.2


# balance des blancs des caméras TV = la lumière de la piste (LED 5 700 K) : la piste paraît blanche neutre, les lumières plus chaudes
# (ville, ponts, tunnels à 3 000-4 300 K) paraissent dorées, les LED de l'hôtel paraissent bleutées
REF = _bb(5700)


def cct(k):
    """couleur (RVB linéaire, normalisée sur le max) d'un corps noir à k kelvins, relative à la balance des blancs 5 700 K"""
    t = k / 100.0
    r = 255.0 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.1 if t <= 66 else 288.1 * (t - 60) ** -0.0755
    b = 255.0 if t >= 66 else (0.0 if t <= 19 else 138.5 * math.log(t - 10) - 305.0)
    c = np.clip(np.array([r, g, b]) / 255.0, 0, 1) ** 2.2
    c = c / REF
    
    return c / c.max()


# zones : (s0, s1, nom, gain sur la piste, K piste, couleur parasite hors piste (K ou RVB), gain parasite)
ZONES = {
    'marina': [
        (4600, 5023, 'ligne droite des stands (Singapore Flyer, paddock)', 1.10, 5700, 5200, 0.55),
        (0, 160, 'ligne droite des stands → freinage du 1', 1.10, 5700, 5200, 0.55),
        (160, 530, 'virages 1-3 (Republic Blvd)', 1.00, 5700, 3800, 0.40),
        (530, 710, 'sous le pont Benjamin Sheares', 0.86, 4600, 4000, 0.45),
        (710, 1460, 'Raffles Blvd / virage 7 / Nicoll Highway (ville, lampadaires chauds)', 1.00, 5700, 2600, 0.45),
        (1460, 2240, 'Stamford Rd / Padang / St Andrew\'s Rd (façades coloniales éclairées)', 1.00, 5700, 3000, 0.60),
        (2240, 2480, 'pont Anderson (arches éclairées en jaune chaud)', 0.96, 5700, 2700, 0.55),
        (2480, 2570, 'épingle du Fullerton (façade dorée)', 1.02, 5600, 2900, 0.70),
        (2570, 2790, 'pont Esplanade (au-dessus de l\'eau : peu de lumière parasite)', 1.00, 5700, 6500, 0.25),
        (2790, 2870, 'passage inférieur de l\'Esplanade', 0.86, 4300, 4000, 0.50),
        (2870, 4110, 'Raffles Ave / The Float (baie, Marina Bay Sands au loin)', 1.00, 5700, 4500, 0.35),
        (4110, 4190, 'sous la tribune de la baie', 0.84, 4300, 4200, 0.50),
        (4190, 4420, 'virages 19-20', 1.00, 5700, 4000, 0.35),
        (4420, 4600, 'passage sous l\'ECP → retour aux stands', 0.88, 4300, 4000, 0.45),
    ],
    'yas': [
        (4950, 5281, 'ligne droite des stands (tribune principale, stands)', 1.12, 5700, 5500, 0.60),
        (0, 240, 'ligne droite des stands → virage 1 (tunnel de sortie des stands dessous)', 1.10, 5700, 5500, 0.50),
        (240, 1150, 'virages 1-4 (désert, peu de bâtiments)', 1.00, 5700, 5000, 0.30),
        (1150, 2300, 'épingle 5 et ligne opposée', 1.00, 5700, 5000, 0.30),
        (2300, 2750, 'chicane 6-7 / tribune nord', 1.04, 5700, 5200, 0.45),
        (2750, 4300, 'secteur de la marina (yachts, façades chaudes)', 1.00, 5700, 3200, 0.45),
        (4300, 4440, 'sous l\'hôtel W (résille LED : reflets bleu-violet)', 0.90, 6800, (0.55, 0.55, 1.0), 0.75),
        (4440, 4950, 'derniers virages (tribunes sud, marina)', 1.04, 5700, 3600, 0.45),
    ],
}
FADE = 30.0     # m : fondu entre zones
PIT_W = 14.0    # m : voie rapide + voie de travail + avant des garages
GRID = {'yas': (5050, 60), 'marina': (4800, 40)}   # m : ligne droite de la grille (ligne de départ comprise)
GRID_GAIN = 1.18


def main():
    circuit, tdir = sys.argv[1], Path(sys.argv[2])
    old = Path(sys.argv[3]) if len(sys.argv) > 3 else tdir / 'lightmap.png'
    S = json.loads((tdir / 'surface.json').read_text()); L = json.loads((tdir / 'lightmap.json').read_text())
    cx, cz = np.array(S['cx'], np.float32), np.array(S['cz'], np.float32); N = len(cx); ds = S['ds']; length = S['length']
    wl, wr = np.array(S['wallL'], np.float32), np.array(S['wallR'], np.float32)
    # murs lissés le long de la piste (médiane glissante ~15 m) : pas de pointes dans la carte là où le premier mur saute
    wl = ndimage.median_filter(np.clip(np.nan_to_num(wl, nan=12.0), 6.0, 30.0), size=15, mode='wrap')
    wr = ndimage.median_filter(np.clip(np.nan_to_num(wr, nan=12.0), 6.0, 30.0), size=15, mode='wrap')
    x0, z0, W, H, res = L['x0'], L['z0'], L['w'], L['h'], L['res']
    # station la plus proche de chaque texel (transformée de distance sur la ligne centrale rastérisée finement)
    lab = np.zeros((H, W), np.int32)
    for i in range(N):
        a, b = i, (i + 1) % N
        for t in np.linspace(0, 1, 4, endpoint=False):
            x = cx[a] + (cx[b] - cx[a]) * t; z = cz[a] + (cz[b] - cz[a]) * t
            u, v = int((x - x0) / res), int((z - z0) / res)
            if 0 <= u < W and 0 <= v < H: lab[v, u] = i + 1
    dist, (iv, iu) = ndimage.distance_transform_edt(lab == 0, return_indices=True)
    st = lab[iv, iu] - 1; dist = dist * res
    # côté (gauche/droite) → distance au mur de ce côté
    gx = (np.arange(W) + 0.5) * res + x0; gz = (np.arange(H) + 0.5) * res + z0
    tx = np.roll(cx, -1) - np.roll(cx, 1); tz = np.roll(cz, -1) - np.roll(cz, 1); n = np.hypot(tx, tz) + 1e-6; tx /= n; tz /= n
    rx, rz = gx[None, :] - cx[st], gz[:, None] - cz[st]
    side = np.sign(rx * tz[st] - rz * tx[st])            # >0 : droite (même convention que d de la surface : à vérifier visuellement)
    wall = np.where(side > 0, wr[st], wl[st]); wall = np.clip(np.nan_to_num(wall, nan=12.0), 6.0, 30.0)
    over = dist - wall                                    # >0 : au-delà du premier mur
    corridor = np.where(over < 2.0, 1.0, np.where(over < 25.0, 1.0 - 0.7 * (over - 2.0) / 23.0, 0.3 * np.exp(-(over - 25.0) / 30.0)))
    spill = np.clip((over + 4.0) / 20.0, 0, 1)            # 0 sur la piste → 1 loin derrière les murs : couleur parasite de la zone
    # rythme des mâts : ancienne carte (lampadaires / projecteurs) en modulation légère ; jamais de trou noir sur la piste
    try:
        o = np.asarray(Image.open(old).convert('L'), np.float32) / 255.0
        if o.shape != (H, W): raise ValueError
        on = np.clip(o / max(np.percentile(o[dist < 8], 80), 1e-3), 0, 1.3)
        rhythm = 0.86 + 0.14 * on
    except Exception:
        rhythm = np.ones((H, W), np.float32)
    # table de zones → par station
    s = np.arange(N) * ds
    g = np.zeros(N); ct = np.zeros((N, 3)); cs = np.zeros((N, 3)); gs = np.zeros(N); wsum = np.zeros(N)
    for s0, s1, _, gain, kt, ks, gsp in ZONES[circuit]:
        cen, half = (s0 + s1) / 2, (s1 - s0) / 2
        dd = np.abs(((s - cen + length / 2) % length) - length / 2)
        w = np.clip((half + FADE / 2 - dd) / FADE, 0, 1)
        sc = np.array(ks, float) if isinstance(ks, tuple) else cct(ks)
        g += w * gain; ct += w[:, None] * cct(kt); cs += w[:, None] * sc; gs += w * gsp; wsum += w
    miss = wsum < 1e-3; wsum[miss] = 1; g[miss] = 1; gs[miss] = 0.4; ct[miss] = cct(5700); cs[miss] = cct(4500)
    g /= wsum; gs /= wsum; ct /= wsum[:, None]; cs /= wsum[:, None]
    tint = ct[st] * (1 - spill[..., None]) + cs[st] * spill[..., None]
    gain = g[st] * (1 - spill) + (g[st] * gs[st] / 0.5) * spill * 0.5
    lm = np.clip(corridor * rhythm * gain * 0.82, 0, 1)[..., None] * tint
    # stands (phase 14) : la voie des stands, les murets et l'avant des garages sont derrière le premier mur → l'ancien couloir les laissait
    # sombres. Réglettes LED blanches 5 700 K sous l'auvent des garages + projecteurs de la voie : plancher fort sur ±PIT_W m autour du chemin
    # (pitlane.json), dégradé jusqu'à 30 m (façade des garages, paddock). Grille de départ : +GRID_GAIN entre GRID[0] et GRID[1].
    try:
        P = json.loads((tdir / 'pitlane.json').read_text())
        plab = np.zeros((H, W), bool)
        px, pz = np.array(P['x'], np.float32), np.array(P['z'], np.float32)
        for i in range(len(px) - 1):
            for t in np.linspace(0, 1, 6, endpoint=False):
                u, v = int((px[i] + (px[i + 1] - px[i]) * t - x0) / res), int((pz[i] + (pz[i + 1] - pz[i]) * t - z0) / res)
                if 0 <= u < W and 0 <= v < H: plab[v, u] = True
        pd = ndimage.distance_transform_edt(~plab) * res
        pit = np.where(pd < PIT_W, 1.0, np.where(pd < 30.0, 1.0 - 0.75 * (pd - PIT_W) / (30.0 - PIT_W), 0.25 * np.exp(-(pd - 30.0) / 15.0)))
        lm = np.maximum(lm, (pit * 0.86)[..., None] * cct(5700)[None, None, :])
    except FileNotFoundError:
        pass
    if circuit in GRID:
        g0, g1 = GRID[circuit]; ss = st * ds
        ing = ((ss >= g0) | (ss <= g1)) if g0 > g1 else ((ss >= g0) & (ss <= g1))
        lm = lm * np.where(ing & (dist < 30.0), GRID_GAIN, 1.0)[..., None]
    lm = ndimage.gaussian_filter(lm, sigma=(2.0 / res * 1.5, 2.0 / res * 1.5, 0))     # ~3 m : transitions douces (cellules de Voronoï, virages serrés)
    img = Image.fromarray(np.rint(np.clip(lm, 0, 1) * 255).astype(np.uint8), 'RGB')
    img.save(tdir / 'lightmap.png', optimize=True)
    c = lm[np.clip(((cz - z0) / res).astype(int), 0, H - 1), np.clip(((cx - x0) / res).astype(int), 0, W - 1)].mean(-1)
    print(json.dumps({'circuit': circuit, 'size': [W, H], 'bytes': (tdir / 'lightmap.png').stat().st_size,
                      'centreline': {'min': round(float(c.min()), 3), 'p10': round(float(np.percentile(c, 10)), 3), 'median': round(float(np.median(c)), 3), 'max': round(float(c.max()), 3)}}))


if __name__ == '__main__':
    main()
