# V52 • Rendu des circuits et éclairage de nuit

Version de référence [V51](https://github.com/diallobaillo451-sketch/project-w11-mercedes-spa/commit/bc92d96618bbe02b496e06f721ce6c65ae3f7726). Le travail porte sur les décors et la lumière. La simulation fournit uniquement des données de piste en lecture. Les voitures, les règles, le son et les menus restent inchangés.

## Diagnostic avant intervention

Les deux circuits ont déjà leurs propres ciels, cartes de lumière et positions de lampes. Leurs exports mélangent des textures de couleur et des réglages nocturnes. Dans les matériaux émissifs recensés par nom, la texture d’émission reprend systématiquement la texture de couleur. Elle ne contient donc aucun masque indépendant pour séparer une fenêtre allumée d’un mur. Cela ne permet pas de dater les prises de vue ni de qualifier tout le modèle de diurne.

La carte RGB de chaque piste module l’éclairage par zone. Elle ne décrit pas l’intérieur de chaque bâtiment. Les fichiers track_yas/lightmap.png (890 × 605) et track_marina/lightmap.png (1153 × 800) restent en données linéaires sans conversion sRGB. Les couleurs glTF suivent le chargeur Three.js r187. On garde le ciel préfiltré PMREM, la sortie sRGB et la courbe GT7 du projet. Les contributions locales sont calculées avant la conversion finale. Aucun filtre de bloom supplémentaire.

| Priorité et fichier sous source/game/src | Diagnostic et conséquence | Intervention | Risque et contrôle |
|---|---|---|---|
| Haute · render/night.ts | Des mâts synthétiques de 11,2 m et leurs halos se superposaient aux installations des circuits | Abandon du chargement de floods.json et de sa géométrie. Un lot de halos par circuit sur les positions de lamps.json | Vérifier les trous d’éclairage et la disparition des doublons en vue oblique |
| Haute · core/circuit.ts | À Yas environ 92 % des échantillons de l’axe sont à moins de 70 m d’une lampe en plan, avec un maximum de 202 m. À Singapour le maximum est de 44 m. La distance ne mesure pas l’éclairement | À Yas, approximation du rebond de la couverture tentrail_6 par le point le plus proche de son arête. À Singapour, diffusion plus chaude et compensation de la lumière latérale | La couverture occupe une place du budget existant. Vérifier les reflets en mouvement sur appareil |
| Haute · render/renderer.ts | Les sphères de chargement excluaient parfois le sol de la grille mobile, notamment à Singapour | Charger base, t00 et t15 à Yas ou t12 à Marina si la grille est proche | Vérifier à chaque redécoupage du modèle. Conserver la sélection par distance si les identifiants manquent |
| Haute · render/nightlight.ts | Les fenêtres génériques pouvaient apparaître sur des éléments de structure classés comme bâtiments | Sélection par atlas, orientation, hauteur et luminance. Éclairage des suites et du bord des toiles à Yas, bureaux et pierres à Singapour | Masques approximatifs. Contrôler les fenêtres à distance et les panneaux |
| Moyenne · render/architecture.ts | Un bardage, une vitre et une poutre partageaient parfois la même réponse | Finitions par classe et atlas en conservant les cartes PBR existantes et les transparences complexes | Contrôler le tri des vitrages, notamment depuis les stands |
| Moyenne · render/mobileGround.ts | Grain uniforme et trajectoire peu lisible en mode économique | Deux échelles de grain, gomme et freinage en coordonnées de piste, usure des bordures, herbe sèche et granulat | Lectures de texture supplémentaires et projection au chargement. Comparer avec grain=0 sur téléphone |
| Moyenne · render/asphalt.ts | Réparations sans relief local et risque de scintillement | Profil du joint filtré par dérivées, rugosité et perturbation de la normale | Vérifier en mouvement au soleil rasant |
| Moyenne · render/weatherfx.ts | Réponse humide trop similaire entre supports | Variation des pores, brossage et réponse de la peinture à l’eau | Comparer les bandes sèches et humides du laboratoire |
| Moyenne · render/night.ts | Fondu lié à la fréquence des images | Interpolation exponentielle selon le temps écoulé | Test à 30, 60 et 120 pas par seconde, distinct d’une mesure de FPS |
| Moyenne · render/renderer.ts | Ressources nocturnes conservées lors de la destruction de la scène | Libération des halos, lumières et carte de lumière même en chargement | Mesure mémoire prolongée sur Safari encore nécessaire |

## Inventaire statique

Nombre de fichiers glTF par dossier de décor, puis matériaux distincts par nom dans le circuit et présence des cartes dans le dernier exemplaire de chaque nom. Inclut les variantes. Exclut les GLB automobiles, les cartes appliquées au chargement et les modifications de shader.

```text
circuit fichiers noms normales émission métal-rugosité
spa 25 82 0 0 0
monza 29 59 5 0 0
barcelona 25 99 13 0 0
sepang 1 99 0 0 0
silverstone 13 67 12 0 0
marina 14 98 0 94 0
redbull 27 100 0 0 0
bahrain 15 100 0 0 0
hungaroring 15 100 7 0 0
interlagos 12 97 0 0 0
imola 19 92 10 0 0
albertpark 15 100 19 0 0
nurburgring 84 99 12 0 0
shanghai 60 100 0 0 0
yas 17 92 0 71 0
magnycours 15 98 4 0 0
montreal 11 25 0 0 0
```

## Vérification visuelle

Captures du jeu sous Chromium avec SwiftShader, fenêtre 760 × 360, agent utilisateur iPhone et profil low. Après démarrage en course rapide, la caméra T est clonée et le rendu direct figé sans HUD. Pour les vues latérales, la caméra est relevée de 2 m et tournée de 0,84 radian. Le rendu direct ne reproduit pas tout le post-traitement. Les captures Yas précèdent le dernier ajustement propre à Singapour.

| Vue | V51 | V52 |
|---|---|---|
| Yas, grille | ![Avant](old-yas-track.jpg) | ![Après](new-yas-track.jpg) |
| Yas, stands | ![Avant](old-yas-right.jpg) | ![Après](new-yas-right.jpg) |
| Marina Bay, grille | ![Avant](old-marina-track.jpg) | ![Après](final-marina-track.jpg) |
| Marina Bay, tribunes | ![Avant](old-marina-right.jpg) | ![Après](final-marina-right.jpg) |

À Yas, la couverture et les étages des stands se distinguent davantage. Les parties claires de la [tribune opposée](new-yas-left.jpg) restent très lumineuses. À Marina, les halos ajoutés le long de la grille disparaissent et les lampes du modèle restent visibles. La première itération donnait des voitures trop sombres. Le réglage final rétablit de la lumière latérale. La [grande façade](final-marina-left.jpg) reste uniforme par endroits. Une texture dédiée aux vitrages et aux intérieurs permettrait de mieux découper les pièces.

Le système conserve 142 emplacements du modèle à Yas et 588 à Singapour. Les 121 et 178 emplacements synthétiques respectifs sont ignorés. Une seule lumière ponctuelle réelle est active en profil low, trois sur les autres profils mobiles et six sur ordinateur hors low. Les autres points sont des halos. Les cartes statiques assurent la couverture à distance. Le rebond de toiture est une approximation sans ombre dynamique supplémentaire.

### Coût observé sur la grille

| Circuit et version | Appels de rendu | Triangles | Textures Three.js | Temps de quatre rendus synchronisés en ms |
|---|---:|---:|---:|---|
| Yas V51 | 213 | 552 999 | 227 | 2652, 3369, 2822, 3538 |
| Yas V52 | 257 | 599 656 | 221 | 4720, 4272, 3047, 2331 |
| Marina V51 | 322 | 809 408 | 187 | 4744, 4594, 4120, 3165 |
| Marina V52 | 231 | 631 862 | 170 | 5435, 2857, 3327, 2660 |

Ces mesures incluent une lecture bloquante d’un pixel sur un moteur logiciel avec plusieurs processus concurrents. Elles ne prédisent ni les FPS ni la consommation sur iPhone. Les géométries résidentes diffèrent. Yas passe de base/t15/t09 à base/t00/t15 et rend davantage de détails. Marina attendait t00 avec dix tuiles résidentes en V51 contre trois dès le départ en V52. Impossible d’attribuer les écarts aux seuls shaders. Le nombre de textures ne donne pas les octets GPU.

### Contrôles de jour et surfaces

| [Spa en course](new-spa-track.jpg) | [Sepang](sepang.jpg) | [Nürburgring](nurburgring.jpg) |
|---|---|---|
| ![Spa](new-spa-track.jpg) | ![Sepang](sepang.jpg) | ![Nürburgring](nurburgring.jpg) |

Le laboratoire de rendu isole les surfaces de la scène complète. Les bandes ci-dessous ne représentent aucun circuit réel.

| Sec | Humide | Humide mobile |
|---|---|---|
| ![Sec](dry.jpg) | ![Humide](wet.jpg) | ![Mobile](mobile-wet.jpg) |

## Reproduire

Depuis source/game, avec les ressources de la version déployée disponibles dans W11_ASSETS et un serveur local qui sert cette version à la racine.

```sh
npm run lint
npm run test:unit
npm run build
export W11_ASSETS=/chemin/vers/gh-pages
for test in night_environments surface_finish render_finish field_lod
do
  node tests/$test.test.ts || exit 1
done
SOFTWARE=1 node tests/night-capture.mjs http://127.0.0.1:5211/ captures low
```

Le script de capture est une adaptation Node du protocole Playwright Python utilisé pour les images. Il relève les compteurs sans effectuer les quatre lectures bloquantes. Son contrôle de syntaxe a réussi. Le laboratoire Vite utilise tests/render-lab.html avec les paramètres strips, strips&wet, strips&mobile&wet, circuit=sepang&at=160&side=0&mobile et circuit=nurburgring&at=1573&side=6.

## Limites et suite

Le rendu commun se limite aux matériaux reconnus. Pas de reconstruction des bâtiments ni de nouvelles cartes de lumière par façade. Certaines pièces partagent le même atlas et peuvent encore réagir ensemble. Vérifier tout le tour, les transitions sous les ponts, le scintillement des fenêtres, les autres caméras et les températures sur iPhone réel avant de conclure sur la stabilité. Priorité aux portions de Yas éloignées des lampes et aux vitrages de Marina. Un contrôle statique sur 17 circuits ne constitue pas une validation visuelle exhaustive.

## V52.1 • Grilles de jour sur mobile

La vérification de jour a révélé deux défauts de chargement initial. Une sphère peut couvrir la voiture alors que le maillage routier de la tuile s’arrête devant elle. À Monza, le bitume de t01 et t13 s’arrête autour de z = 0. À Barcelone, la caméra se trouve vers x = −43, z = 61 sur t07. La position de préparation peut différer de celle de la course rapide.

Dans renderer.ts, la file initiale inclut désormais les deux secteurs avant de Monza (t06 et t10) et le secteur t07 de Barcelone lorsque la sélection initiale couvre la grille. Les mêmes secteurs étaient déjà demandés ensuite par le streaming. Le chargement simultané reste limité à deux tuiles sur mobile, mais le délai avant le départ et le pic mémoire sont à mesurer sur téléphone.

| Grille en course rapide | Première capture V52 | Après correction |
|---|---|---|
| Monza | ![Zone blanche devant la voiture](new-monza-track.jpg) | ![Chaussée complète](fix-monza-track.jpg) |
| Barcelone | ![Sol manquant](new-barcelona-track.jpg) | ![Chaussée sous la grille](checked-barcelona-track.jpg) |

Monza passe de 269 à 309 appels et de 1 382 576 à 1 604 691 triangles sur la vue fixe. La capture corrigée précède l’ajout de la branche spécifique à Barcelone.
À Barcelone, le sol et les tribunes sont visibles dès le départ. La vue passe de 267 à 295 appels et de 656 531 à 842 175 triangles.
