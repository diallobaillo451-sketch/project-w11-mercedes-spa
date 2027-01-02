# V51 · Retour à l’accueil classique et essais en course

Le menu et la navigation reprennent la V49. La V50 reste dans l’historique. Captures Chromium avec SwiftShader, 844 × 390, Silverstone, qualité basse. Le contrôle visuel précède le dernier réglage des pilotes. Le rendu est identique dans le code final.

![Menu](menu51.jpg)
![Départ en T-cam](t51.jpg)

## Public et rendu

Les 17 fichiers crowd.bin sont lus. Spa garde ses 8 785 emplacements. Sur les 16 autres, le générateur intersecte les triangles sous chaque emplacement puis teste les matériaux, la hauteur, la pente et la cohérence de 44 voisins. Les deux niveaux et les drapeaux partagent un masque. Il reste 315 329 candidats sur 609 941. Les emplacements douteux ont été masqués, aucun nouveau siège n’a été inventé. Les matériaux génériques peuvent laisser passer des erreurs. Barcelone est prioritaire pour une reconstruction manuelle avec seulement 294 candidats retenus sur 45 000, Montréal en conserve 4 248. Régénérer après modification de la géométrie ou de l’ordre des sièges, même à effectif inchangé.

Depuis source/game, avec W11_ASSETS pointant sur la racine des ressources de production et Python avec NumPy et SciPy disponibles, utiliser un dossier de travail vide.

```sh
node tools/check-seats.mjs /tmp/stands
python tools/seat-mask.py /tmp/stands
node tests/crowd-seats.test.ts
node tests/field_lod.test.ts
node tests/ai_difficulty.test.ts
npm run lint && npm run test:unit && npm run build
```

Le public détaillé passe à 80 m sur mobile, 110 m ailleurs. Les silhouettes restent jusqu’à 700 m. Phase d’animation calculée au chargement, distance au carré dans le shader. À Silverstone, 254 centres de blocs proches testés avec les mêmes points avant et après. Moyenne de 282 321 à 165 967 triangles de public dans les blocs actifs avant élimination hors champ, drapeaux exclus. Ce test isole la charge géométrique potentielle. Aucune mesure de FPS, de température ou de temps GPU sur iPhone.

Les dix paires de modèles LOD1 et LOD2 passent le test de présence des pièces. Une décision de détail par image, orientation normalisée, animation des pièces évitée au-delà du dernier niveau. Le saut de taille intermittent reste à reproduire sur appareil. T-cam avancée de 8,5 cm et relevée de 3,5 cm. Contrôle du bas de l’image sur une seule voiture et un seul format.

## Pilotes

Les 20 codes de 2020 ont des réglages de jeu pour la réaction, le freinage et les duels. Ces estimations ne sont pas de la télémétrie officielle. Pendant 1,6 s les voitures surveillent leur file effective avant de prédire le retour à la trajectoire. Le pilote vise davantage l’intérieur des limites. Freinage retardé après le premier tour sur piste sèche dégagée et sans plat important. Les niveaux 105 et 110 modifient la prise de décision sans ajouter d’adhérence. Le mode hybride conserve des voitures distantes simplifiées.

```sh
W11_PUBLIC_ASSETS="$W11_ASSETS" HMAX=10 SEC=360 LAPS=10 DIFF=100 SPD=1 INCIDENTS=1 LAPT=1 PIT_TRACE=1 SEED=7 node tests/ai_field_phase6.test.ts
```

Spa sec, jeu configuré sur dix tours, simulation limitée à 360 secondes par variante. Une seule graine. Les incidents et le trafic modifient les chronos.

| Mesure | V49 | V51 |
|---|---:|---:|
| Meilleur tour IA | 103,783 s | 103,017 s |
| Médiane des meilleurs tours IA | 125,137 s | 110,283 s |
| Débordements estimés après le premier tour | 1 531 / 14 984 | 841 / 17 741 |
| Vitesse médiane à 2, 6 et 10 s en km/h | 79, 191, 45 | 80, 183, 64 |
| Têtes-à-queue, abandons, blocages | 1, 1, 0 | 2, 0, 0 |
| Arrêts | 5 | 2 pour dégâts |

Le proxy de débordement utilise le centre de la voiture plus ou moins un mètre. Il ignore le lacet et la position exacte des roues. La baisse à six secondes et les tête-à-queue restent à travailler. Trois variantes écartées ont donné respectivement 132,358 s, 107,033 s et 114,737 s de médiane. La plus rapide a produit onze arrêts. Le choix final privilégie la course complète et les limites de piste. Il faudra répéter sur plusieurs graines, sous la pluie et avec des grilles entièrement physiques.

## Dix chantiers proposés, à développer

### Immersion

1. Radio d’ingénieur tactique qui suit un rival, annonce sa fenêtre d’arrêt et révise le plan si le trafic change.
2. Ambiance spatiale propre aux tribunes, avec une vague sonore qui suit les dépassements et se répercute dans les stands.
3. Tour de formation jouable avec préparation des pneus, observation des rivaux et procédure de mise en grille.
4. Rivalités persistantes sur le championnat, mémoire des duels et choix de défense selon les attaques précédentes.
5. Réalisation automatique des moments décisifs avec ralenti synchronisé sur la télémétrie et choix de caméra sans interrompre la conduite.

### Visuel

1. Trajectoire évolutive où la gomme déposée et la ligne sèche suivent les roues du peloton.
2. Panaches de pluie par roue modulés par la hauteur d’eau, avec visibilité et gouttes sur la T-cam.
3. Tribunes reconstruites rangée par rangée, zones de supporters par écurie et drapeaux locaux coordonnés.
4. Dégâts visuels progressifs, carbone marqué, caoutchouc ramassé et poussière propre à chaque surface.
5. Couverture nuageuse mobile qui déplace les ombres sur les reliefs et modifie les reflets des carrosseries.
