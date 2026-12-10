# Classe GT — Ferrari 296 GT3

Une voiture GT s'ajoute au jeu sans toucher aux F1 : même modèle physique (`physics/vehicle.ts`), autres paramètres.

## Comment ça s'insère
- `physics/params.ts` : `W11` est l'objet de paramètres lu à l'exécution par toute la physique. Les champs ajoutés pour les classes (`engine`, `gearRefRpm`,
  `clutchRpm0/K`, `downshift*`, `fuelFlowCap`, `engineBrake*`, `brakeFadeT`, `underbody`, `contour`, `damperKnee`, `isGT`…) ont par défaut la valeur F1 :
  **la W11 reste identique au bit près** (tests/physics.test.ts : 1:41.483 avant et après).
- `physics/gt3.ts` : `GT3_PHYS` (voiture) et `GT3_TYRE` (pneus slicks). `physics/cars2020.ts` : `GT_CARS` + `applyCarPhysics('gt296')`
  qui pose ces valeurs dans `W11` (le même objet `W11.tyre` est muté sur place) et les retire en revenant à une F1.
- `physics/powertrain.ts` : boîte reconstruite par `rebuildGears()` à chaque changement de classe ; moteur à courbe de couple si `W11.engine` est défini.
- `Vehicle.reconfigure()` : reconstruit géométrie, masse, pneus et aides après un changement de classe ; `Game.rebuildLine()` recalcule la ligne de course et le pilote auto.
- Rendu : `tools/build_gt_car.mjs` convertit le GLB brut ; `meta.driver === false` (public/cars/gt296.json) = pas de pilote F1 greffé, casque / HANS / volant du modèle,
  œil de la caméra cockpit sur le casque, volant tourné de ±200° par `carRig.ts`.
- Son : `audio/gtEngine.ts` pilote Engine_Sim (`v6tt`) avec la vitesse des roues, le rapport, les gaz et le frein de la physique.

## Valeurs (P = publié, M = mesuré sur le modèle 3D, E = estimé, puis calibré)
| | valeur | |
|---|---|---|
| empattement, voies AV / AR | 2,660 m ; 1,694 / 1,687 m | M |
| rayons de roue AV / AR | 0,3389 / 0,3508 m (pneus 680 / 710 mm) | M |
| masse mini, répartition AV | 1 260 kg ; 44,5 % | P / E |
| moteur | V6 3,0 L twin-turbo ≈ 405 kW, limiteur 8 300 tr/min, courbe de couple | E |
| boîte | séquentielle 6 rapports, 290 km/h à 7 500 tr/min en 6ᵉ | E |
| aéro | ClA 3,8 m² (≈ 1 100 kgf d'appui à 250 km/h) · CdA 1,05 m² · 40 % d'appui à l'AV, sans DRS ni effet de sol | E |
| pneus | μ0 2,05, sensibilité à la charge 0,09 ; fenêtre 76–106 °C (C4) | E |

Résultats (tests/gt.test.ts) : 0-100 km/h 2,8 s · 0-200 8,7 s · pointe 294 km/h à plat · ≈ 2 g latéral à 70 km/h, ≈ 2,7 g à 215 km/h · sous-virage léger à la limite ·
Spa en pilote auto **2:15,4**, 0 choc, tours identiques à 0,1 s. Référence réelle : Superpole des 24 h de Spa en Ferrari 296 GT3 = 2:13,97 (2024) et 2:15,79 (2025)
(sources ferrari.com). Le grip et l'appui sont des estimations (E) réglées pour retrouver ce chrono, comme la W11 l'est sur la pole 2020.

## Ajouter une autre GT
1. `node tools/build_gt_car.mjs brut.glb public/cars/<id>_hi.glb public/cars/<id>.json <id>` (adapter `CFG` : noms de maillages / matériaux).
2. Copier `GT3_PHYS` en `physics/<id>.ts` (dimensions : voir le JSON produit), déclarer la voiture dans `GT_CARS`.
3. `tests/gt.test.ts` : ajouter l'id ; recaler `profileMuM / profileMuA` avec `tests/_measure.ts` puis `tests/_gtlap.ts`.

## Limites connues
- Pas d'adversaires GT : le plateau IA (`race/`) est F1 ; en GT, seuls essais libres, contre-la-montre et démonstration sont proposés.
- Pas de retard de turbo modélisé (la réponse à l'accélérateur est immédiate) ; le son, lui, a son spool Engine_Sim.
- Le niveau et le timbre du V6 de synthèse n'ont été vérifiés que par mesure (RMS), pas à l'oreille.
- Pas de LOD, de flou de roue ni de dégâts visuels propres à la GT (les pièces avant/arrière sont découpées par géométrie comme sur la safety car).
