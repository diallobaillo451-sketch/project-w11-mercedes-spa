# Circuit Gilles-Villeneuve (Montréal, tracé 2019) — conversion GLB → circuit jouable

Modèle : `circuit_gilles_villeneuve_montreal_2019_layout.glb` (89 Mo, Dave Love / Tyler_Dave, CC BY 4.0 — voir `source/docs/SOURCES.md`). Le GLB n'est **pas versionné** (trop gros) :
le placer n'importe où et le passer en argument.

```
python3 source/montreal/build_montreal.py <circuit_gilles_villeneuve_montreal_2019_layout.glb> <sortie> [--only physics|extras|scene] [--analyze]
```
Dépendances : numpy, scipy, opencv-python, Pillow, scikit-image (≈ 25 s au total).

Produit :
- `<sortie>/track_montreal/` → à copier dans `source/game/public/track_montreal/` (déjà fait dans ce dépôt) : `surface.json`, `surface.bin`, `grassmask.bin`, `barriers.bin`, `pitlane.json` ;
- `<sortie>/assets/montreal/` → à publier avec le site (`./assets/montreal/`) : `tiles.json`, `base.gltf`, `t00…t09.gltf/.bin`, `tex/*.webp`, `ktx2.json`.

## Méthode
1. **Ligne centrale** = squelette de la surcouche de gomme `groove_01` (une seule boucle, sans embranchement), sens **horaire** comme le vrai circuit, départ à la ligne d'arrivée (trait blanc au bout de la grille, `START_XZ`). La gomme suit la trajectoire usée et non le milieu de la piste : la ligne est **recentrée** sur la largeur réelle de l'asphalte (3 passes). Longueur obtenue : **4 361,1 m** (officielle : 4 361 m).
2. **Sol** : table `montreal_tables.py` (indice de matériau → type). `GradientMat` (texture moitié herbe, moitié asphalte) est classé **triangle par triangle** d'après la couleur au centre de ses UV. Vibreurs `KerbMat`, gravier `GravelMat`, dégagements peints `Runoff*`, herbe `Grass*`.
3. **Murs et barrières** (`barriers.bin`, 8 226 segments) : béton `WallMat`, rails `GuardrailMat`/`ZinkMat`, pneus `TiresMat`, grillages, bâtiments proches ; seules les surfaces **posées au sol** comptent (la passerelle au-dessus de la piste n'est pas un mur) ; grillage retiré quand il est porté par un mur béton ; chaînes alignées fusionnées.
4. **Stands praticables** : la voie est à **gauche** du sens de course (côté est de la ligne droite). Zone s = 4 062 … 92 (392 m) entre le muret et la façade des garages ; entrée par la grande aire goudronnée avant la dernière chicane, sortie par l'ouverture du mur au bout de la voie puis l'aire goudronnée qui rejoint la piste après la ligne d'arrivée. Chemin 661 m, ≥ 1,7 m de tout mur ; porte découpée dans les barrières ; surface restaurée derrière le muret.
5. **Scène 3D** : 572 161 triangles en 10 tuiles + base, textures WebP (≤ 2048 px, 3,4 Mo), 35 Mo au total. Les 157 000 triangles de grillage passent en `MASK`, les arbres/herbes en `MASK`, la ville est gardée jusqu'à 1,5 km.

## Validation (Node, sans navigateur)
| Test | Résultat |
|---|---|
| `node tests/new_circuits.test.ts` (registre ↔ données ↔ stands) | OK |
| `TRACKDIR=public/track_montreal node tests/pitlane_circuit.test.ts` | arrivée en piste en 34,8 s, 0 choc, limiteur respecté |
| `TRACKDIR=public/track_montreal node tests/circuit_collision.test.ts` | OK |
| `TRACKDIR=public/track_montreal PACE=1.06 MU=1.0 LAPS=3 node tests/lap_circuit.test.ts` (réglages réels de l'autopilote du jeu) | 3/3 tours : 69,17 · 69,96 · 69,91 s ; 0,5 % hors piste ; 0 contact avec un mur |
| Rendu three.js de la scène (Chromium + SwiftShader) | départ, stands, épingle, plan vérifiés visuellement |

## Valeurs estimées (à confirmer si on dispose des données officielles)
- Zones DRS (3, dont la ligne droite des stands qui franchit la ligne) et secteurs (1/3 et 2/3) : lus sur la ligne centrale, pas sur les chronométrages officiels.
- Public : la scène n'a pas de silhouettes ; pas de `crowd.bin` (aucun matériau de gradin identifiable).
- Pole de référence de l'IA (`POLE_2020.can` = 70,240 s) : pole réelle 2019 (Vettel).
