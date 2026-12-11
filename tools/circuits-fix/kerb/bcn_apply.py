# Barcelone : vibreurs générés retenus (sorties extérieures + apex 10 + sortie du virage 2 côté droit) → kerbs.json + cellules type 2
import json, numpy as np, sys, os
sys.path.insert(0, '/workspace/f1-game/cf/kerb')
from kerbgen import cells
src = '/workspace/f1-game/stage_cf/track_barcelona'; out = '/workspace/f1-game/cf/overlay/track_barcelona'
meta = json.load(open(src + '/surface.json')); N, ND, D0, DS, ds = meta['N'], meta['ND'], meta['D0'], meta['DSTEP'], meta['ds']
g = np.fromfile('/workspace/f1-game/cf/kerb/bcn_surface_avant_kerbs.bin', dtype='<u2')[:N * ND].reshape(N, ND).copy()
gen = json.load(open('/workspace/f1-game/cf/kerb/bcn2/kerbs.json'))['seg']
keep = [s for s in gen if s['kind'] == 'sortie' or s['corner'] == 10]
# virage 2 (gauche, apex ≈ 899) : vibreur de sortie à l'extérieur (droite), le modèle n'en a pas
wr = np.array(meta['wr']); WR = np.array(meta['wallR'])
i0, i1 = 905, 982; n = i1 - i0
es = [float(min(wr[i], WR[i] - 1.4)) for i in range(i0, i1)]
from scipy.ndimage import gaussian_filter1d
es = list(gaussian_filter1d(np.array(es), 1.5, mode='nearest'))
ramp = 3; ws = [round(1.0 * max(0.15, min(1.0, (q + 0.5) / ramp, (n - q - 0.5) / ramp)), 3) for q in range(n)]
keep.append(dict(corner=2, kind='sortie', side=1, i0=i0, e=[round(v, 3) for v in es], w=ws))
nset = 0
for sg in keep:
    for q, (e, w) in enumerate(zip(sg['e'], sg['w'])):
        i = (sg['i0'] + q) % N
        for j in cells(sg['side'], e, w, D0, DS, ND):
            if (g[i, j] & 7) in (1, 4): g[i, j] = (g[i, j] & ~np.uint16(7)) | np.uint16(2); nset += 1
os.makedirs(out, exist_ok=True)
g.astype('<u2').tofile(out + '/surface.bin')
json.dump(dict(v=1, N=N, ds=ds, seg=keep), open(out + '/kerbs.json', 'w'), separators=(',', ':'))
print(len(keep), 'segments', sum(len(s['e']) for s in keep), 'stations', nset, 'cellules')
