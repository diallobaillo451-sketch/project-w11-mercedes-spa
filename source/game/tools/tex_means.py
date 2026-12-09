#!/usr/bin/env python3
"""Couleur moyenne (sRGB 0-255) de chaque texture tex/<hash>.webp → tex/means.json.
Sur iPhone les textures arrivent en KTX2 (ASTC) : illisibles côté CPU, et la copie CPU est libérée après l'envoi au GPU.
Le jeu (groundRoles.ts, teinte du sol par circuit) lit donc ces moyennes précalculées au lieu de la texture."""
import json, sys, glob, os
from PIL import Image
root = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'
for d in sorted(glob.glob(os.path.join(root, '*', 'tex'))):
    out = {}
    for f in sorted(glob.glob(os.path.join(d, '*.webp'))):
        try:
            im = Image.open(f).convert('RGBA').resize((8, 8), Image.BOX)
            px = list(im.getdata()); n = len(px)
            out[os.path.basename(f)[:-5]] = [round(sum(p[i] for p in px) / n) for i in range(3)]
        except Exception as e:
            print('!', f, e)
    json.dump(out, open(os.path.join(d, 'means.json'), 'w'), separators=(',', ':'))
    print(d, len(out))
