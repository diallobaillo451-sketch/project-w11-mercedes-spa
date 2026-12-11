#!/usr/bin/env python3
"""Élargit la grille physique (surface.bin, ±45 m d'origine) à ±W m pour que les routes visibles des stands qui s'éloignent
de la piste (Silverstone : entrée et sortie à ~100 m) aient un sol réel au lieu de la colonne de bord répétée (mur invisible).
Les nouvelles cellules sont remplies depuis la géométrie rendue (raster cf/geo/<c>_r.npz) : hauteur du sol visible,
type d'après le matériau (asphalte → 1, vibreur → 2, murs → 7, autre sol → 4, rien → 0) ; hors raster : colonne de bord recopiée
(physique inchangée). Usage : widen.py <circuit> <piste> <W> [root=…] → cf/overlay/<piste>/surface.json + surface.bin"""
import json, os, sys, numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A
c, tdir, Wd = sys.argv[1], sys.argv[2], float(sys.argv[3]); opt = dict(a.split('=') for a in sys.argv[4:])
ROOT = opt.get('root', '/workspace/f1-game/ghp'); OUT = f'/workspace/f1-game/cf/overlay/{tdir}'
m = json.load(open(f'{ROOT}/{tdir}/surface.json')); N, ND, D0, DS = m['N'], m['ND'], m['D0'], m['DSTEP']
g = np.fromfile(f'{ROOT}/{tdir}/surface.bin', np.uint16)[:N * ND].reshape(N, ND)
if -D0 >= Wd: print(c, 'déjà ±', -D0); sys.exit()
add = int(round((Wd + D0) / DS)); sd = int(opt.get('side', 0))   # side=1 : à droite seulement, -1 : à gauche, 0 : les deux
aL = add if sd <= 0 else 0; aR = add if sd >= 0 else 0
ND2 = ND + aL + aR; D02 = D0 - aL * DS
G = np.zeros((N, ND2), np.uint16); G[:, aL:aL + ND] = g
G[:, :aL] = g[:, :1]; G[:, aL + ND:] = g[:, -1:]
cx, cy, cz = np.array(m['cx']), np.array(m['cy']), np.array(m['cz'])
tx = np.roll(cx, -2) - np.roll(cx, 2); tz = np.roll(cz, -2) - np.roll(cz, 2); n = np.hypot(tx, tz); tx /= n; tz /= n
R = np.load(f'{A.GEO}/{c}_r.npz'); gh, gm, wall, wlo, href = R['gh'], R['gm'], R['wall'], R['wlo'], R['href']; x0, z0 = float(R['x0']), float(R['z0']); mats = list(R['mats'])
Hr, Wr = gm.shape
# matériaux : vote de la grille d'origine (comme genpit)
T0 = (g & 7)
V = {}
for i in range(0, N, 2):
    for j in range(0, ND, 3):
        t = T0[i, j]
        if t in (0, 7): continue
        dd = D0 + j * DS; jz, jx = int((cz[i] + tx[i] * dd - z0) / 0.5), int((cx[i] - tz[i] * dd - x0) / 0.5)
        if 0 <= jz < Hr and 0 <= jx < Wr and gm[jz, jx] >= 0: V.setdefault(int(gm[jz, jx]), np.zeros(8, int))[t] += 1
mtype = np.full(len(mats) + 1, 4, np.uint16)
for k, v in V.items():
    if v.sum() >= 40: mtype[k] = int(np.argmax(v[1:6]) + 1)
wallm = (wall > href + 0.3) & (wlo < href + 1.3)
# cellules nouvelles : ne remplir que celles dont la ligne centrale la plus proche est bien i (sinon la cellule n'est jamais lue)
ctr = cKDTree(np.c_[cx, cz]); filled = 0
for side in (0, 1):
    js = np.arange(0, aL) if side == 0 else np.arange(aL + ND, ND2)
    if not len(js): continue
    dd = D02 + js * DS
    X = cx[:, None] - tz[:, None] * dd[None]; Z = cz[:, None] + tx[:, None] * dd[None]
    jz = ((Z - z0) / 0.5).astype(int); jx = ((X - x0) / 0.5).astype(int)
    ok = (jz >= 0) & (jz < Hr) & (jx >= 0) & (jx < Wr)
    jzc, jxc = np.clip(jz, 0, Hr - 1), np.clip(jx, 0, Wr - 1)
    has = ok & (gm[jzc, jxc] >= 0)
    _, nn = ctr.query(np.c_[X.ravel(), Z.ravel()]); nn = nn.reshape(X.shape)
    mine = np.abs(((nn - np.arange(N)[:, None]) + N // 2) % N - N // 2) <= 3
    sel = has & mine
    h = gh[jzc, jxc] - cy[:, None]
    t = np.where(wallm[jzc, jxc], 7, mtype[np.where(gm[jzc, jxc] >= 0, gm[jzc, jxc], len(mats))])
    cellv = ((np.clip(np.round(h / 0.01), -4095, 4095) + 4096).astype(np.int64) << 3 | t).astype(np.uint16)
    sub = G[:, js]; sub[sel] = cellv[sel]; G[:, js] = sub; filled += int(sel.sum())
# cellules d'origine hors piste (au-delà du bord + 3 m) dont le sol VISIBLE est de l'asphalte : la grille du bake y avait
# herbe / gravier / vide (routes de service, entrée des stands) → asphalte à la hauteur visible
if int(opt.get('fixin', 1)):
    wl_, wr_ = np.array(m['wl']), np.array(m['wr']); dd = D0 + np.arange(ND) * DS
    X = cx[:, None] - tz[:, None] * dd[None]; Z = cz[:, None] + tx[:, None] * dd[None]
    jz = ((Z - z0) / 0.5).astype(int); jx = ((X - x0) / 0.5).astype(int)
    ok = (jz >= 0) & (jz < Hr) & (jx >= 0) & (jx < Wr); jzc, jxc = np.clip(jz, 0, Hr - 1), np.clip(jx, 0, Wr - 1)
    out_ = (dd[None] > wr_[:, None] + 3) | (dd[None] < -(wl_[:, None] + 3))
    gmv = gm[jzc, jxc]; vt = np.where(gmv >= 0, mtype[np.where(gmv >= 0, gmv, len(mats))], 0)
    sub = G[:, aL:aL + ND]; t0 = sub & 7
    cand = ok & out_ & (vt == 1) & ~wallm[jzc, jxc] & np.isin(t0, (0, 4, 5)) & (np.abs(gh[jzc, jxc] - href[jzc, jxc]) < 1.6)
    h = gh[jzc, jxc] - cy[:, None]
    cellv = ((np.clip(np.round(h / 0.01), -4095, 4095) + 4096).astype(np.int64) << 3 | 1).astype(np.uint16)
    sub[cand] = cellv[cand]; G[:, aL:aL + ND] = sub; print(c, 'cellules d\'origine hors piste passées en asphalte visible :', int(cand.sum()))
os.makedirs(OUT, exist_ok=True)
m2 = dict(m); m2['ND'] = int(ND2); m2['D0'] = float(D02); m2['note_widen'] = f'grille élargie {D02:g}…{D02 + (ND2 - 1) * DS:g} m (widen.py, sol visible) — {filled} cellules nouvelles'
json.dump(m2, open(OUT + '/surface.json', 'w'), separators=(',', ':')); G.tofile(OUT + '/surface.bin')
print(c, f'grille {ND} → {ND2} colonnes ({D02:g}…{D02 + (ND2 - 1) * DS:g} m), cellules remplies depuis la géométrie : {filled}, {G.nbytes / 1e6:.1f} Mo')
