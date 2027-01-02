# V54 · Dynamique des monoplaces et conduite des IA

## Audit et décisions

La simulation existante calcule la rotation des roues, les forces combinées, le différentiel, le freinage, les ressorts, les amortisseurs et les barres antiroulis. Elle intègre la caisse à six degrés de liberté et gère déjà les contacts, le moteur et l’ERS. Conservation du solveur à pas fixe pour que le joueur et les adversaires en physique complète utilisent Vehicle. Les budgets mobiles permettent encore de réduire la fréquence des IA éloignées (120 au lieu de 240 Hz) et leur nombre en physique complète.

|Priorité|Fichier dans source/game/src|Problème et conséquence|Intervention et contrôle|Difficulté|
|---|---|---|---|---|
|Critique|race/hybrid.ts|L’usure moyenne écrasait les différences entre roues|Conserver quatre états par train et tester la sortie puis le retour en physique complète|Élevée|
|Élevée|physics/tyre.ts et tread.ts|Les sculptures chauffaient presque pareil à sec|Capacité thermique par gomme, flexion des pavés et usure, banc à trois hauteurs d’eau|Élevée|
|Élevée|physics/env.ts|Le maxi-pluie était pénalisé même dans une forte lame d’eau avant aquaplanage|Saturation progressive des intermédiaires commune au planificateur et au contact|Moyenne|
|Élevée|physics/tyre.ts|Pression mal adaptée aux températures des gommes pluie|Calcul en température et pression absolues, comparaison sec et pluie|Moyenne|
|Élevée|race/sim.ts|Calage inverse du grip sur le chrono et puissance partagée entre circuits|Construire les profils depuis moteur, masse, appui et traînée, borner la consigne et restaurer la voiture active|Élevée|
|Élevée|race/tuning.ts et data.ts|Écarts comprimés et chronos de référence modifiés|Rétablir les écarts et les références de Bottas et Verstappen, vérifier les dix profils|Faible|
|Élevée|race/driver.ts|Relance et freinage trop peu sensibles à la saturation des pneus|Moduler les commandes par le glissement mesuré et la compétence, vérifier les chronos et sorties|Élevée|
|Élevée|race/sim.ts et driver.ts|Files immobilisées en épingle humide|Marge progressive à vitesse de marche, convergence plus tardive des files, plafond humide par moteur|Élevée|
|Élevée|physics/vehicle.ts|Une glissade transversale conservait l’appui de la marche avant|Employer le carré de la vitesse axiale positive pour l’appui, conserver le vent relatif pour la traînée|Moyenne|
|Moyenne|physics/vehicle.ts|Butée de compression par pas, différente selon la fréquence|Limite à 4,8 m/s multipliée par le pas, essais de freinage sur quatre surfaces|Faible|

Le mode réduit utilise une enveloppe longitudinale tenant compte du virage, de la puissance et de la traînée. Il reste une approximation. Les profils 2020 sont des estimations. Les [qualifications de Spa 2020](https://www.formula1.com/en/results/2020/races/1051/belgium/qualifying) servent au calage. Elles ne constituent donc pas une validation indépendante. Aucune position finale imposée. Le réglage 110 déjà déployé pour un nouveau profil a été repris dans ui/menu.ts, race/sim.ts et race/ai-difficulty.ts. Les réglages sauvegardés sont conservés.

## Essais en peloton

19 adversaires, joueur en pilotage automatique, difficulté 110. Les meilleurs tours incluent les effets du trafic. La médiane porte sur les meilleurs tours disponibles de chaque pilote, avec des populations différentes en V53 et V54.

|Circuit et durée|IA chronométrées|Meilleur tour|Médiane|Blocages|Têtes-à-queue|Abandons|Arrêts IA|
|---|---:|---:|---:|---:|---:|---:|---:|
|Spa sec V53, 255 s|6|115,967 s|134,846 s|4|8|3|7|
|Spa sec V54, 255 s|19|106,479 s|112,958 s|0|0|0|0|
|Spa pluie V54, 310 s|19|127,987 s|134,442 s|0|1|0|1|
|Monza sec V54, 245 s|18|116,600 s|125,617 s|0|2|1|0|

À Spa, la part d’échantillons où la demi-largeur de 1 m dépasse la piste après le premier tour passe de 572/6489 à 639/9449 sur le sec. Ce compteur inclut les vibreurs et ne juge pas les infractions. Sous la pluie, il atteint 828/11181. La première variante humide enregistrait huit blocages avant 40 s. À Monza, Russell a subi un accident à 5 381 m, suivi de deux tête-à-queue dans les 11 m suivants. Vérifier la détection des obstacles et la ligne locale avant de généraliser les gains de Spa. Les scénarios courts ne démontrent ni la stabilité d’un Grand Prix, ni un gain de FPS.

## Banc pneumatique

180 secondes à 120 et 240 Hz, air 22 °C, sol 32 °C. Cycles imposés de 6 s à 60 kW puis 9 s à 2 kW, puissances divisées par 1 + hauteur d’eau en mm. Évaluation finale du coefficient de friction effectif à 4 kN et 65 m/s. Écarts entre fréquences inférieurs à 0,1 °C et à 0,001 d’usure. C4/C3/C2 représentent ici tendre, médium et dur. Les sélections changent selon le circuit.

|Gomme|Température à sec|Usure à sec|μ sec|μ à 0,5 mm|μ à 1,5 mm|
|---|---:|---:|---:|---:|---:|
|C4|103,8 °C|33,7 %|2,752|0,179|0,155|
|C3|102,9 °C|23,2 %|2,728|0,170|0,146|
|C2|102,0 °C|17,6 %|2,694|0,160|0,136|
|I|123,2 °C|fin de vie|1,099|2,028|1,179|
|W|143,6 °C|fin de vie|0,777|1,765|1,790|

Le banc continue d’injecter de l’énergie même après épuisement de la gomme. Le maxi-pluie atteint la limite interne de 1,1 d’usure. Ces températures ne prédisent ni une durée de vie en piste ni des relevés Pirelli. Les pertes des slicks dans l’eau demandent une validation à d’autres vitesses.

```mermaid
xychart-beta
    title "Adhérence effective en fin de cycle"
    x-axis ["Sec", "0,5 mm", "1,5 mm"]
    y-axis "Coefficient" 0 --> 2.2
    bar [1.099, 2.028, 1.179]
    line [0.777, 1.765, 1.790]
```

Barres pour les intermédiaires, courbe pour les maxi-pluie.

## Vérification mécanique et limites

Sur piste plane, 0–100 km/h en 2,50 s contre 2,58, 0–200 en 4,48 s contre 4,61. Pointe de 328 km/h et 342 avec DRS. Le freinage idéal de 300 à 80 km/h en 74 m et le pic latéral de 5,91 g restent à confronter à la télémétrie. À partir de 45 m/s, après une seconde de freinage en courbe, vitesses longitudinales de 18,26 m/s sur asphalte, 24,72 sur vibreur, 30,18 sur herbe et 30,55 sur gravier. L’appui quadruple entre 25 et 50 m/s. Les dix voitures passent les contrôles de transfert de charge. Géométrie, suspension et certains paramètres de transmission restent communs. Les essais ne couvrent pas les 20 pilotes sur tous les circuits, les longs relais ou les performances thermiques sur iPhone.

## Reproduction depuis source/game avec Node 24

Utiliser comme racine des ressources la copie locale de gh-pages contenant track et track_monza. Les outils de simulation peuvent réécrire les rapports locaux.

```sh
export W11_PUBLIC_ASSETS=/chemin/vers/gh-pages
export W11_ASSETS="$W11_PUBLIC_ASSETS"
npm run lint
npm run test:unit
npm run build
node tests/dynamics54.test.ts
node tests/ai_difficulty.test.ts
node tests/short_race.test.ts
node tests/field_tyres.test.ts
node tests/rain_phase5.test.ts
node tests/tyre_thermal.test.ts
DIFF=110 SEC=255 SEED=7 LAPT=1 MAX_STUCK=0 node tests/ai_field_phase6.test.ts
DIFF=110 SEC=310 SEED=7 START_W=rain PLAYER_TYRE=W LAPT=1 MAX_STUCK=0 node tests/ai_field_phase6.test.ts
CIRCUIT_ID=monza DIFF=110 SEC=245 SEED=12 INCIDENTS=1 LAPT=1 node tests/ai_field_phase6.test.ts
PROF=1 node tests/_ai_pace.ts 10 2 spa
```
