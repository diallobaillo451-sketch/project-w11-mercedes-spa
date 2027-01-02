# V49 · Mesures et limites

## Rendu sur les 17 circuits

Le chargement des secteurs continue d'anticiper les virages et les changements de caméra. Le téléchargement de fond de toutes les textures KTX2 du circuit actif est désactivé par défaut. Les 1 396 références totalisent les manifestes des 17 circuits. Leur nombre ne mesure ni les octets économisés ni le nombre de textures uniques. Le Nürburgring dispose de 84 secteurs. Sepang n'en a qu'un et gagnerait à être redécoupé hors ligne.

Sur la vue principale, TrackVisibility vérifie les boîtes englobantes des longs objets fixes avec une marge de 2 m. Il restaure leur visibilité après le rendu, même en cas d'erreur. Il exclut les objets animés et les émetteurs d'ombres. Les objets derrière une tribune mais dans le champ restent potentiellement visibles. Pour isoler chaque changement, ajouter `tightCull=0` ou `prefetch=all` à la requête.

Mesure sur les fichiers glTF décodés, sans textures. 32 positions par circuit, champ vertical de 64°, rapport 2,1. Sur 544 vues, 3 011 des 90 593 soumissions de maillages et 7 129 875 des 196 665 602 triangles passent le test de sphère mais sont hors champ selon la boîte. Ces compteurs géométriques précèdent les passes de rendu, le tri des matériaux et les ombres.

| Circuit | Secteurs | KTX2 | Maillages | Écartés | Triangles | Écartés |
|---|---:|---:|---:|---:|---:|---:|
| sepang | 1 | 0 | 2463 | 112 | 12975434 | 312716 |
| nurburgring | 84 | 106 | 7345 | 124 | 13497325 | 255127 |
| spa | 13 | 77 | 4313 | 143 | 12715931 | 463941 |
| monza | 15 | 57 | 2915 | 74 | 13618830 | 360227 |
| barcelona | 13 | 114 | 4314 | 219 | 19216839 | 1027613 |
| silverstone | 13 | 65 | 6085 | 171 | 12302368 | 424458 |
| marina | 14 | 97 | 5327 | 205 | 9903127 | 373225 |
| redbull | 14 | 98 | 3306 | 126 | 14011938 | 566244 |
| bahrain | 15 | 96 | 7003 | 96 | 7144365 | 132271 |
| hungaroring | 15 | 107 | 6314 | 259 | 7701437 | 417822 |
| interlagos | 12 | 94 | 6121 | 302 | 7115072 | 395180 |
| imola | 19 | 89 | 5384 | 96 | 12721205 | 241040 |
| albertpark | 15 | 103 | 5103 | 136 | 10781041 | 332865 |
| shanghai | 60 | 92 | 7109 | 287 | 11270305 | 335232 |
| yas | 17 | 79 | 6718 | 266 | 10258963 | 510475 |
| magnycours | 15 | 100 | 8589 | 328 | 14222486 | 747057 |
| montreal | 11 | 22 | 2184 | 67 | 7208936 | 234382 |

En mode automatique mobile le jeu vise 60 i/s et peut essayer 40 ou 30 selon les temps de trame. Après une période stable il retente une cadence supérieure, avec des essais plus espacés en cas de rechute. Le mode de sécurité reste limité. À 60 Hz, 40 i/s imposent une alternance de durées de trame. La cadence est testée sur des séries synthétiques. Aucun FPS mesuré sur appareil Apple. Le rendu logiciel Chromium avec agent utilisateur iPhone a atteint les feux de Silverstone avec 19 IA, 10 équipes et zéro préchargement global. Les appels de rendu changent fortement pendant le chargement progressif.

## Départ, herbe et caméra

Les deux catégories de pilotes utilisent la même table de grille. Le nez est placé 2,92 m devant le centre. La ligne de chronométrage peut précéder la grille. Sur 15 pistes les repères viennent de la géométrie livrée. P19 à Monza est interpolée, P6 et P10 à Barcelone sont ajustées pour éviter des échantillons de mur. Pour Imola et Interlagos les 20 cases n'ont pas pu être isolées avec certitude. La peinture de remplacement et la position des voitures partagent les mêmes coordonnées. Les contrôles portent sur le centre, quatre empreintes approximatives et l'espacement de 340 places. La conformité au centimètre aux circuits réels reste à vérifier.

![Départ en T-cam à Silverstone](grid.jpg)

La T-cam élargit progressivement son champ entre 23 et 91 m/s, de 62° à 66,2° au réglage par défaut. L'effet périphérique dépend du profil. À Silverstone, les brins courts, les bandes de tonte et les variations de couleur sont propres au circuit. Comparaison en laboratoire de surface au même point, à 390 m.

![Herbe avant](grass-before.jpg)
![Herbe après](grass-after.jpg)

## Course

Sur 10 tours ou moins, pas de changement de gomme programmé sur le sec. Les dégâts, les pénalités, l'usure excessive et la pluie restent des motifs d'arrêt. Le carburant estimé inclut un tour de formation. Sur Spa, un scénario en simulation de trajectoire a terminé dix tours avec zéro arrêt pour les vingt voitures. Les tests de plans vérifient 3, 10 et 20 tours. Le risque de neutralisation scénarisée dépend désormais de la distance. Les contacts au départ tiennent compte de la proximité et du rapprochement.

Sur piste sèche, le niveau de difficulté agit sur les marges de dépassement et le point de freinage. Aucun bonus de grip. Sur 360 s à Spa, niveau 85, graine 7 et jusqu'à dix IA physiques, la médiane des meilleurs tours chronométrés est passée de 137,475 à 111,225 s. La référence a eu sept abandons et la nouvelle course un abandon et trois arrêts. Le trafic et les incidents diffèrent, ces temps ne permettent pas d'isoler le gain de vitesse pure ni de prédire le niveau face à un joueur particulier.

**Échec sous la pluie à Spa.** Sur 480 secondes, arrivée de la pluie à 35 s. L'anticipation utilise le plafond d'adhérence à venir et le pilote module les gaz selon le patinage arrière. La Safety Car choisit ses pneus au déploiement. Dans ce scénario, le nombre de tête-à-queue passe de 20 à 4 et les abandons de 4 à 2. Les signalements de blocage passent de 13 à 17, avec des répétitions pour certaines voitures. Les 17 IA encore en lice ont été équipées pour la pluie. Seules 4 IA ont signé un tour valide sur les 15 requises par le test. La progression du peloton après les arrêts simultanés et les neutralisations reste à diagnostiquer. Ne pas utiliser les changements de classement de ce scénario comme un nombre de dépassements propres.

## Reproduction

Depuis source/game, avec les dépendances installées, Node 24 et W11_ASSETS pointant sur la racine locale de gh-pages (qui contient assets). Les scénarios hybrides peuvent varier selon les affectations physiques et les incidents. Les tests de grille, de stratégie et de géométrie sont distincts.

```sh
npm run lint && npm run build && npm run test:unit
export W11_PUBLIC_ASSETS="$W11_ASSETS"
node tests/grid_marks.test.ts
node tests/short_race.test.ts
node tests/pace_grids.test.ts
node tests/track_visibility.test.ts
node tests/field_lod.test.ts
export CIRCUIT_ID=spa HMAX=10 DIFF=85 SEED=7 LAPS=10
SEC=360 node tests/ai_field_phase6.test.ts
SEC=480 RAIN_AT=35 INCIDENTS=1 LAPT=1 node tests/ai_field_phase6.test.ts
```

Pour valider la cadence réelle, répéter sur iPhone une grille complète puis plusieurs tours en T-cam avec les mêmes réglages et relever moyenne, 1 % bas et temps de trame après chauffe. Comparer les deux options de diagnostic séparément. La référence de déploiement précédente est 35e8f202eae898367a682eefc1aa89dab3fd2819.
