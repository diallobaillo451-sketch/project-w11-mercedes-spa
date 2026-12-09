#!/bin/bash
# Copie les lightmaps cuites (tools/lm_run_all.sh) dans la copie gh-pages, SANS commit ni push.
#   tools/lm_publish.sh <circuit> [dossier source=/workspace/w11-work/lm/assets-lm] [gh-pages=/workspace/w11-site]
# Fichiers : <tuile>_lm.gltf + <tuile>_lm.bin  → assets/<circuit>/      (géométrie dépliée UV2, meshopt)
#            <tuile>_lm.ktx2 + <tuile>_lm.png  → assets/<circuit>/lm/   (lightmap UASTC ; PNG = repli sans KTX2)
set -e
C=${1:?circuit}; SRC=${2:-/workspace/w11-work/lm/assets-lm}; GH=${3:-/workspace/w11-site}
D=$GH/assets/$C; mkdir -p "$D/lm"; n=0
for g in "$SRC"/t*_lm.gltf; do t=$(basename "$g" _lm.gltf)
  for f in "$SRC/${t}_lm.ktx2" "$SRC/${t}_lm.bin"; do [ -f "$f" ] || { echo "manque $f"; exit 1; }; done
  cp "$g" "$SRC/${t}_lm.bin" "$D/"; cp "$SRC/${t}_lm.ktx2" "$D/lm/"; [ -f "$SRC/${t}_lm.png" ] && cp "$SRC/${t}_lm.png" "$D/lm/"; n=$((n+1)); done
cd "$GH" && git add "assets/$C/"*_lm.gltf "assets/$C/"*_lm.bin "assets/$C/lm" && echo "$n tuiles prêtes dans $D (git add fait, pas de commit). Puis : sw.js (nouvelle version de cache), commit, push normal."
