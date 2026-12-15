# V50 · Paddock 2020

Le jeu garde son plateau et ses modes de 2020. L'accueil fait tourner la monoplace sélectionnée dans le studio Three.js. Le chargement reprend l'illustration W11 fournie et la barre suit la progression du moteur. Les vignettes de modes et six emblèmes utilisent des portions des visuels fournis, affichées en CSS. Les trois planches WebP sont des ressources publiques du site. Renault, Racing Point, AlphaTauri et Alfa Romeo utilisent des symboles vectoriels simplifiés. Le sélecteur pilote utilise les casques du jeu.

Le sélecteur de circuits présente 19 manches sur 17 pistes, dont deux variantes de calendrier à Silverstone et deux au Red Bull Ring. Les miniatures sont les captures du projet. Les tracés SVG sont dérivés de la ligne centrale physique. Pour les régénérer depuis source/game avec Node 24, lancer `node tools/track-outlines.mjs /chemin/vers/gh-pages`. Les données de la fiche écurie proviennent de cars2020.ts. Les réglages sont regroupés en quatre rubriques.

## Vérification

Depuis source/game, lancer `npm run lint`, `npm run test:unit`, `node tests/pace_grids.test.ts` et `npm run build`. Pour les deux tests d'interface démarrer Vite avec `--mode production` et renseigner CHROME_BIN si nécessaire.

```sh
node tests/career-menu-smoke.mjs http://127.0.0.1:5199/
node tests/paddock-smoke.mjs http://127.0.0.1:5199/
```

Tests de menu avec hôte simulé réussis sous Chromium en 667 × 375, 844 × 390 et 1440 × 810. Les vérifications couvrent la sélection de Leclerc, Ferrari, le filtre Amériques, le report du chargement à la confirmation, l'appel de départ, le retour au menu et les 27 réglages. Le test carrière vérifie les classements et les pilotes par équipe. Vérification complémentaire sur la compilation avec les ressources de production et le rendu logiciel à Monza, reprise de la préparation puis accès à la course rapide. Pas de validation sur iPhone physique ni de test de tous les changements de circuit en 3D.

Référence Pages avant mise à jour : 79988569f3f23c08fa3aad284f32f39de99b2670.

## Captures à Monza

![Accueil](home50.jpg)

![Sélection](track50.jpg)
