#!/usr/bin/env python3
"""Après addwalls.py : neutralise les segments AJOUTÉS (index ≥ n0) que analyse.py classe « bloquants » (sur la bande de piste,
un vibreur ou le couloir des stands) — un mur visible ajouté ne doit jamais fermer la piste ni le chemin des stands.
Usage : prune_added.py <circuit> <piste> <n0> <rapport.json> [overlay=/workspace/f1-game/cf/overlay]"""
import json, sys, numpy as np, os
sys.path.insert(0, os.path.dirname(__file__)); import analyse as A, addwalls as W
c, t, n0, rp = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
OV = (sys.argv[5] if len(sys.argv) > 5 else '/workspace/f1-game/cf/overlay') + '/' + t
R = json.load(open(rp)); kill = sorted({b['seg'] for b in R['blocking'] if b['seg'] >= n0})
S, K = A.load_barriers(OV + '/barriers.bin'); S = S.astype(np.float32).copy()
S[kill] = 1e7; W.write_barriers(OV + '/barriers.bin', S, K); print(c, 'ajoutés neutralisés (bloquants):', len(kill), '/', len(S) - n0)
