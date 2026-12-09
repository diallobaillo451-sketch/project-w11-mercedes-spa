#!/usr/bin/env python3
"""Ciel de nuit « ville + projecteurs » pour Marina Bay et Yas Marina (remplace des photos de ciel de campagne : Voie lactée, halo
cyan d'une lampe isolée — impossibles sous 1 500-3 000 lux de projecteurs au cœur d'une ville).

Référence (retransmissions des GP de nuit, docs/ROADMAP_AAA.md § 7) :
  - Singapour : air tropical humide, nuages bas éclairés par la ville : zénith gris-brun violacé, horizon orangé, aucune étoile ;
  - Abu Dhabi : air sec et clair : zénith bleu nuit profond, quelques étoiles brillantes, dôme lumineux ambré bas sur l'horizon
    (ville + circuit), un peu plus fort vers la ville.
Sortie : sky_2k.webp, sky_4k.webp, sky.json au format de skydome.ts (radiance L = scale · x, codée v = x / (1 + x), vMax).
Les valeurs cibles sont la radiance VUE (après l'intensité skyI du circuit) : on divise par skyI pour garder les réglages du circuit.
  python3 tools/make_night_sky.py yas <dossier sky> <skyI>
"""
import json, sys, math
import numpy as np
from PIL import Image

LOOK = {
    # (zénith, 20°, 8°, horizon) radiance vue linéaire RVB ; azimut de la ville (rad) et renfort ; étoiles ; nuages
    'yas': dict(z=(0.0035, 0.0055, 0.0130), e20=(0.010, 0.012, 0.020), e8=(0.030, 0.027, 0.030), h=(0.095, 0.070, 0.052),
                city=0.9, cityK=1.35, stars=260, clouds=0.0),
    'marina': dict(z=(0.010, 0.0085, 0.0105), e20=(0.020, 0.016, 0.017), e8=(0.048, 0.036, 0.030), h=(0.120, 0.082, 0.052),
                   city=-1.2, cityK=1.25, stars=0, clouds=0.35),
}


def build(c, W, skyI, scale=2.0, vMax=0.533203125, seed=7):
    L0 = LOOK[c]; H = int(round(W / 2 * vMax * 2 / 1.0 * 0.5)) * 1
    H = int(round(W * vMax / 2))
    y = (np.arange(H) + 0.5) / H; el = np.pi / 2 - y * vMax * np.pi               # rad
    eld = np.degrees(el)
    keys = np.array([90, 20, 8, 0]); cols = np.array([L0['z'], L0['e20'], L0['e8'], L0['h']])
    prof = np.stack([np.interp(-np.clip(eld, -6, 90), -keys, cols[:, k]) for k in range(3)], -1)   # (H, 3)
    prof[eld < 0] *= np.clip(1 + eld[eld < 0, None] / 12, 0.5, 1)
    u = (np.arange(W) + 0.5) / W; az = (u - 0.5) * 2 * np.pi
    cityw = 1 + (L0['cityK'] - 1) * np.exp(-((np.angle(np.exp(1j * (az - L0['city'])))) / 0.9) ** 2)   # renfort vers la ville
    low = np.exp(-np.clip(eld, 0, 90) / 12.0)[:, None]                             # le renfort ne concerne que le bas du ciel
    img = prof[:, None, :] * (1 + (cityw[None, :, None] - 1) * low[..., None])
    rng = np.random.default_rng(seed)
    if L0['clouds'] > 0:   # nuages bas éclairés par la ville : bruit doux, plus visible vers l'horizon
        n = np.zeros((H, W))
        for o, a in ((8, 0.5), (16, 0.3), (32, 0.2)):
            g = rng.random((o // 2 + 2, o + 2)); from scipy import ndimage
            n += a * ndimage.zoom(g, (H / (o // 2 + 2), W / (o + 2)), order=3)[:H, :W]
        n = (n - n.mean()) / (n.std() + 1e-6)
        img *= (1 + L0['clouds'] * 0.35 * n * (0.4 + 0.6 * low))[..., None]
    if L0['stars']:          # seulement les étoiles les plus brillantes, au-dessus de 25° (la pollution lumineuse efface le reste)
        for _ in range(L0['stars']):
            e = math.radians(25 + 65 * math.sqrt(rng.random())); a = rng.random()
            yy = int(((math.pi / 2 - e) / math.pi / vMax) * H); xx = int(a * W)
            b = 0.02 * rng.random() ** 3 + 0.004; tint = np.array([1.0, 0.97 + 0.05 * rng.random(), 0.9 + 0.2 * rng.random()])
            r = max(1, W // 2048)
            img[max(0, yy - r + 1):yy + r, max(0, xx - r + 1):xx + r] += b * tint
    x = np.clip(img / skyI / scale, 0, None); v = x / (1 + x)
    return Image.fromarray(np.clip(np.rint(v * 255), 0, 255).astype(np.uint8), 'RGB'), (np.array(L0['h']) / skyI).tolist()


if __name__ == '__main__':
    c, d, skyI = sys.argv[1], sys.argv[2].rstrip('/') + '/', float(sys.argv[3])
    for W, n in ((2048, 'sky_2k.webp'), (4096, 'sky_4k.webp')):
        im, hz = build(c, W, skyI); im.save(d + n, quality=92, method=6)
    meta = {'scale': 2.0, 'encode': 'x/(1+x), L=S*x', 'vMax': 0.533203125, 'sun': {'u': 0.6, 'v': 0.53, 'elev': -5.0},
            'horizon': [round(v, 5) for v in hz], 'src': f'procédural (tools/make_night_sky.py {c}) : ciel de ville sous projecteurs'}
    json.dump(meta, open(d + 'sky.json', 'w'), indent=1)
    print(c, 'ciel écrit', d, 'horizon (avant skyI)', meta['horizon'])
