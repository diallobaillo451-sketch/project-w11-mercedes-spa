# Éclairage précalculé (lightmaps Cycles) — pipeline

Code jeu : `src/render/lightmap.ts` (shader, UV2 en Uint16), `renderer.ts` (`LM_TILES`, `lmLoad` / `lmRelease` : une lightmap par
tuile, chargée avec la tuile pleine qualité, libérée quand la tuile est garée). `?lm=0` coupe tout ; `lmk` (ciel), `lmb` (rebond),
`lms` (ombre du soleil) règlent les termes. Jour seulement (la nuit garde ses lightmaps d'émission).

Canaux : R = ciel (visibilité + rebond, 1 = dégagé), G = rebond du soleil (E/π × 16), B = lumière directe du soleil (visibilité × N·L).

## Cuire un circuit
Outils : Blender 4.2 (`/workspace/tools/blender-4.2.3-linux-x64`), KTX-Software 4.4.2 (`/workspace/tools/ktx`), dans
`/workspace/w11-work/lm` : `npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions watlas meshoptimizer`.
1. `node lm_decomp.mjs <tuiles…>` : copies non compressées (occulteurs pour Blender) — adapter le chemin du circuit.
2. `jobs.txt` : `run <tuile> <1024|2048> <éch. ciel> <éch. rebond> <éch. soleil> <voisines,…>` (voisines = tuiles à moins de r1+r2+150 m ;
   jamais `base`, dont les sols se superposent aux tuiles et noircissent la cuisson).
3. `lm_run_all.sh` : pour chaque tuile, dépliage UV2 (`lm_unwrap.mjs`, xatlas) → `lm_bake.py` (Cycles CPU, les 2 faces) →
   `lm_post.py` (max des 2 faces, débruitage masqué, marges) → KTX2 UASTC + mipmaps → `assets-lm/`.
4. Soleil : élévation/azimut dans `lm_bake.py` (= `assets/sky/sky.json`, azimut 215°). À changer si le ciel du circuit change.
5. Ajouter les tuiles à `LM_TILES` (lightmap.ts).

## Publier (seulement quand Baillo le demande)
`tools/lm_publish.sh <circuit>` copie dans la copie gh-pages (`/workspace/w11-site`) et fait `git add` ; puis build + bundle comme
d'habitude, nouvelle version de cache dans `sw.js`, commit, push normal (jamais de force).
Les fichiers ne sont pas dans la branche (public/assets est ignoré) : la source durable est `/workspace/w11-work/lm/assets-lm/`.

## Budget
2048² ≈ 5,6 Mo GPU (ASTC + mipmaps), 1024² ≈ 1,4 Mo ; UV2 4 o/sommet. Plafond LM_BUDGET = 18 Mo de lightmaps résidentes (renderer.ts ; Monza : 3 tuiles 2048² le long de la ligne droite = 17,3 Mo), la plus éloignée est rendue au-delà. Monza : 2048 pour t01, t10, t13 (stands, ligne droite),
1024 ailleurs.
