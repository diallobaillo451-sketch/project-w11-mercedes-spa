# Interlagos — source, fabrication, limites

## Source et licence
« (failed import) Interlagos Circuit 2023 layout » — Dave Love (Sketchfab Tyler_Dave) — CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)
https://sketchfab.com/3d-models/failed-import-interlagos-circuit-2023-layout-4e5f0ebb2f2b48d289d5f6231c22512b

Modifications : conversion en tuiles glTF, recentrage sur la ligne d'arrivée, matériaux renommés aux noms du jeu et albédo calibré, textures
recompressées (WebP) et plafonnées, fond noir des textures de lignes relevé, inscriptions « SILVERSTONE » / « BROOKLANDS » effacées de l'atlas
des tribunes temporaires, plaque de remerciements et logo publicitaire retirés, triangles dégénérés supprimés. Le texte de crédit est livré dans
`assets/interlagos/CREDITS.txt`.

Le modèle d'origine porte des restes d'autres circuits (atlas des tribunes temporaires de Silverstone) et des matériaux anonymes (`rmbla.004_N`) :
tout a été reclassé à la main (`source/interlagos/interlagos_tables.py`).

## Intégration locale
- Circuit : `?circuit=interlagos`, activé dans le build par `VITE_INTERLAGOS=1` avec les assets du circuit générés et présents.
- Fabrication : `source/interlagos/` (README.md) ; le GLB source est conservé en 3 morceaux. La conversion et le build Vite ont été exécutés localement.
- Les données physiques générées sont dans `source/game/public/track_interlagos/`. La scène de `source/game/public/assets/interlagos/` reste ignorée par Git dans ce checkout; ses 121 fichiers runtime ont été publiés séparément sous `assets/interlagos/`.
- Source intégrée au commit `5ef4e263cf6952de0a2ec7656872f7c4c42ddbbc`; publication Pages ciblée par le commit fast-forward `b7624fb07a453fdb60e9d08133f50ef9ae549722` sur `gh-pages`. Le build Pages a le statut `built`.
- Scène : 470 717 triangles, 11 tuiles + base, 94 textures WebP (2,5 Mo), matériaux aux noms du jeu (`asph`, `groove`, `line`, `kerb_new`, `carpet`, `GRASS`, `sand_new`, `concrete-barrie-raw`, `houses…`, `trees1_…`, `fences`).
- Physique : `surface.json` + `surface.bin` (4 322 stations de 1 m × 361 colonnes de 0,25 m, mêmes conventions que Sepang/Silverstone/Monza), **sens antihoraire**, longueur 4 322,4 m, dénivelé 42,4 m.
- Réalisme : herbe 3D (`grassmask.bin`), public (`crowd.bin`, 6 676 personnes), barrières réelles + garde-fou (`barriers.bin`, 11 536 segments), voie des stands (`pitlane.json`, 1 295 m).

## Mesuré dans le modèle
Ligne centrale, largeur de piste, altitude, types de surface, murs, emplacement de la grille et de la ligne d'arrivée, axe de la voie des stands et étendue de son muret (s = 4283 → 271, 372 m).

## Faits de référence utilisés (sources publiques)
| Donnée | Valeur | Source |
|---|---|---|
| Longueur, virages, tours | 4,309 km · 15 virages · 71 tours | https://www.formula1.com/en/latest/article/circuit-guide-everything-you-need-to-know-about-the-autodromo-jose-carlos-pace.409YTahcP9tBxfYEkjAeoD |
| « Circuit centreline length » | 4,309 km | FIA, GP du Brésil 2022, *Event Notes – Circuit Map, Pit Lane Drawing and Red Zone* : https://www.fia.com/sites/default/files/decision-document/2022%20Brazilian%20Grand%20Prix%20-%20Event%20Notes%20-%20Circuit%20Map%2C%20Pit%20Lane%20Drawing%20and%20Red%20Zone.pdf |
| Voie des stands | 387,1 m, sortie courbe, 80 km/h en course | https://www.f1technical.net/news/21906 |
| Voie des stands sous contrôle de vitesse | 361 m (aperçu 2013) | https://f1technical.net/news/18982 |
| Limite de vitesse aux stands | 80 km/h | FIA, décisions des commissaires du GP du Brésil 2022 (excès de vitesse aux stands) |
| Deux zones DRS | ligne droite des stands et ligne droite entre T3 et T4 | https://www.ferrari.com/en-EN/formula1/articles/sao-paulo-grand-prix-2022-preview |
| Sens, dénivelé | antihoraire, ≈ 43 m | https://en.wikipedia.org/wiki/Interlagos_Circuit |

## Estimé (pas de donnée officielle exploitable)
- **Zones DRS** `[[761, 1235], [3744, fin], [0, 167]]` : déduites des virages reconnus par la courbure (Curva do Sol, Descida do Lago, dernier virage avant la montée) avec les repères du document FIA 2022 (activation 30 m après T3 et T13, fin ~90 m avant T1).
- **Fins de secteurs** `[1431, 3300]` (sortie de la Descida do Lago, sortie de la Junção) : aucune position officielle publiée.
- Les noms de virages (`meta.json › named_sections`) sont ceux que la géométrie permet d'identifier sans ambiguïté ; les autres virages sont décrits sans nom.

## Écarts à connaître
- La longueur de ligne centrale (4 322,4 m) dépasse de 0,3 % les 4 309 m officiels (le tracé du squelette suit les largeurs variables ; la conversion contrôle < 1 %).
- Le muret des stands fait 372 m (officiel 387,1 m) : la voie « utile » réelle est un peu plus longue que son muret.
- Aucun test sur un vrai iPhone : mémoire GPU et fluidité à mesurer (estimation ≈ 53 Mo si toutes les tuiles étaient chargées).
- Pas de LOD, d'AO cuite, de KTX2 ni de postes de commissaires ; pole à gauche dans le jeu (à droite en réel).
- Le modèle source n'a de murs que sur une partie du tracé (« failed import ») : un garde-fou invisible protège le reste.
