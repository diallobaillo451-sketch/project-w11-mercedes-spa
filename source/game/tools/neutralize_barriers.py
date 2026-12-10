#!/usr/bin/env python3
"""Neutralise (envoie à 1e7) les segments de barrière FANTÔMES (sans géométrie visible) listés par tests/_phantom.mjs.
usage : neutralize_barriers.py <barriers.bin> <phantom.json> [d_max=16] [found_max=0.5]  (écrit en place, sauvegarde .orig si absente)"""
import json, struct, sys, shutil, os
import numpy as np
f, pj = sys.argv[1], sys.argv[2]; dmax = float(sys.argv[3]) if len(sys.argv) > 3 else 16; fmax = float(sys.argv[4]) if len(sys.argv) > 4 else 0.5
orig = '/workspace/w11-work/barorig/' + f.strip('/').replace('/', '_') + '.orig'; os.makedirs(os.path.dirname(orig), exist_ok=True)
if not os.path.exists(orig): shutil.copy(f, orig)   # l'original reste HORS du dépôt gh-pages
b = bytearray(open(orig, 'rb').read()); n = struct.unpack_from('<I', b, 0)[0]
S = np.frombuffer(b, dtype='<f4', count=n * 4, offset=28).copy().reshape(n, 4)
sel = [r[7] for r in json.load(open(pj)) if r[5] < fmax and min(abs(r[1]), abs(r[3])) < dmax]
S[sel] = 1e7
b[28:28 + n * 16] = S.astype('<f4').tobytes(); open(f, 'wb').write(b); print(f, 'segments neutralisés', len(set(sel)), '/', n)
