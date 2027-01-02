# V46 · Peintures et usure des pneus

Modifications limitées au rendu. La conduite et les lois d'usure restent celles de la V45.

## Peintures

| Modèle | V45 | V46 |
|---|---|---|
| Mercedes | [Avant](render-v45/w11.jpg) | [Après](render-v46/w11.jpg) |
| Ferrari | [Avant](render-v45/ferrari.jpg) | [Après](render-v46/ferrari.jpg) |

Dans `livery.ts`, les reflets spéculaires s'atténuent progressivement sur les quatre finitions. La couche de vernis et le carbone diffusent davantage la lumière. La pluie reste visible. Les jantes des modèles génériques ont été assombries.

Sur les captures 800 × 450 du banc, dans le rectangle x [200,280[, y [184,247[ du capot, les pixels de niveau de gris supérieur à 220 sur 255 passent de 2 226 à 154 pour Mercedes et de 463 à 156 pour Ferrari. Même caméra et éclairage. Mesure Pillow convert('L') sur JPEG, sensible à la compression et aux logos. Elle décrit cette vue uniquement.

## Pneus

| Voiture | Neuf | Mi-relais | Usé |
|---|---|---|---|
| Ferrari IA | [0](render-v46/ai-new.jpg) | [0,45](render-v46/ai-mid.jpg) | [0,85](render-v46/ai-worn.jpg) |
| Mercedes joueur | [0](render-v46/player-new.jpg) | — | [0,85](render-v46/player-worn.jpg) |

Les valeurs sont injectées sur le banc pour comparer des états fixes. Pour reproduire avec les ressources de production sous public, ouvrir `tests/render-lab.html?car=ferrari&ai&tyre&wear=0.85` ou `tests/render-lab.html?car=w11&tyre&wear=0.85`. Le banc attend le décodage de l'atlas d'usure. Dans le rectangle x [450,510[, y [174,260[, le gris moyen de la gomme IA passe de 32,5 à 44,9 puis 52,5. Les trois vues IA comptent 34 appels de rendu et 50 277 triangles chacune. Ces compteurs ne mesurent pas la durée GPU.

- `fieldView.ts` et `fieldTyres.ts` remplacent la durée arbitraire de 18, 28 ou 38 tours par les données de simulation. Chaque roue du modèle le plus proche reçoit ses propres dimensions, sa charge, sa vitesse de rotation et son état de gomme lorsque la voiture physique est active. Les IA simplifiées utilisent l'usure de course et le plat connus, avec la répartition avant/arrière du simulateur. Aucune température locale fictive.
- `tyreWearAi.ts` et `carRig.ts` améliorent la lecture du grain, des épaules et de la gomme ramassée, et la remise à zéro après un changement de pneus. Le flanc exploite la hauteur utile de l'atlas. Les normales de la bande sont lissées lorsque la texture de normales manque. Les modèles proches en Performance gardent le changement de couleur et de rugosité sans le relief par dérivées.
- `tyreColor.ts` garde la gomme sombre si la texture est absente. La lecture inversée du marquage droit est corrigée pour huit équipes partageant le même atlas. Les modèles distants conservent leur rendu simplifié.

## Vérification

TypeScript, compilation Vite, test:unit, render_finish, texture_limits, tyre_colors, tyre_thermal, tyre_wear, wheel_rig et field_tyres réussis. Lancer `W11_ASSETS=/chemin/vers/gh-pages node tests/field_tyres.test.ts` depuis source/game. Le test charge les géométries LOD1 des dix équipes sans décoder les images, vérifie les quatre roues, le délestage, la réinitialisation et le lissage à 30 et 120 pas/s. Le banc Chromium avec SwiftShader utilise les textures réelles. Chargement local du paquet de production jusqu'à « Prêt » à Spa.

Restent à vérifier sur appareil Apple le coût sur grille complète, la lisibilité à grande vitesse, les transitions de niveau de détail et le rendu sur un relais complet. Les captures n'établissent aucune cadence sur iPhone.

[Déploiement réversible](https://github.com/diallobaillo451-sketch/project-w11-mercedes-spa/commit/e5e68144dcfad0f4e315a70c732cdc8e81dd32a6) sur gh-pages. Le fichier JavaScript V45 a été conservé.
