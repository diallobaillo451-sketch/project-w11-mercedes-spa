#!/bin/bash
# file d'attente des cuissons, un circuit après l'autre
for c in "$@"; do echo "== $c $(date +%H:%M)"; /workspace/w11-work/lm/lm_circuit.sh $c; echo "== fin $c $(date +%H:%M)"; done
