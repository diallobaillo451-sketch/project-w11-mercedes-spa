#!/bin/bash
# Red Bull Ring · scène du jeu depuis le zip du propriétaire → /workspace/f1-game/rbr9/assets/redbull (remplace entièrement l'ancienne)
#  tuiles regroupées par matériau (retile2.mjs : 13 tuiles, 156 primitives au lieu de 541) · UV2 + lightmaps Cycles (bake_all.sh)
#  · meshopt (normales int8 SANS filtre, EXPONENTIAL sur positions/UV flottants : expfilter_pack_v3) · LOD (make_track_lods)
#  · textures KTX2 UASTC + RDO + zstd 19 (make_ktx2_rdo.py) · means.json (tex_means.py)
set -e
H=/workspace/f1-game/wt_rbr/tools/rbr-rebuild; G=/workspace/f1-game/wt_rbr/source/game; W=/workspace/f1-game/rbr9/work
SRC=/workspace/f1-game/scratch/rbr_src/assets/redbull; LIVE=/workspace/f1-game/ghp/assets/redbull; O=/workspace/f1-game/rbr9/assets/redbull
rm -rf $O; mkdir -p $O/tex $O/lm
cd /workspace/f1-game/rbr9/lm
for g in $W/lm/t??_lm.gltf; do t=$(basename $g _lm.gltf)
  node pack.mjs $g $O/${t}_lm.gltf > /dev/null
  node pack.mjs $W/tiles/$t.gltf $O/$t.gltf > /dev/null          # repli (nuit, ?lm=0) : même géométrie sans UV2
  [ -f $W/lmout/${t}_lm.ktx2 ] && cp $W/lmout/${t}_lm.ktx2 $W/lmout/${t}_lm.png $O/lm/ || echo "lightmap manquante $t"
done
cp $SRC/base.gltf $SRC/base.bin $SRC/CREDITS.txt $O/
cp $SRC/tex/*.webp $O/tex/
# textures plus fines dans la version en ligne que dans le zip : on garde la plus grande
for f in $SRC/tex/*.webp; do b=$(basename $f); [ -f $LIVE/tex/$b ] || continue
  python3 -c "import sys;from PIL import Image;a=Image.open(sys.argv[1]).size;b=Image.open(sys.argv[2]).size;sys.exit(0 if b[0]>a[0] else 1)" $f $LIVE/tex/$b && cp $LIVE/tex/$b $O/tex/$b && echo "tex $b ← version en ligne (plus grande)"; done
python3 - <<'PY'
import json
M = json.load(open('/workspace/f1-game/rbr9/work/tiles/tiles.json'))
json.dump(M, open('/workspace/f1-game/rbr9/assets/redbull/tiles.json', 'w'))
print('tuiles', [t['id'] for t in M['tiles']])
PY
(cd $G && node tools/make_track_lods.mjs --tiles $O --force | tail -14)
rm -f /workspace/f1-game/rbr9/assets/redbull_lod_manifest.json
node $H/expfilter_pack_v3.mjs $O/t??.gltf $O/t??_lm.gltf $O/t??_lod.gltf $O/base.gltf
python3 $H/make_ktx2_rdo.py $O | tail -2
python3 - <<'PY'
import json, glob, os
from PIL import Image
d = '/workspace/f1-game/rbr9/assets/redbull/tex'; out = {}
for f in sorted(glob.glob(d + '/*.webp')):
    im = Image.open(f).convert('RGBA').resize((8, 8), Image.BOX); px = list(im.getdata()); n = len(px)
    out[os.path.basename(f)[:-5]] = [round(sum(p[k] for p in px) / n) for k in range(3)]
json.dump(out, open(d + '/means.json', 'w')); print('means', len(out))
PY
for f in $O/*.gltf; do node /workspace/f1-game/rbr9/lm/nchk3.mjs $f | tail -1; done | awk '{b+=$3; n+=$5} END {print "normales nulles", b, "/", n}'
du -sh $O
# tiles.json : octets de géométrie réels (tuile _lm, celle qui est chargée de jour)
python3 - <<'PY'
import json, os
O = '/workspace/f1-game/rbr9/assets/redbull/'; M = json.load(open(O + 'tiles.json'))
for t in M['tiles']:
    g = json.load(open(O + (t['file'].replace('.gltf', '_lm.gltf') if os.path.exists(O + t['file'].replace('.gltf', '_lm.gltf')) else t['file'])))
    t['geoBytes'] = sum(os.path.getsize(O + b['uri']) for b in g['buffers'] if 'uri' in b)
M['texSizes'] = {f'tex/{f}': os.path.getsize(O + 'tex/' + f) for f in sorted(os.listdir(O + 'tex')) if f.endswith('.webp')}
json.dump(M, open(O + 'tiles.json', 'w')); print('texSizes', len(M['texSizes']), 'geoBytes', sum(t['geoBytes'] for t in M['tiles']))
PY
