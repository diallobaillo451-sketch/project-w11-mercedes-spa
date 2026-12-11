import json, numpy as np, sys
from PIL import Image, ImageDraw
c, tdir = sys.argv[1], sys.argv[2]
R = np.load(f'/workspace/f1-game/rbr9/geo/{c}_r.npz'); x0, z0 = float(R['x0']), float(R['z0'])
im = Image.open(f'/workspace/f1-game/rbr9/geo/{c}_look.png').convert('RGB'); H = im.size[1]
P = json.load(open(f'/workspace/f1-game/rbr9/site/{tdir}/pitlane.json'))
X, Z = np.array(P['x']), np.array(P['z'])
px = (X - x0) / 0.5; pz = H - 1 - (Z - z0) / 0.5
dr = ImageDraw.Draw(im)
dr.line(list(zip(px, pz)), fill=(0, 255, 255), width=1)
cum = np.r_[0, np.cumsum(np.hypot(np.diff(X), np.diff(Z)))]
for t, p in P['boxes'].items():
    k = np.searchsorted(cum, p); dr.ellipse([px[k] - 3, pz[k] - 3, px[k] + 3, pz[k] + 3], outline=(255, 0, 255))
pad = 60; bx = (max(0, int(px.min()) - pad), max(0, int(pz.min()) - pad), min(im.size[0], int(px.max()) + pad), min(H, int(pz.max()) + pad))
cr = im.crop(bx); sc = min(1.0 * 1800 / cr.size[0], 3.0); cr = cr.resize((int(cr.size[0] * sc), int(cr.size[1] * sc)), Image.NEAREST); cr.save(f'/workspace/f1-game/rbr9/geo/{c}_pit.png'); print(cr.size)
