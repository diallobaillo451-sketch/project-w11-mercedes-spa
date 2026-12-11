#!/bin/bash
# Red Bull Ring · données physiques reconstruites depuis le zip du propriétaire (track_redbull/) — ordre :
# 1. sol physique recalé sur la géométrie visible (surfrebuild) · 2. voie des stands (genpit) · 3. murs invisibles retirés / murs visibles ajoutés (visbar)
set -e
cd /workspace/f1-game/wt_rbr/tools/rbr-rebuild
SRC=/workspace/f1-game/scratch/rbr_src/track_redbull; S=/workspace/f1-game/rbr9/site/track_redbull
mkdir -p $S; cp $SRC/surface.json $SRC/surface.bin $SRC/barriers.bin $SRC/grassmask.bin $S/; rm -f $S/pitlane.json
WRITE=1 python3 surfrebuild.py redbull track_redbull | tail -4
python3 genpit.py redbull track_redbull hwin=3 side=1 lin=330 keeph=6 $GENPIT | rg -v "^dbg"
python3 plotpit.py redbull track_redbull > /dev/null
WRITE=1 node visbar.ts redbull 2>&1 | rg "INVIS|écrit" | cut -c1-160
ADD=1 node visbar.ts redbull 2>&1 | rg "ajout"
# analyseur statique (circuits-fix 25c3f39) : segments bloquants sans mur visible neutralisés
GEO=/workspace/f1-game/rbr9/geo python3 ../circuits-fix/invisible/analyse.py --root /workspace/f1-game/rbr9/site --out /tmp/inv_fix --fix /workspace/f1-game/rbr9/fix redbull | tail -1
cp /workspace/f1-game/rbr9/fix/track_redbull/barriers.bin $S/barriers.bin
node pitdrive.ts redbull | tail -1; TEAM=williams node pitdrive.ts redbull | tail -1
