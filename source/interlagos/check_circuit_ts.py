# -*- coding: utf-8 -*-
"""Garde-fou de la CI : l'entrée `interlagos` de source/game/src/core/circuit.ts doit correspondre aux valeurs MESURÉES par la conversion
(track_interlagos/meta.json : zone des stands, secteurs, DRS). Si le modèle ou le convertisseur change, le job échoue au lieu de laisser
des valeurs périmées dans le jeu.   python3 check_circuit_ts.py <meta.json> <circuit.ts>
"""
import json, re, sys

meta = json.load(open(sys.argv[1], encoding='utf-8'))
ts = open(sys.argv[2], encoding='utf-8').read()
m = re.search(r"\n  interlagos: \{(.*?)\n  \},", ts, re.S)
if not m:
    raise SystemExit("entrée 'interlagos' introuvable dans circuit.ts")
blk = m.group(1)
N = meta['stations']
want_pit = (meta['pit']['limitFromS'], meta['pit']['limitToS'])
got_pit = tuple(int(x) for x in re.search(r"pit: \{ limitFromS: (\d+), limitToS: (\d+) \}", blk).groups())
want_gates = tuple(meta['gates_estimated'])
got_gates = tuple(int(x) for x in re.search(r"gates: \[(\d+), (\d+)\]", blk).groups())
drs_src = re.search(r"drs: length => (\[\[.*?\]\])", blk).group(1)
got_drs = [[(N - 1 if v.strip() == 'length' else int(v)) for v in z.split(',')] for z in re.findall(r"\[([^\[\]]+)\]", drs_src)]
want_drs = [list(z) for z in meta['drs_estimated']]
bad = []
if got_pit != want_pit: bad.append('pit : circuit.ts %s ≠ mesuré %s' % (got_pit, want_pit))
if got_gates != want_gates: bad.append('gates : circuit.ts %s ≠ estimé %s' % (got_gates, want_gates))
if got_drs != want_drs: bad.append('drs : circuit.ts %s ≠ estimé %s' % (got_drs, want_drs))
for k in ("trackDir: './track_interlagos/'", "sceneDir: './assets/interlagos/'"):
    if k not in blk: bad.append('manque ' + k)
if bad:
    raise SystemExit('circuit.ts (Interlagos) périmé :\n  ' + '\n  '.join(bad) + '\nrecopier le bloc « COPIE POUR circuit.ts » de la conversion')
print('circuit.ts (Interlagos) cohérent avec la conversion : pit %s, gates %s, drs %s' % (got_pit, got_gates, got_drs))
