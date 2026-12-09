#!/bin/bash
# cuisson de toutes les tuiles de Monza : dépliage UV2 → Blender (ciel, rebond, soleil, 2 faces) → assemblage → KTX2
cd /workspace/w11-work/lm
K=/workspace/tools/ktx/KTX-Software-4.4.2-Linux-x86_64
run() { T=$1 R=$2; S1=$3 S2=$4 S3=$5 OCC=$6
  cp /workspace/w11-site/assets/monza/$T.gltf /workspace/w11-site/assets/monza/$T.bin /tmp/
  node unwrap.mjs /tmp/$T.gltf out/${T}_lm.gltf > logs/$T.unwrap.log 2>&1 || { echo "$T unwrap ECHEC"; return; }
  t0=$(date +%s); /workspace/tools/blender-4.2.3-linux-x64/blender -b -P bake.py -- $T $R $S1 $S2 $S3 $OCC > logs/$T.bake.log 2>&1
  python3 post.py $T > logs/$T.post.log 2>&1 && LD_LIBRARY_PATH=$K/lib $K/bin/ktx create --format R8G8B8A8_UNORM --assign-tf linear --encode uastc --uastc-quality 2 --zstd 19 --generate-mipmap --threads 8 out/${T}_lm.png out/${T}_lm.ktx2 \
    && rm -f out/${T}_s*_?.npy && cp out/${T}_lm.gltf out/${T}_lm.bin out/${T}_lm.ktx2 out/${T}_lm.png assets-lm/ && echo "$T ok $(( $(date +%s) - t0 ))s $(cat logs/$T.post.log)" || echo "$T ECHEC"
}
mkdir -p logs assets-lm
while read -r cmd; do eval "$cmd"; done < jobs.txt
echo TOUT_FINI
