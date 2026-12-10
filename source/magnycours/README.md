# Circuit de Nevers Magny-Cours (Grand Prix) — conversion GLB → circuit jouable

Modèle : `circuit_de_nevers_magny-cours_2019_layout.glb` (64 Mo, Dave Love / Tyler_Dave, CC BY 4.0 — voir `source/docs/SOURCES.md`). Le GLB n'est **pas versionné**.

```
python3 source/magnycours/build_magnycours.py <circuit_de_nevers_magny-cours_2019_layout.glb> <sortie> [--only physics|extras|scene] [--analyze] [--debug-centerline]
```
Dépendances : numpy, scipy, opencv-python, Pillow, scikit-image (≈ 30 s). Sorties : `track_magnycours/` (→ `source/game/public/`) et `assets/magnycours/` (→ site).

## Méthode
Les 100 matériaux du modèle s'appellent tous `TYREWALLD1.004_N` : la classification est donc faite **sur les textures et la géométrie** (voir `magnycours_tables.py`) : asphalte n°17, lignes blanches n°40, dégagements goudronnés n°14, béton n°13/9, **vibreurs rouge et blanc n°15/11/10**, herbe n°8/4/16/12, gravier n°7, étang n°6 ; murs : rails n°53, pneus n°44/47/43/46, grillages n°19/63, façades.
1. **Ligne centrale** : l'asphalte contient la piste, la voie des stands, des routes de liaison et de service. Le muret des stands est retiré du masque (zone `PIT_CUT_BOX` seulement), puis le squelette (un graphe) est parcouru par plus courts chemins entre 26 **points de passage** (`WAYPOINTS`, dans l'ordre de course, accrochés aux seuls pixels d'au moins 5 m de demi-largeur). Résultat : une boucle simple, 360° de rotation, sens **horaire** (grand arc à l'ouest, bande du haut, épingle de l'infield, bande basse, grande diagonale de droite puis virage du bas avant la ligne droite des stands). Le sens est confirmé par la grille : elle est derrière la ligne d'arrivée dans le sens nord-ouest, l'entrée des stands se détache avant le virage du bas et la sortie se fond dans la piste après la passerelle. Longueur : **4 480,8 m** (officielle : 4 411 m, +1,6 % : ligne médiane plutôt que trajectoire).
2. **Passerelles** : cinq passerelles en béton beige (n°85/87/88) enjambent la piste. Elles sont déclarées « sol secondaire » (`GROUND_LOW`) : utilisées seulement là où il n'y a pas de sol principal, sinon le tablier serait pris pour la piste (sauts de hauteur de 1,6 m par mètre au départ).
3. **Barrières** : 23 927 segments (pneus 13 733, rails 8 370, béton 1 651, objets 173), garde-fou virtuel là où il manque une barrière.
4. **Stands praticables** : voie à **gauche** du sens de course sur la ligne droite des stands (côté sud-ouest). Bande de 9,5 m entre le muret et les garages (s = 4 278 … 40), entrée par la bretelle qui se détache avant l'épingle du bas (points de passage `entry_via` lus sur le plan), sortie par le couloir entre le mur de gauche et la pointe du muret, sous la passerelle (`exit_via`). Chemin 377 m, ≥ 2 m de tout mur, poteaux et pieds de passerelle écartés, portes découpées dans les barrières ; limiteur sur 266 m.
5. **Scène 3D** : 926 144 triangles en 14 tuiles + base (50 Mo), 101 textures WebP (1,1 Mo). Les ~115 000 silhouettes de public du modèle (231 000 triangles, matériau n°90) passent de `BLEND` à `MASK` ; fond panoramique photographié (n°21, ≈ 9 m par pixel) et cartes d'herbe sur fond noir (n°38) retirés. Pas de `crowd.bin` : le public est dans le modèle.

## Validation (Node, sans navigateur)
| Test | Résultat |
|---|---|
| `node tests/new_circuits.test.ts` | OK |
| `TRACKDIR=public/track_magnycours node tests/pitlane_circuit.test.ts` | arrivée en piste en 24,8 s, 0 choc, limiteur respecté |
| `TRACKDIR=public/track_magnycours node tests/circuit_collision.test.ts` | OK |
| `TRACKDIR=public/track_magnycours PACE=1.06 MU=1.0 LAPS=3 node tests/lap_circuit.test.ts` | 3/3 tours : 74,50 · 76,49 · 76,44 s ; 0,5 % hors piste ; 0 contact avec un mur |
| Rendu three.js de la scène (Chromium + SwiftShader) | plan, ligne droite des stands, grille vérifiés visuellement |

## Valeurs estimées
- **Pole de référence de l'IA (`POLE_2020.mgc` = 72,5 s) : ESTIMATION** — plus de Grand Prix à Magny-Cours depuis 2008, donc pas de pole 2019/2020 ; 72,5 s = vitesse moyenne de pole ≈ 219 km/h sur 4,411 km, entre Montréal (223) et Barcelone (222).
- Zones DRS (4) et secteurs (1/3, 2/3) : lus sur la ligne centrale, pas sur les chronométrages officiels.
