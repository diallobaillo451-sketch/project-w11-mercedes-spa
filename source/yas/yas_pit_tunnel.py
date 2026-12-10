#!/usr/bin/env python3
"""Yas Marina : sortie des stands par le tunnel (comme la vraie) → réécrit track_yas/pitlane.json.
Avant : le chemin rejoignait la piste à s≈136, AVANT le virage 1. Le vrai tracé : la voie des stands plonge dans le tunnel
(tunnel.json, déjà tenu par la physique), passe sous le virage 1 et remonte à droite de la piste après le virage 2.
Chemin = points des stands jusqu'à la tranchée + ligne centrale du tunnel + raccord de 70 m vers la piste (d → 3 m), pas de 2 m.
s / d (convention pitlane.json : d > 0 côté stands) recalculés sur la ligne centrale. Par défaut depuis la phase 14 ; ?pittun=0 recharge l'ancien chemin (pitlane_t1.json).
  python3 source/yas/yas_pit_tunnel.py
"""
import json, math
from pathlib import Path
import numpy as np
T = Path(__file__).resolve().parents[1] / 'game' / 'public' / 'track_yas'
src = T / 'pitlane_t1.json'   # chemin d'origine (sortie avant le virage 1, gardé pour ?pittun=0) ; sortie : pitlane.json (par défaut)
P = json.loads(src.read_text()); TU = json.loads((T / 'tunnel.json').read_text()); S = json.loads((T / 'surface.json').read_text())
cx, cz = np.array(S['cx']), np.array(S['cz']); N = len(cx); L = S['length']
tp = np.array([[p[0], p[1]] for p in TU['pts']])
# stands : jusqu'au dernier point encore à ≥ 13 m de la piste avant la tranchée (au-delà, l'ancien chemin coupe vers la piste)
keep = 0
for i in range(len(P['x'])):
    if abs(P['d'][i]) >= 13 or P['s'][i] > 4000: keep = i
    if P['s'][i] < 4000 and abs(P['d'][i]) < 13: break
pts = [(P['x'][i], P['z'][i]) for i in range(keep + 1)]
# raccord stands → entrée du tunnel (le point du tunnel le plus proche devant)
j0 = int(np.argmin(np.hypot(tp[:, 0] - pts[-1][0], tp[:, 1] - pts[-1][1])))
pts += [tuple(p) for p in tp[j0:]]
# sortie : 70 m dans l'axe de la piste en rejoignant d = ±3 m
def st(x, z):
    i = int(np.argmin((cx - x) ** 2 + (cz - z) ** 2)); tx, tz = cx[(i + 1) % N] - cx[i - 1], cz[(i + 1) % N] - cz[i - 1]; n = math.hypot(tx, tz)
    tx, tz = tx / n, tz / n; dd = (x - cx[i]) * tz - (z - cz[i]) * tx     # > 0 : droite (night_zones / tunnel)
    return i, tx, tz, dd
i, tx, tz, dd = st(*pts[-1])
# voie de sortie (relevé des barrières, vue de dessus phase 14) : à la sortie du tunnel (s≈505) la voie se resserre entre le mur extérieur
# (d≈16 → 13,5 m) et le bord de piste (7,3 m) ; elle se recale à LANE m dès s≈530, longe la piste jusqu'au bout du mur de séparation
# (s≈HOLD) puis rejoint la piste à d = 3 m en 70 m.
HOLD, LANE = 630, 11.0
sm = lambda t: t * t * (3 - 2 * t)
for k in range(1, (HOLD - i) // 2 + 36):
    s_ = (i + 2 * k) % N
    t1 = max(0.0, min(1.0, (s_ - i) / 18)); t2 = max(0.0, min(1.0, (s_ - HOLD) / 70))
    d1 = dd + (math.copysign(LANE, dd) - dd) * sm(t1)
    d_ = d1 + (math.copysign(3.0, dd) - d1) * sm(t2)
    a, b = cx[(s_ + 1) % N] - cx[s_ - 1], cz[(s_ + 1) % N] - cz[s_ - 1]; n = math.hypot(a, b)
    pts.append((cx[s_] + b / n * d_, cz[s_] - a / n * d_))
# rééchantillonnage à 2 m
pts = np.array(pts); seg = np.hypot(*np.diff(pts, axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)])
u = np.arange(0, cum[-1], 2.0); x = np.interp(u, cum, pts[:, 0]); z = np.interp(u, cum, pts[:, 1])
# signe : celui de l'ancien fichier (d > 0 côté stands)
sgn = 1.0 if P['d'][len(P['d']) // 2] * st(P['x'][len(P['d']) // 2], P['z'][len(P['d']) // 2])[3] > 0 else -1.0
out = {'x': [], 'z': [], 's': [], 'd': [], 'length': round(float(u[-1]), 1)}
for xi, zi in zip(x, z):
    i, _, _, dd = st(xi, zi); out['x'].append(round(float(xi), 2)); out['z'].append(round(float(zi), 2)); out['s'].append(int(i)); out['d'].append(round(float(sgn * dd), 2))
(T / 'pitlane.json').write_text(json.dumps(out, separators=(',', ':')))
print('points', len(x), 'longueur', out['length'], 'stands gardés jusqu\'à s', P['s'][keep], 'fin s', out['s'][-1], 'd', out['d'][-1])
