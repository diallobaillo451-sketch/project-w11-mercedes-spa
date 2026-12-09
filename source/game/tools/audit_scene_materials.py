#!/usr/bin/env python3
"""Audit des matériaux des scènes publiées (une ligne par circuit) : alpha perdu (fond noir opaque), textures très claires,
« métal accidentel » (metallicFactor absent ⇒ métal = 1 sans carte), et table d'albédo des bâtiments trop clairs pour
src/render/trackFixes.ts (BRIGHT_ALBEDO : facteur = 0,38 / albédo linéaire moyen, borné à [0,5 ; 1]).
Usage : python3 tools/audit_scene_materials.py <dossier du site déployé, ex. clone de gh-pages>/assets/ [sortie.json]"""
import json, glob, os, re, sys
from PIL import Image
import numpy as np
SITE = sys.argv[1] if len(sys.argv) > 1 else 'public/assets/'
OUT = sys.argv[2] if len(sys.argv) > 2 else None
cache = {}
def stats(path):
    if path in cache: return cache[path]
    try:
        im = Image.open(path); a = np.array(im.convert('RGBA').resize((128, 128))).astype(float) / 255
        lum = a[..., :3] @ [0.3, 0.59, 0.11]
        r = dict(mode=im.mode, mean=float(a[..., :3].mean()), black=float((lum < 0.03).mean()), alpha=float((a[..., 3] < 0.5).mean()))
    except Exception: r = None
    cache[path] = r; return r
lin = lambda c: ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92
EXCL = re.compile(r'asph|road|groove|kerb|curb|line|grass|tree|bush|flag|adv|logo|sign|light|lamp|glass|sky|crowd|sand|grav|water|banner|led|paint|decal|tyre|tire|car|dirt|terrain|ground|carpet|merged', re.I)
out = {}
for d in sorted(os.listdir(SITE)):
    if not os.path.exists(os.path.join(SITE, d, 'tiles.json')): continue
    mats = {}
    for f in sorted(glob.glob(os.path.join(SITE, d, '*.gltf'))):
        if '_lod' in f: continue
        g = json.load(open(f))
        for m in g.get('materials', []):
            k = m['name']
            if k in mats: continue
            pb = m.get('pbrMetallicRoughness', {}); t = pb.get('baseColorTexture'); st = None; uri = None
            if t:
                tx = g['textures'][t['index']]; src = tx.get('source')
                if src is None and tx.get('extensions'): src = list(tx['extensions'].values())[0].get('source')
                if src is not None: uri = g['images'][src].get('uri')
                if uri:
                    p = os.path.join(os.path.dirname(f), uri)
                    st = stats(p) if not p.endswith('.ktx2') else (stats(p[:-5] + '.webp') if os.path.exists(p[:-5] + '.webp') else None)
            mats[k] = dict(alphaMode=m.get('alphaMode', 'OPAQUE'), factor=pb.get('baseColorFactor'), tex=uri, st=st,
                           metal=pb.get('metallicFactor', 1) >= 0.99 and 'metallicRoughnessTexture' not in pb, rough=pb.get('roughnessFactor', 1),
                           cls=m.get('extras', {}).get('w11_class'), src=m.get('extras', {}).get('w11_src'))
    out[d] = mats
    lost = [k for k, v in mats.items() if v['st'] and v['alphaMode'] == 'OPAQUE' and v['st']['black'] > 0.35]
    metal = [k for k, v in mats.items() if v['metal']]
    bright = {}
    for k, v in mats.items():
        if v['alphaMode'] == 'BLEND' or EXCL.search(k): continue
        f3 = (v['factor'] or [1, 1, 1])[:3]
        a = lin(v['st']['mean']) * sum(f3) / 3 if v['st'] else (sum(f3) / 3 if v['factor'] and not v['tex'] else None)
        if a and a > 0.40: bright[k] = round(max(0.5, min(1, 0.38 / a)), 2)
    print(f"== {d}: {len(mats)} matériaux\n  alpha perdu ? {lost}\n  métal accidentel : {metal}\n  albédo trop clair : {bright}")
if OUT: json.dump(out, open(OUT, 'w'), indent=0)
