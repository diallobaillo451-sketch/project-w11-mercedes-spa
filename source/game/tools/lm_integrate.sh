#!/bin/bash
# après cuisson : copie vers gh-pages (git add), LM_TILES, build dev, planche. lm_integrate.sh <dossier assets> <id jeu> <s1,s2,s3>
A=$1; ID=$2; S=$3; cd /workspace/w11/source/game
bash tools/lm_publish.sh $A /workspace/w11-work/lm/c/$A/assets-lm | tail -1
python3 - "$A" "$ID" <<'PY'
import sys, os, re
A, ID = sys.argv[1:]; T = sorted(f[:-8] for f in os.listdir(f'/workspace/w11-work/lm/c/{A}/assets-lm') if f.endswith('_lm.gltf'))
f = 'src/render/lightmap.ts'; s = open(f).read()
m = re.search(r"export const LM_TILES: Record<string, string\[\]> = \{(.*?)\n?\}\n", s, re.S); body = m.group(1)
ent = dict(re.findall(r"(\w+): (\[[^\]]*\])", body)); ent[ID] = '[' + ', '.join(f"'{t}'" for t in T) + ']'
new = "export const LM_TILES: Record<string, string[]> = {\n" + ',\n'.join(f"  {k}: {v}" for k, v in ent.items()) + "\n}\n"
s = s[:m.start()] + new + s[m.end():]; open(f, 'w').write(s); print(ID, len(T), 'tuiles')
PY
npx tsc --noEmit -p tsconfig.json && bash /workspace/w11-work/deploy_dev.sh | tail -1 && bash /workspace/w11-work/lm/lm_board.sh $ID $S
