#!/bin/bash
# planche avant/après lightmaps : lm_board.sh <id jeu> <s1,s2,s3>
C=$1; S=$2; O=/workspace/w11-work/lm/boards/$C; mkdir -p $O /workspace/w11-shots/phase13/lightmaps
cd /workspace/w11/source/game
CIRCUIT=$C LAP=$S NOHUD=1 W=14000 QS='&lm=0' BASE=http://127.0.0.1:5202/ timeout 900 node tests/_pitwide.mjs $O/avant > $O/avant.log 2>&1 &
CIRCUIT=$C LAP=$S NOHUD=1 W=14000 BASE=http://127.0.0.1:5202/ timeout 900 node tests/_pitwide.mjs $O/apres > $O/apres.log 2>&1 &
wait
python3 - "$C" "$O" <<'PY'
import sys, glob
from PIL import Image, ImageDraw, ImageFont
c, O = sys.argv[1:]; F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
A = sorted(glob.glob(O + '/avant_*.png')); w = 760; h = int(592 * w / 1280)
im = Image.new('RGB', (2 * w + 10, 34 + len(A) * (h + 6)), (20, 20, 20)); d = ImageDraw.Draw(im)
d.text((10, 6), c + ' : AVANT (sans lumière précalculée)', fill='white', font=F); d.text((w + 20, 6), 'APRÈS (lumière précalculée)', fill='white', font=F)
for i, a in enumerate(A):
    b = a.replace('/avant_', '/apres_'); y = 34 + i * (h + 6)
    im.paste(Image.open(a).convert('RGB').resize((w, h)), (0, y))
    try: im.paste(Image.open(b).convert('RGB').resize((w, h)), (w + 10, y))
    except Exception: pass
im.save('/workspace/w11-shots/phase13/lightmaps/' + c + '_avant_apres.jpg', quality=86)
PY
grep -h "stat\|cerr" $O/apres.log | cut -c1-260
