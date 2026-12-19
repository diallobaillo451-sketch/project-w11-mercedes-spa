# V53 • Décors hors champ

La V52.1 utilisait déjà une sphère et une boîte par maillage. Une barrière en L ou plusieurs gradins fusionnés peuvent avoir une boîte qui recouvre une grande zone vide. Le jeu envoyait alors tout le lot au GPU, même lorsque la caméra ne voyait que cet espace vide.

Dans source/game/src/render/trackVisibility.ts, chaque grand maillage statique éligible reçoit jusqu’à quatre boîtes locales transformées en coordonnées du monde. Le centre de chaque triangle détermine son groupe, puis les trois sommets étendent la même boîte. Un triangle traversant plusieurs secteurs reste donc entièrement couvert. Une marge de deux mètres absorbe les petits déplacements. Seuls les objets dont toutes les parties sont hors champ sont masqués. Les ombres portées, instances, animations et miroirs restent sur leur chemin existant. Les objets sont restaurés après le rendu principal.

Le calcul se fait progressivement pour les tuiles présentes. Le budget partagé de 0,4 ms est une cible contrôlée entre lots de 1 024 triangles. Un lot peut la dépasser. La boîte d’origine reste utilisée jusqu’à la fin du calcul. Les géométries, textures et appels de dessin ne sont pas subdivisés. Le système ne supprime pas les téléchargements et ne détecte pas les objets derrière un mur.

## Mesures géométriques

32 positions de caméra par circuit, champ vertical de 64°, rapport 2,1. Géométries des tuiles détaillées admissibles à moins de 600 m de leur sphère, sans chargement des textures. Les colonnes indiquent les maillages et triangles écartés **en plus du test de sphère Three.js**, cumulés sur les vues. Les variantes sont testées avec les mêmes données et les subdivisions achevées. Il ne s’agit pas des compteurs d’une course complète.

| Circuit | Maillages V52.1 | Maillages V53 | Triangles V52.1 | Triangles V53 | Gain supplémentaire |
|---|---:|---:|---:|---:|---:|
| sepang | 112 | 163 | 312716 | 500234 | 187518 |
| nurburgring | 124 | 197 | 255127 | 484595 | 229468 |
| spa | 143 | 237 | 463941 | 744018 | 280077 |
| monza | 74 | 140 | 360227 | 932779 | 572552 |
| barcelona | 219 | 313 | 1027613 | 1491532 | 463919 |
| silverstone | 171 | 340 | 424458 | 882880 | 458422 |
| marina | 205 | 370 | 373225 | 717146 | 343921 |
| redbull | 126 | 237 | 566244 | 1075321 | 509077 |
| bahrain | 96 | 277 | 132271 | 432479 | 300208 |
| hungaroring | 259 | 324 | 417822 | 533400 | 115578 |
| interlagos | 302 | 425 | 395180 | 630341 | 235161 |
| imola | 96 | 184 | 241040 | 565122 | 324082 |
| albertpark | 136 | 211 | 332865 | 552434 | 219569 |
| shanghai | 287 | 380 | 335232 | 640680 | 305448 |
| yas | 266 | 421 | 510475 | 955306 | 444831 |
| magnycours | 328 | 440 | 747057 | 1225961 | 478904 |
| montreal | 67 | 92 | 234382 | 429107 | 194725 |
| Total | 3011 | 4751 | 7129875 | 12793335 | 5663460 |

## Contrôle des images

Chromium et SwiftShader, jeu chargé avec une fenêtre de 760 × 360 et un agent utilisateur iPhone, profil low. Caméra T figée sur la grille puis tournée de ±0,9 radian autour de son axe vertical local. Comparaison exacte des PNG du même canevas juste avant et pendant le filtrage. La référence de ce test est le rendu Three.js sans TrackVisibility. Les gains mesurés ici incluent donc aussi les boîtes déjà présentes en V52. Les deux rendus utilisent la même scène résidente et contournent le HUD et le compositeur.

| Circuit et angle en radians | Appels avant → après | Triangles avant → après | PNG identiques |
|---|---:|---:|---|
| Yas 0 | 257 → 257 | 599 656 → 599 656 | Oui |
| Yas +0,9 | 237 → 236 | 558 797 → 558 247 | Oui |
| Yas −0,9 | 259 → 256 | 497 261 → 491 749 | Oui |
| Marina 0 | 231 → 223 | 631 862 → 618 979 | Oui |
| Marina +0,9 | 214 → 208 | 449 766 → 436 324 | Oui |
| Marina −0,9 | 190 → 178 | 571 011 → 557 967 | Oui |

## Reproduire et interpréter

Depuis source/game, avec le répertoire de ressources déployées et un serveur local à la racine du jeu.

```sh
node tests/visibility_bounds.test.ts
W11_ASSETS=/chemin/vers/gh-pages node tests/track_visibility.test.ts
CHECK_BOUNDS=1 SOFTWARE=1 node tests/night-capture.mjs http://127.0.0.1:5311/ captures low
```

Tests exécutés avec succès sur les géométries, les matériaux de nuit, les grilles, les unités, la compilation et les types. Les images ont été comparées via Playwright Python. Le script Node reprend ce contrôle pour les futures régressions et a été vérifié syntaxiquement. Les images ne couvrent que les six cadrages indiqués. Pas de mesure de cadence, de mémoire ou de température sur iPhone physique. Pour comparer le filtrage complet au moteur de base, ajouter tightCull=0 dans la requête.
