"""Atlas d'imposteurs (1024×512, 4×2 cases de 256²) à partir des rendus Blender (build_trees.py avec IMP_DIR) ;
couleur calée canal par canal sur l'albédo de l'atlas de feuillage × occlusion moyenne de la couronne 3D (≈ 0,8),
pour que l'imposteur et l'arbre 3D aient exactement la même teinte (aucun saut entre niveaux de détail).
python3 make_impostors.py IMP_DIR tree_atlas.png out.png"""
import sys
import numpy as np
from PIL import Image, ImageFilter
imp, atlas, out = sys.argv[1:4]
names = ['spruce_a', 'spruce_b', 'broad_a', 'broad_b', 'pine_a', 'pine_b', 'palm_a', 'palm_b']
A = np.asarray(Image.open(atlas).convert('RGBA')).astype(float)
reg = {'spruce': A[0:512, 0:512], 'broad': A[0:512, 512:1024], 'palm': A[512:768, 0:512], 'pine': A[512:768, 512:1024]}
ref = {k: v[v[..., 3] > 128][:, :3].mean(0) for k, v in reg.items()}
R = Image.new('RGBA', (1024, 512), (0, 0, 0, 0))
for i, n in enumerate(names):
    c = np.asarray(Image.open(f'{imp}/{n}.png').convert('RGBA')).astype(float)
    m = c[..., 3] > 128
    gain = ref[n.split('_')[0]] * 0.8 / np.maximum(1, c[m][:, :3].mean(0))
    c[..., :3] = np.clip(c[..., :3] * gain, 0, 255)
    R.paste(Image.fromarray(c.astype(np.uint8)), ((i % 4) * 256, (i // 4) * 256))
rgb = R.convert('RGB'); a = R.getchannel('A'); bl = rgb.filter(ImageFilter.GaussianBlur(4))
o = Image.composite(rgb, bl, a.point(lambda v: 255 if v > 8 else 0)); o.putalpha(a); o.save(out); print('ok')
