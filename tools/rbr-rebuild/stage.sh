#!/bin/bash
# copie de test locale (jamais publiée) : gh-pages en liens durs + build de la branche + nouvelle scène / données RBR
set -e
S=/workspace/f1-game/stage_rbr; rm -rf $S; mkdir -p $S
cd /workspace/f1-game/ghp && find . -mindepth 1 -maxdepth 1 ! -name .git -exec cp -al {} $S/ \;
cp -r --remove-destination /workspace/f1-game/wt_rbr/source/game/dist/. $S/
rm -rf $S/assets/redbull $S/track_redbull
cp -r /workspace/f1-game/rbr9/assets/redbull $S/assets/redbull
mkdir -p $S/track_redbull && cp /workspace/f1-game/rbr9/site/track_redbull/{surface.json,surface.bin,barriers.bin,pitlane.json,grassmask.bin,crowd.bin,crowd_audio.json} $S/track_redbull/
du -sh $S/assets/redbull $S/track_redbull
