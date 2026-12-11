# circuitlib — conversion d'un GLB de circuit en circuit jouable

Bibliothèque commune de `source/montreal/` et `source/magnycours/` (même méthode que `source/sepang/` et `source/marina/`, mise en commun et généralisée).
Python 3 + numpy, scipy, OpenCV, Pillow (scikit-image accélère le squelette mais n'est pas obligatoire pour la piste ; il est utilisé pour l'A* des stands).

| Module | Rôle |
|---|---|
| `glbio.py` | lecteur GLB sans dépendance 3D (géométrie monde, triangles par matériau), rasters, squelette de Zhang-Suen |
| `centerline.py` | masque d'asphalte, squelette, **routage par points de passage** (le squelette est un graphe : piste + voie des stands + routes de liaison), lissage |
| `physics.py` | `surface.json` / `surface.bin` / `grassmask.bin` : sections tous les ~1 m × 361 cellules de 25 cm (−45 … +45 m), hauteur, type de sol, largeur de piste, murs ; recentrage de la ligne centrale ; sol « secondaire » (passerelles) |
| `extras.py` | `barriers.bin` (barrières réelles dédoublonnées, chaînes alignées fusionnées, garde-fou virtuel là où il manque une barrière) et `crowd.bin` |
| `pit.py` | voie des stands : bande entre le muret et la façade des garages, entrée/sortie par A* sur l'asphalte réel, surface restaurée derrière le muret, portes dans les barrières, `pitlane.json` |
| `scene.py` | scène 3D en tuiles (`base.gltf`, `tNN.gltf/.bin`, textures WebP partagées, `tiles.json`) — format de `source/marina/marina_scene.py` |

Chaque circuit fournit seulement ses **tables** (`*_tables.py` : indice de matériau → type de sol / classe / barrière, points de passage, paramètres des stands).
Les matériaux du modèle ne sont jamais renommés.

## Principes retenus
- **Types de sol** : 0 vide · 1 asphalte · 2 vibreur · 3 tapis peint · 4 herbe · 5 gravier · 6 eau · 7 mur.
- **Murs seulement posés au sol** : une surface verticale dont la base est à plus de 1,5 m au-dessus du sol (poutre de pont, passerelle, dessous de tribune) n'est pas un mur.
- **Largeur de roulage** (`wl`, `wr`) mesurée sur l'emprise de la piste peinte ; la ligne centrale est recentrée dessus quand elle vient d'une surcouche de gomme (Montréal : la longueur recentrée tombe sur la longueur officielle, 4 361 m).
- **Case « mur » 45 cm avant le mur réel** : quand un mur longe la ligne blanche, la ligne de course garde une marge.
- **Stands** : chemin `pitlane.json` (x, z, s, d) sur l'asphalte du modèle, au moins 1,7 m de tout mur (A* avec coût de proximité), poteaux et pieds de passerelle écartés, porte découpée dans les barrières à l'entrée et à la sortie ; le muret des stands reste entier.
