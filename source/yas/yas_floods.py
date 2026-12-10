#!/usr/bin/env python3
"""Yas Marina : mâts de projecteurs (floods.json) d'après le vrai circuit (Musco, ~100-120 mâts, éclairage uniforme).
Un mât tous les SPACING m, en alternance gauche / droite, posé derrière le premier mur (wallL / wallR + RECUL m), tourné vers la piste.
Aucun mât dans la voie des stands (on passe de l'autre côté) ni dans la tranchée du tunnel de sortie des stands.
  python3 source/yas/yas_floods.py   → source/game/public/track_yas/floods.json  { n, p: [x, y, z]…, a: [angle]… } (même format que Marina)
"""
import json, math
from pathlib import Path
import numpy as np
T = Path(__file__).resolve().parents[1] / 'game' / 'public' / 'track_yas'
SPACING, RECUL = 44.0, 3.0
S = json.loads((T / 'surface.json').read_text()); P = json.loads((T / 'pitlane.json').read_text()); TU = json.loads((T / 'tunnel.json').read_text())
cx, cy, cz = (np.array(S[k], float) for k in ('cx', 'cy', 'cz')); N = len(cx)
wl = np.clip(np.nan_to_num(np.array(S['wallL'], float), nan=12.0), 6, 25); wr = np.clip(np.nan_to_num(np.array(S['wallR'], float), nan=12.0), 6, 25)
avoid = np.array(list(zip(P['x'], P['z'])) + [(p[0], p[1]) for p in TU['pts']])
p, a = [], []
for k, s in enumerate(np.arange(0, S['length'], SPACING)):
    i = int(s) % N; tx, tz = cx[(i + 1) % N] - cx[i - 1], cz[(i + 1) % N] - cz[i - 1]; n = math.hypot(tx, tz); tx, tz = tx / n, tz / n
    for side in ((1, -1) if k % 2 else (-1, 1)):          # côté voulu, puis l'autre si la voie des stands / le tunnel est là
        nx, nz = (tz, -tx) if side > 0 else (-tz, tx)       # même convention que night_zones.py (side > 0 → wallR)
        w = (wr if side > 0 else wl)[i] + RECUL
        x, z = cx[i] + nx * w, cz[i] + nz * w
        if np.min(np.hypot(avoid[:, 0] - x, avoid[:, 1] - z)) < 9.0: continue
        # pas trop près de la piste ailleurs (virage serré : l'autre bout de la piste)
        if np.min(np.hypot(cx - x, cz - z)) < w - 1.0: continue
        p += [round(x, 2), round(float(cy[i]), 2), round(z, 2)]; a.append(round(math.atan2(-nx, -nz), 4)); break
(T / 'floods.json').write_text(json.dumps({'n': len(a), 'p': p, 'a': a}, separators=(',', ':')) + '\n')
print('mâts', len(a))
