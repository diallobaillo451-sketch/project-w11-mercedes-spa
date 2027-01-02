# V47 · Sols et lumière des circuits

## Vérification visuelle

Captures WebGL du banc de rendu avec les données des circuits. Chaque paire conserve la même caméra. La colonne de droite montre le nouveau rendu.

| V46 | V47 |
|---|---|
| ![Nürburgring avant](render-v47/eifel-before.jpg) | ![Nürburgring après](render-v47/eifel-final.jpg) |
| ![Sepang avant](render-v47/sepang-before.jpg) | ![Sepang après](render-v47/sepang-final.jpg) |
| ![Profil léger avant](render-v47/mobile-before.jpg) | ![Profil léger après](render-v47/mobile-final.jpg) |

![Bac à gravier du Nürburgring à 2073 m](render-v47/gravel.jpg)

## Diagnostic et corrections

Fichiers sous `source/game/src/render/`. La simulation, les contacts, les trajectoires et les modèles des voitures sont inchangés.

| Priorité | Défaut et conséquence | Intervention | Difficulté |
|---|---|---|---|
| Élevée | Sepang, piste sèche très claire, reflets étroits et couches de gomme superposées | circuitFinish.ts et asphalt.ts isolent la base 22, ramènent la métallicité à zéro, la rugosité à 0,82 et limitent les calques 85 et 86 | Moyenne |
| Élevée | Sol plat en mode Performance, les deux jeux de textures détaillées étaient désactivés | mobileGround.ts et renderer.ts génèrent une texture partagée de 256 × 256, avec relief, grain et variations de teinte, environ 341 Kio avec mipmaps. Comparaison avec ?grain=0 | Moyenne |
| Élevée | La gomme formait des carrés à proximité | asphalt.ts filtre des fragments irréguliers en fonction de leur taille à l'écran | Moyenne |
| Élevée | Touffes hautes, raides et séparées | grass.ts élargit la base, réduit les hauteurs, regroupe les variations et utilise deux plans croisés au lieu de trois | Moyenne |
| Moyenne | Herbe de fond trop différente des brins | detail.ts harmonise la teinte, apporte des variations de tonte et atténue le relief à distance | Moyenne |
| Moyenne | Gravier uniforme | detail.ts différencie grains et creux par le relief et la luminance | Moyenne |
| Moyenne | Vibreurs parfois classés comme piste | groundRoles.ts respecte les étiquettes explicites. asphalt.ts ajoute joints, peinture usée et relief visuel sans modifier les collisions | Moyenne |
| Moyenne | Nürburgring, lignes et surfaces annexes confondues avec la piste | asphalt.ts sépare peinture, bordures, grilles et murs par nom | Faible |
| Moyenne | Matériaux numérotés sans réaction à la pluie en profil léger | weatherfx.ts utilise le rôle du matériau traité | Faible |
| Moyenne | Même lumière de jour pour des ambiances différentes | circuitFinish.ts règle soleil et lumière de remplissage par groupe de circuits. Les réglages nocturnes restent prioritaires. treesOrig.ts ajuste le feuillage | Faible |

## Couverture

Décompte des noms de matériaux distincts reconnus par detailKind puis asphaltKind après lecture des alias glTF et classification sur les données de surface. Les noms peuvent désigner plusieurs objets. Ce contrôle géométrique hors textures ne prouve ni la justesse de chaque attribution ni la visibilité en course.

| Circuit | Piste | Vibreur | Herbe | Gravier |
|---|---:|---:|---:|---:|
| sepang | 1 | 3 | 3 | 1 |
| nurburgring | 6 | 5 | 1 | 1 |
| spa | 8 | 2 | 7 | 3 |
| monza | 10 | 2 | 3 | 1 |
| barcelona | 12 | 2 | 4 | 2 |
| silverstone | 5 | 2 | 4 | 2 |
| marina | 4 | 1 | 1 | 1 |
| redbull | 10 | 2 | 2 | 1 |
| bahrain | 8 | 4 | 1 | 4 |
| hungaroring | 5 | 2 | 3 | 1 |
| interlagos | 4 | 1 | 3 | 1 |
| imola | 9 | 1 | 3 | 1 |
| albertpark | 7 | 2 | 2 | 1 |
| shanghai | 8 | 1 | 2 | 1 |
| yas | 5 | 2 | 2 | 1 |
| magnycours | 2 | 3 | 2 | 1 |
| montreal | 5 | 1 | 1 | 1 |

## Mesures et limites

Chromium avec SwiftShader, vues fixes de 800 × 450. Lancer Vite avec les ressources publiées sous public, puis ouvrir `/tests/render-lab.html` avec les paramètres ci-dessous. Le banc utilise la base et jusqu'à cinq tuiles proches, un ciel uni et un éclairage de test. Il ne reproduit pas toutes les passes de la course.

| Paramètres | Appels V46 → V47 | Triangles V46 → V47 |
|---|---:|---:|
| ?circuit=nurburgring&at=1573&side=6 | 79 → 79 | 218 944 → 206 650 |
| ?circuit=sepang&at=565&side=6 | 61 → 61 | 383 681 → 378 891 |
| ?circuit=sepang&at=160&side=0&mobile | 94 → 94 | 467 755 → 467 755 |

Les triangles économisés ne mesurent pas le coût des shaders. Aucun gain de FPS déduit. Autres contrôles WebGL réalisés sur le gravier, les bandes de matériaux et Sepang avec les options mobile et wet.

TypeScript, build Vite, test:unit, surface_finish, render_finish, grass_assets, lines_assets, texture_limits et new_circuits réussis. Le dernier test exige les binaires dans public, il a été relancé avec ce dossier relié aux ressources de production. Démarrage local du build sur Spa jusqu’à Prêt, 100 %.

À vérifier sur iPhone et Mac en mouvement, notamment le scintillement des vibreurs et le coût GPU du feuillage. Revoir visuellement les 15 autres circuits, les noms ambigus de Shanghai et Magny-Cours et la jonction des tribunes de Sepang. Le relief des graviers et vibreurs demeure un effet de matériau. Aucun remodelage des bâtiments.
