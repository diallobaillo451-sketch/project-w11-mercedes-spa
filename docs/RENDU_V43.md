# Rendu V43 · Comparaison du deuxième lot

Référence 812cd38 de la PR 20. Ce lot touche le rendu, les tests et la documentation. Les profils de végétation et les réponses des matériaux sont des choix artistiques. Les dimensions des points de contact viennent des nœuds de roues du modèle W11.

## Captures vérifiées

Chromium sous Linux, WebGL via SwiftShader, 800 × 450, caméra et lumière fixes, environnement de studio Three.js et tone mapping ACES. Captures du banc de rendu, avec les shaders du projet. Les scènes ne reproduisent pas la météo complète, les sondes dynamiques, le ciel HDRI, les ombres de toutes les tribunes ou le post-traitement de la course. Les textures de sol du banc sont en WebP. La qualité KTX2 sur iOS reste à vérifier.

| Scène | Avant | Après |
|---|---|---|
| Bande de test avec freinage accentué | ![Avant](render-v43/ref.jpg) | ![Après](render-v43/check.jpg) |
| Spa, approche de La Source | ![Avant Spa](render-v43/refspa.jpg) | ![Après Spa](render-v43/checkspa.jpg) |
| W11 sur la bande mouillée | ![Avant W11](render-v43/refcarwet.jpg) | ![Après W11](render-v43/checkcarwet.jpg) |

![Essai de rugosité sous la pluie](render-v43/checkwet.jpg)

Sur la bande de test, deux zones de gomme remplacent les stries rectilignes les plus contrastées. Les joints des vibreurs se lisent à courte distance. À Spa, la différence reste plus discrète. Le banc charge quatre tuiles dont la base, avec une trajectoire synthétique centrée. Le vernis de la W11 conserve un reflet très lumineux et la peinture mouillée peut encore blanchir à angle rasant. Vérifier en piste avant de modifier l’exposition générale.

## Dix interventions

| Priorité | Risque initial et fichier sous source/game/src/render | Intervention | Effort |
|---|---|---|---|
|1|Élevé · asphalt.ts, stries de freinage indépendantes des roues|Centre pondéré de la gomme et intensité dans deux canaux disponibles de la texture de freinage. Deux passages filtrés, avec polissage local. Pas de nouveau sampler.|Moyen|
|2|Élevé · asphalt.ts, zones de piste très brillantes et reflets étirés|Rugosité minimale par famille, fondu des reflets hors projection et maintien de rugosité sur peinture humide.|Moyen|
|3|Élevé · grass.ts, brins retournés et ancrage imprécis en pente|Masque remis à l’endroit. Échantillonnage de la hauteur avec contrôle de pente et de surface. Vent atténué pendant le fondu.|Moyen|
|4|Élevé · grass.ts, renderer.ts, densité Ultra plafonnée et Silverstone sans masque|Seconde couche déterministe fractionnaire. Grille de sol à Silverstone. Parcours des seules colonnes utiles et stockage temporaire par blocs typés.|Moyen|
|5|Élevé · shadowGrid.ts, renderer.ts, recalage en X/Z inexact en côte|Alignement de la projection sur les texels du repère de la lumière. Vérifié numériquement, stabilité en mouvement à vérifier.|Moyen|
|6|Élevé · contactShadow.ts, fieldView.ts, ombres décalées ou visibles seules|Occlusion analytique sous les pneus et le plancher. Visibilité liée au modèle. Empattement GT adapté par mise à l’échelle.|Moyen|
|7|Moyen · detail.ts, finish.ts, herbe répétitive et gravier uniforme|Profils des 17 circuits, variation spatiale des deux projections, rugosité liée au détail, cavités et teinte sèche. Réemploi de la couleur du gravier au lieu d’un nouvel échantillonnage.|Moyen|
|8|Moyen · asphalt.ts, joints et usure des vibreurs|Relief optique par dérivées et usure du liant. Les silhouettes et collisions restent identiques. Les joints de 80 cm sont une approximation visuelle.|Moyen|
|9|Moyen · livery.ts, carRig.ts, matériaux trop similaires|Carbone satiné, réponse des pneus, disques carbone, étriers et vitrages. Microgouttes sur vernis généré en Haute et Ultra. Préservation des cartes existantes et du shader d’usure. rearLightUnit.ts évite une conversion redondante.|Moyen|
|10|Moyen · finish.ts, weatherfx.ts, matériaux du décor|Béton, rail galvanisé et mur de pneus distingués sur noms explicites. Pores et traces d’eau du béton. Les atlas génériques et matériaux déjà texturés en rugosité restent protégés.|Moyen|

## Audit par circuit

Lecture des images référencées par les glTF de chaque circuit sur la version Pages examinée. Décompte unique par chemin ou par vue intégrée dans chaque circuit. 1 493 images de base, dont 1 487 de 256 px ou moins sur leur plus grand côté. Aucune référence d’image manquante ou illisible dans ce relevé. Ces petites images servent souvent de repli. Les 1 396 conteneurs KTX2 de piste ont été inventoriés séparément par en-tête, sans décodage GPU. Les lightmaps ne sont pas incluses. Sepang embarque ses images dans le binaire.

Le pic est le maximum de touffes dans une fenêtre Ultra, avant élimination visuelle. Les totaux ne sont pas dessinés simultanément. Les deux colonnes de touffes correspondent au nouveau code.

|Circuit|Images glTF|KTX2 >256 / total|Côté max KTX2|Touffes standard|Touffes Ultra|Pic Ultra|
|---|---:|---:|---:|---:|---:|---:|
|albert_park_2018|103|7 / 103|1024|105666|168723|9488|
|bahrain|96|16 / 96|1024|4344|6924|3160|
|barcelona|114|108 / 114|4096|103763|165935|9727|
|hungaroring|107|21 / 107|1024|142253|227539|9346|
|imola_2024|89|4 / 89|1024|189723|303326|10518|
|interlagos|94|33 / 94|1024|117628|188134|10733|
|magnycours|100|1 / 100|2048|161978|259108|11075|
|marina|97|1 / 97|2048|4925|7925|4443|
|montreal|22|20 / 22|2048|38859|62237|6236|
|monza|57|51 / 57|4096|240852|385081|11252|
|nurburgring|106|100 / 106|1024|188640|302049|11776|
|redbull|98|3 / 98|1024|104382|166872|9527|
|sepang|97|0 / 0|—|164262|262691|8656|
|shanghai|92|2 / 92|1024|206118|329517|9728|
|silverstone|65|60 / 65|4096|179939|287913|9579|
|spa|77|16 / 77|8192|142213|227671|9698|
|yas|79|53 / 79|1024|30804|49139|4197|

Priorité artistique suivante pour les textures sources de Magny-Cours, Marina, Shanghai, Red Bull Ring et Imola, où peu de conteneurs dépassent 256 px. Examiner les surfaces réellement couvertes par chaque atlas avant remplacement. Comparer les panneaux vus en cockpit et les façades des stands en premier.

## Reproduction et mesures

Depuis source/game, avec les ressources de la version Pages à la racine de public dans une copie de travail, lancer npm run dev puis ouvrir /tests/render-lab.html. Paramètres possibles : ?wet, ?car, ?car&wet, ?spa. Le banc n’entre pas dans le menu du jeu. Les tests de données peuvent aussi utiliser W11_ASSETS avec le chemin absolu de la racine Pages.

- npm run lint, npm run build et npm run test:unit réussis. Avertissement de découpage Vite pour BufferGeometryUtils.
- node tests/render_finish.test.ts vérifie la position des deux traces, la classification, la pluie, le retrait des matériaux, les points de contact et l’alignement des ombres.
- node tests/grass_assets.test.ts a traité 17 circuits avec les ressources Pages. Pic de 11 776 touffes au Nürburgring pour une capacité de 28 000. Le test ignore explicitement les masques absents hors Silverstone.
- Compteurs Three.js identiques avant/après sur les scènes fixes. Bande seule, 5 appels et 1 200 triangles. Spa, 83 appels et 295 879 triangles. W11 mouillée avec ombre, 176 appels et 413 865 triangles. Ces compteurs ne mesurent ni le coût des shaders ni la consommation d’énergie.
- Aucun FPS iPhone ou Mac validé. Mesurer sur appareil la hausse de densité Ultra, les transitions LOD et la mémoire lors des changements de circuit. Les profils bas conservent leurs exclusions de détail. Pas de refonte géométrique des bâtiments, de remplacement complet des atlas ou de vérification visuelle exhaustive des 17 tracés.
