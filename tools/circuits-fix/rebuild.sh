# circuits-fix : régénère les voies des stands (overlay) puis les collisions visibles — ordre : genpit → visbar WRITE → visbar ADD
G() { c=$1; shift; echo "== $c"; python3 genpit.py $c track_$c hwin=3 "$@" 2>&1 | rg "zone|chemin|façade|restaur|neutral"; python3 plotpit.py $c track_$c >/dev/null; }
G2() { echo "== $1"; python3 genpit.py $1 $2 hwin=3 2>&1 | rg "zone|chemin|façade|restaur|neutral"; python3 plotpit.py $1 $2 >/dev/null; }
G redbull side=1
G2 albertpark track_albert_park_2018
G hungaroring
G2 imola track_imola_2024
G bahrain side=1 minw=5
G marina side=-1
G barcelona side=1
G magnycours side=-1 keep=1
G montreal side=-1 keep=1
G interlagos side=-1 keep=1 hwin=6
G nurburgring side=1 edge=4 minw=5 maxw=8.5
G shanghai side=1 maxd=40 maxw=13 lin=120 lout=120 wallpen=40
cd ../audit
for c in redbull albertpark hungaroring imola bahrain marina barcelona magnycours montreal interlagos nurburgring shanghai; do
  [ $c = marina ] && rm -f /workspace/f1-game/cf/overlay/track_marina/barriers.bin
  WRITE=1 node visbar.ts $c 2>&1 | rg INVIS | cut -c1-80; ADD=1 node visbar.ts $c 2>&1 | rg ajout
done
echo FINRB
