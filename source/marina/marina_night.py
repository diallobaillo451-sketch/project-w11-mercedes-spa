# -*- coding: utf-8 -*-
"""Éclairage de nuit de Marina Bay : projecteurs LED du vrai circuit + carte de lumière.

Le vrai circuit est éclairé par ~1 500 projecteurs LED montés à ~10 m sur des mâts/portiques le long de la piste, pour ~3 000 lux en
moyenne sur la piste (≈ 4× un stade), avec des faisceaux inclinés vers la piste (pas de reflet dans les yeux des pilotes). Le modèle
ne contient que les lampadaires de la ville : on ajoute donc ici les mâts de projecteurs, posés juste derrière les murs.

Sorties (repère du jeu, mètres, mêmes axes que lamps.json) :
  floods.json   { n, p: [x, y, z, …] (pied du mât), a: [lacet, …] (rad, direction de visée = vers la piste : (sin a, cos a) en (X, Z)) }
  lightmap.png  carte d'éclairement 8 bits vue de dessus (1 pixel = `res` m) ; lightmap.json = { x0, z0, w, h, res } (coin x0,z0 = pixel 0,0)
Le jeu multiplie l'émission des matériaux par cette carte (src/render/nightlight.ts) : la piste et ses abords sont « éclairés par les projecteurs »
sans lumière dynamique, donc à tous les niveaux de qualité (y compris mobile)."""
import json, os
import numpy as np
from PIL import Image
import marina_tables as T

# matériaux de sol sur lesquels on peut poser un mât (pas l'eau, pas le vide) : herbe, terre, béton, dalles, asphalte de bord de piste
POSE_OK = (97, 96, 98, 16, 99, 15)


def place_floods(ph, spacing=28.0, off=2.6, height_ok=(-0.8, 2.2), min_gap=14.0):
    """un mât tous les `spacing` m en alternant les côtés (gauche/droite), derrière le premier mur ; saute les endroits sans sol libre."""
    from marina_physics import DSTEP, JC, ND
    N = ph['N']; ds = ph['ds']; C = ph['C']; Rv = ph['Rv']; mats = ph['mats']; rel = ph['rel']; cy = ph['cy']
    wallR = ph['wallR']; wallL = ph['wallL']
    step = max(1, int(round(spacing / ds)))
    out = []; k = 0
    for i in range(0, N, step):
        for side in ((+1, -1) if k % 2 == 0 else (-1, +1)):
            w = (wallR[i] if side > 0 else wallL[i]) + off
            col = JC + side * int(round(w / DSTEP))
            if not (2 <= col < ND - 2):
                continue
            # sol libre : le matériau du sol sous le mât, et pas de rupture de hauteur (toit, fosse)
            if mats[i, col] not in POSE_OK:
                continue
            dz = rel[i, col] - rel[i, JC + side * int(round((w - off) / DSTEP))]
            if not (height_ok[0] <= dz <= height_ok[1]):
                continue
            x = C[i, 0] + side * Rv[i, 0] * w; z = C[i, 1] + side * Rv[i, 1] * w
            y = cy[i] + rel[i, col]
            a = np.arctan2(-side * Rv[i, 0], -side * Rv[i, 1])      # visée : vers la ligne centrale
            if out and min(np.hypot(x - o[0], z - o[2]) for o in out[-6:]) < min_gap:
                continue
            out.append((float(x), float(y), float(z), float(a)))
            break
        k += 1
    return out


def write_floods(fl, trackdir):
    flat = []; ang = []
    for x, y, z, a in fl:
        flat += [round(x, 2), round(y, 2), round(z, 2)]; ang.append(round(a, 3))
    with open(os.path.join(trackdir, 'floods.json'), 'w') as f:
        json.dump({'n': len(fl), 'p': flat, 'a': ang}, f, separators=(',', ':'))


def make_lightmap(lamps, fl, C, trackdir, res=1.5, margin=140.0, log=print):
    """éclairement de dessus : chaque projecteur éclaire une flaque large centrée ~13 m devant lui (vers la piste), chaque lampadaire une petite flaque
    sous lui. Noyau doux (1 + (r/R)²)^-1,5 : la somme est presque uniforme le long de la piste, avec une légère modulation sous les mâts."""
    x0 = float(np.floor((C[:, 0].min() - margin) / 10) * 10); z0 = float(np.floor((C[:, 1].min() - margin) / 10) * 10)
    x1 = float(np.ceil((C[:, 0].max() + margin) / 10) * 10); z1 = float(np.ceil((C[:, 1].max() + margin) / 10) * 10)
    W = int(round((x1 - x0) / res)); H = int(round((z1 - z0) / res))
    acc = np.zeros((H, W), np.float32)

    def splat(cx, cz, R, wgt):
        rr = int(3.2 * R / res)
        ix = int(round((cx - x0) / res)); iz = int(round((cz - z0) / res))
        xa, xb = max(0, ix - rr), min(W, ix + rr + 1); za, zb = max(0, iz - rr), min(H, iz + rr + 1)
        if xa >= xb or za >= zb:
            return
        gx = (np.arange(xa, xb) - ix) * res; gz = (np.arange(za, zb) - iz) * res
        r2 = gx[None, :] ** 2 + gz[:, None] ** 2
        acc[za:zb, xa:xb] += wgt * (1.0 + r2 / (R * R)) ** -1.5

    for x, y, z, a in fl:
        splat(x + 13.0 * np.sin(a), z + 13.0 * np.cos(a), 20.0, 1.0)
    for i in range(len(lamps)):
        splat(float(lamps[i, 0]), float(lamps[i, 2]), 11.0, 0.30)
    # normalisation : le 85e centile de l'éclairement sur la ligne centrale vaut 0,8 (le haut de l'échelle reste disponible sous les mâts)
    ci = np.clip(((C[:, 0] - x0) / res).astype(int), 0, W - 1); cj = np.clip(((C[:, 1] - z0) / res).astype(int), 0, H - 1)
    p85 = float(np.percentile(acc[cj, ci], 85))
    lm = np.clip(acc / max(p85, 1e-6) * 0.8, 0.0, 1.0)
    img = Image.fromarray(np.rint(lm * 255).astype(np.uint8), 'L')
    img.save(os.path.join(trackdir, 'lightmap.png'), optimize=True)
    with open(os.path.join(trackdir, 'lightmap.json'), 'w') as f:
        json.dump({'x0': x0, 'z0': z0, 'w': W, 'h': H, 'res': res}, f, separators=(',', ':'))
    on = lm[cj, ci]
    log('lightmap %dx%d (%.1f m/px) : piste min %.2f · médiane %.2f · max %.2f' % (W, H, res, on.min(), np.median(on), on.max()))
    return dict(p85=p85, W=W, H=H)
