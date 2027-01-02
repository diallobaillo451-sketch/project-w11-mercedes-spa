# V45 · Livrées, contact au sol et trajectoires

Référence source e42151c, publication précédente 2d32bf0. Les mesures viennent de Node 24 et Chromium avec SwiftShader sous Linux. Aucun chiffre de cadence sur appareil Apple.

## Peinture et textures

Quatre réponses au soleil et à la pluie dans `render/livery.ts`. Graphite pour Mercedes, satin pour Ferrari, Red Bull et AlphaTauri, nacré pour McLaren, Racing Point et Alfa Romeo, brillant pour les autres équipes. Ces choix artistiques restent à confronter à des photos calibrées. Le masque des encres claires repose sur la luminance et la saturation de la livrée. Une zone blanche de peinture peut être prise pour un logo. Le vernis mouillé se lisse indépendamment de la base. Les reflets restent appuyés sur le capot moteur.

Captures du banc `tests/render-lab.html?car=ferrari&close` en 800 × 450, avec les modèles du jeu, un éclairage fixe et une piste de test. Les modèles adverses sont chargés sans pilote pour ce contrôle. Ajouter `&wet` pour la pluie.

| Finition | Capture | Appels de rendu | Triangles |
|---|---|---:|---:|
| Graphite | [Mercedes](render-v45/w11.jpg) | 173 | 413 513 |
| Satin | [Ferrari](render-v45/ferrari.jpg) | 70 | 99 244 |
| Nacré | [McLaren](render-v45/mclaren.jpg) | 64 | 96 247 |
| Brillant | [Williams](render-v45/williams.jpg) | 66 | 99 351 |

Ces compteurs couvrent toute la scène de test. Le modèle Mercedes détaillé mérite un contrôle du coût en cockpit. Dans `fieldView.ts`, chaque texture partagée est préparée une seule fois par modèle et le filtrage des couleurs compressées est borné par le préréglage et le GPU. Dans `texCap.ts`, les textures verticales suivent la plus grande dimension et l'échec du contexte 2D conserve la source. Aucun nouvel atlas à télécharger en course. Le test des roues lit les vrais fichiers des dix équipes et trouve quatre roues et deux pivots avant sur chacune.

## Physique

Dans `physics/vehicle.ts` et `contact.ts`, la barre antiroulis ne peut plus créer de charge par écrêtage indépendant. Sur 80 combinaisons le transfert conserve la somme de l'essieu et chaque charge reste entre 0 et 26 kN. Une roue délestée perd ses efforts, son glissement longitudinal est remis à zéro et sa dérive décroît. Deux tableaux par voiture sont réutilisés pour le calcul implicite des forces.

Sur le banc `node tests/physics.test.ts`, 0–100 km/h en 2,58 s, 0–200 en 4,61 s, 328 km/h sans DRS et 342 avec. Le freinage idéal 300–80 en 74,1 m et le pic latéral de 5,92 g demandent une validation par télémétrie. À Spa en solo, trois tours valides, meilleur 1 min 41,200 s contre 1 min 41,122 s avant. Après le premier tour, 0 pas déclaré hors piste contre 376 avant et 0 choc après modification.

## Circuits

`track/racingLine.ts` tient compte des limites chronométriques même sur un vibreur praticable. Sur 86 928 points de 17 pistes, le centre planifié reste dans les limites. La voiture peut encore dévier. Essai distinct avec `TRACKDIR=public/track PACE=1 MU=.92 LAPS=1 node tests/lap_circuit.test.ts`, départ lancé à 100 m, première arrivée sur chaque piste. Les deux colonnes donnent le pourcentage de pas avec au moins une roue sur la surface. La trajectoire de cet essai utilise zéro itération d'optimisation.

| Dossier | Herbe ou gravier (%) | Mur (%) |
|---|---:|---:|
| public/track/ | 0.32 | 0.00 |
| public/track_albert_park_2018/ | 0.00 | 0.00 |
| public/track_bahrain/ | 0.98 | 0.00 |
| public/track_barcelona/ | 1.00 | 0.03 |
| public/track_hungaroring/ | 2.73 | 0.00 |
| public/track_imola_2024/ | 4.81 | 0.00 |
| public/track_interlagos/ | 0.10 | 0.00 |
| public/track_magnycours/ | 0.92 | 0.00 |
| public/track_marina/ | 0.11 | 0.00 |
| public/track_montreal/ | 1.49 | 0.00 |
| public/track_monza/ | 0.00 | 0.00 |
| public/track_nurburgring/ | 1.11 | 0.00 |
| public/track_redbull/ | 0.47 | 0.00 |
| public/track_sepang/ | 0.00 | 0.00 |
| public/track_shanghai/ | 1.43 | 0.00 |
| public/track_silverstone/ | 0.00 | 0.00 |
| public/track_yas/ | 0.55 | 0.00 |

## Course à Spa

Commande depuis `source/game` avec les ressources de production sous public et Node 24 (ou définir W11_PUBLIC_ASSETS pour la grille).

```sh
DIFF=85 LAPS=3 SEED=7 SEC=400 INCIDENTS=1 MAX_STUCK=0 node tests/ai_field_phase6.test.ts
```

19 adversaires, sec, même graine. Les essais comparatifs ont été instrumentés pour suivre les incidents. Le plafond optionnel MAX_STUCK permet de faire échouer le contrôle sur une file immobilisée même si assez de voitures terminent. Il ne modifie pas leur comportement.

| Variante | Signalements de blocage | Têtes-à-queue | Abandons |
|---|---:|---:|---:|
| Référence | 1 | 3 | 1 |
| Trajectoire seule | 3 | 1 | 1 |
| Physique expérimentale seule | 7 | 3 | 0 |
| Trajectoire et physique expérimentale | 14 | 3 | 2 |
| Version livrée | 0 | 0 | 2 |

Le lissage exponentiel de la dérive au sol a été écarté. Il reste limité aux roues délestées. La version livrée a un meilleur tour IA de 122,667 s et une médiane des meilleurs tours de 135,246 s. Les deux abandons sont survenus vers 4 000 et 4 581 m. Une seule graine ne permet pas de conclure à une amélioration générale.

## Suite par priorité

1. Examiner les deux accidents à Spa sur plusieurs graines, le mur de Barcelone, les sorties à Imola et au Hungaroring. Vérifier également sous pluie.
2. Comparer les temps d'image et la mémoire sur Safari iPhone et Mac, cockpit et grille. Tester les cibles 30, 60 et 120 Hz avec les fréquences réellement disponibles.
3. Revoir les reflets latéraux et les atlas des logos, puis les transitions entre surfaces sur les circuits. Les captures ne valident pas les décors des 17 pistes.
4. Valider freinage et efforts combinés avec des données comparables avant toute nouvelle modification de la dérive. La direction de course, les stratégies et l'audio restent des chantiers séparés.

La production correspond à [ce déploiement](https://github.com/diallobaillo451-sketch/project-w11-mercedes-spa/commit/d62ac046678a5d92a6455a9f0ebba1197c977033). Pour revenir en arrière, inverser ce commit sur gh-pages. Le précédent fichier JavaScript est conservé.
