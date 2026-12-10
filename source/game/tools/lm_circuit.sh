#!/bin/bash
# Cuisson lightmaps d'un circuit de jour (même pipeline que Monza) : lm_circuit.sh <dossier assets, ex. redbull>
# → /workspace/w11-work/lm/c/<circuit>/assets-lm (source durable) ; tuiles < 2000 triangles ignorées ; r ≥ 700 m → 2048², sinon 1024²
C=$1; L=/workspace/w11-work/lm; W=$L/c/$C; A=/workspace/w11-site/assets/$C; K=/workspace/tools/ktx/KTX-Software-4.4.2-Linux-x86_64
mkdir -p $W/out $W/logs $W/assets-lm; cd $W
python3 - "$A" > jobs.txt <<'PY'
import json, sys, math
T = [t for t in json.load(open(sys.argv[1] + '/tiles.json'))['tiles'] if t['id'] != 'base']
big = [t for t in T if t['tris'] >= 2000]
for t in sorted(big, key=lambda t: -t['tris']):
    nb = [u['id'] for u in T if u is not t and u['tris'] >= 200 and math.hypot(u['cx'] - t['cx'], u['cz'] - t['cz']) < t['r'] + u['r'] + 150]
    print('run', t['id'], *( (2048, 32, 24, 12) if t['r'] >= 700 else (1024, 48, 32, 16) ), ','.join(nb))
PY
OCCS=$(awk '{print $7}' jobs.txt | tr ',' '\n' | sort -u | tr '\n' ' ')
node $L/decomp2.mjs $A out $OCCS > logs/decomp.log 2>&1
run() { T=$1 R=$2; S1=$3 S2=$4 S3=$5 OCC=$6

  node $L/unwrap.mjs $A/$T.gltf out/${T}_lm.gltf > logs/$T.unwrap.log 2>&1 || { echo "$T unwrap ECHEC"; return; }
  t0=$(date +%s); LMD=$W/out/ /workspace/tools/blender-4.2.3-linux-x64/blender -b -P $L/bake.py -- $T $R $S1 $S2 $S3 $OCC > logs/$T.bake.log 2>&1
  python3 $L/post.py $T > logs/$T.post.log 2>&1 && LD_LIBRARY_PATH=$K/lib $K/bin/ktx create --format R8G8B8A8_UNORM --assign-tf linear --encode uastc --uastc-quality 2 --zstd 19 --generate-mipmap --threads 8 out/${T}_lm.png out/${T}_lm.ktx2 \
    && rm -f out/${T}_s*_?.npy && cp out/${T}_lm.gltf out/${T}_lm.bin out/${T}_lm.ktx2 out/${T}_lm.png assets-lm/ && echo "$T ok $R $(( $(date +%s) - t0 ))s $(cat logs/$T.post.log)" || echo "$T ECHEC"
}
while read -r cmd; do eval "$cmd"; done < jobs.txt
echo TOUT_FINI
