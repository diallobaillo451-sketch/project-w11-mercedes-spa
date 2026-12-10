# assemble la lightmap : max des deux côtés (faces doubles / normales inversées), débruitage masqué, remplissage des marges
import numpy as np, sys
from PIL import Image
from scipy import ndimage as nd
T = sys.argv[1]; D = 'out/'; L = lambda n: np.load(D + n.replace('lm_', T + '_', 1) + '.npy')
sky = np.maximum(L('lm_sky_f'), L('lm_sky_b'))
sunb = np.maximum(L('lm_sunb_f'), L('lm_sunb_b'))
sund = np.maximum(L('lm_sund_f'), L('lm_sund_b')) * np.pi
mask = (L('lm_sky_f') > 0) | (L('lm_sky_b') > 0) | (sund > 0)
def mblur(a, s):
    m = mask.astype(np.float32); return np.where(mask, nd.gaussian_filter(a * m, s) / np.maximum(nd.gaussian_filter(m, s), 1e-4), 0)
sky = mblur(np.clip(sky, 0, 1.2), 1.2); sunb = mblur(sunb, 1.5); sund = mblur(np.clip(sund, 0, 1), 0.6)
img = np.stack([np.clip(sky, 0, 1), np.clip(sunb * 16, 0, 1), np.clip(sund, 0, 1)], -1)
# remplir les texels vides par diffusion (évite les bords noirs dans les mipmaps)
m = mask.copy()
for _ in range(12):
    s = nd.uniform_filter(img * m[..., None], (3, 3, 1)); c = nd.uniform_filter(m.astype(np.float32), 3)
    grow = (~m) & (c > 0); img[grow] = s[grow] / c[grow, None]; m = m | grow
img[~m] = (0.6, 0.05, 0.8)
out = (img[::-1] * 255 + 0.5).astype(np.uint8)   # Blender : rangée 0 = bas ; glTF/three (flipY=false) : rangée 0 = v=0 = haut
Image.fromarray(out).save(D + T + '_lm.png', optimize=True)
nz = mask
print('couverture', round(mask.mean(), 3), 'ciel p10/50/90', np.percentile(sky[nz], [10, 50, 90]).round(3), 'rebond p50/90', np.percentile(sunb[nz], [50, 90]).round(4), 'soleil p10/50', np.percentile(sund[nz], [10, 50]).round(3))
