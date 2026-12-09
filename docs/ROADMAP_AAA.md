# W11 — Audit et feuille de route « qualité console AAA » sur iPhone 13

*Phase 1 — 9 décembre 2026. Base : branche `cue/nurbur-shanghai-20261130` (la version en ligne sur GitHub Pages).*

**Objectif :** un rendu, une immersion et une physique qui s'approchent d'un jeu console. Le jeu doit tenir **60 i/s stables en résolution basse** et **30 i/s stables en haute résolution** sur **iPhone 13** (puce A15, 4 Go de mémoire, dont environ 1,5 Go utilisables par Safari pour WebGL).

**Méthode :** une phase = une PR. Les phases sont courtes et vérifiables, avec des captures avant/après. On ne fait aucune régression sur Spa (la référence) et aucune perte d'images par seconde.

Comment cet audit a été fait :
- mesures automatiques sur les données publiées (`surface.bin`, `barriers.bin`, scènes glTF, matériaux) ;
- tours de piste en pilote automatique (`tests/lap_circuit.test.ts`) ;
- captures sans écran (rendu logiciel) ;
- relecture du code.

Les points marqués *(à mesurer)* sont des hypothèses. Il faut les confirmer sur un vrai iPhone 13 (onglet Diagnostic du jeu).

---

## 1. Inventaire des circuits

Notation sur 10 :
- **géométrie** : piste, surface physique, murs ;
- **visuel** : matériaux, lumière, décor ;
- **données** : stands, trajectoire, zones.

| Circuit | Ce qui est en place | Problèmes constatés | Note avant | Ce que fait la phase 1 |
|---|---|---|---|---|
| **Spa** (référence) | KTX2, AO cuite, asphalte 2.0, stands 3D et garages, commissaires, salissure des bâtiments | Arbres moyens. Mémoire GPU la plus lourde (textures 4K) | **8** | Rien (volontairement intact) |
| **Monza** | Murs, stands, herbe, foule | **29 positions où une barrière est SUR la piste** : s 48–118 et 318–344 (sortie des stands ; c'est probablement le muret entre la voie de sortie et la piste), 990, 5482. Surface rugueuse dans la zone des stands (s 5378–5556). Bâtiments `houses103` trop clairs | 6 | Bâtiments ramenés à un albédo réaliste. Vibreurs et lignes stabilisés |
| **Barcelone** | Murs, herbe, foule | Panneaux MOTOROLA en « métal miroir ». `houses101` trop clair | 6 | Métal accidentel corrigé, albédo, vibreurs |
| **Sepang** | Murs, stands, herbe, foule | Rien de bloquant ; décor un peu plat | 6,5 | Vibreurs, métal accidentel |
| **Silverstone** | Stands | **Pas de `barriers.bin`** : les murs physiques étaient à **36 m** du bord (médiane), donc on traversait les murs visibles. **Bâtiments « presque blancs »** : cause trouvée, voir plus bas. Pas d'herbe fine ni de foule | 4,5 | **Murs réels** (extraits de la scène), **bâtiments corrigés**, ombres des bâtiments en Haute |
| **Marina Bay** (nuit) | Stands, herbe, lightmap de nuit | Pas de `barriers.bin` : murs pris dans la surface, proches des vrais. **Vibreurs qui disparaissent au loin**. Asphalte et murs trop clairs | 5,5 | Vibreurs (cause racine corrigée). Murs : générés mais pas livrés (voir § 6) |
| **Red Bull Ring** | Murs, herbe, foule | **Trous dans les murs** : 19 % des positions côté droit sans barrière à moins de 44 m. Pas de voie des stands. Gros écart de trajectoire à s≈1182 (le pilote automatique sort de 19 m). Matériaux « métal miroir » | 5 | **Murs complétés (0 % de trous)**, métal accidentel, albédo |
| **Bahreïn** | Murs, herbe, foule | Pas de voie des stands. Arbres en « métal ». Le tour automatique échoue déjà avant mes changements | 5,5 | Métal accidentel (arbres, décor), albédo |
| **Hungaroring** | Murs, herbe, foule | Trous dans les murs (12 %/11 %). Le pilote automatique passe **26 %** du tour hors piste : trajectoire ou largeur à revoir. Pas de stands | 4,5 | Albédo du sol des zones DRS. **Murs non livrés** : mes murs générés empêchent le tour automatique (voir § 6) |
| **Interlagos** | Murs, stands, herbe, foule | **« Mur sombre »** de 20 à 32 m de haut le long de la ligne droite (matériau de muret étiré sur un écran géant, déjà présent dans le modèle d'origine). Il donne aussi les **« lattes noires »** vues du dernier secteur. Grillage M19 au fond noir opaque. Bâtiments clairs | 5 | **Écran supprimé** (le muret de 2 m reste), grillage M19 découpé, albédo, vibreurs |
| **Imola** | Murs, herbe, foule | Matériau **« WorldGridMaterial »** (damier de test) visible. Le tour automatique échoue déjà avant mes changements. Pas de stands | 5 | Damier assombri (vrai correctif : phase 3), albédo |
| **Albert Park** | Murs, herbe, foule | Arbres en « métal miroir » (rugosité 0). Le tour automatique échoue déjà avant mes changements. Pas de stands | 5 | Métal accidentel corrigé (arbres moins brillants) |
| **Nürburgring** | Murs, herbe, foule | Une position avec barrière sur la piste (s 3572). Grillages : transparence peut-être perdue. Bâtiments `garage`/`medical` trop clairs | 6 | Albédo, métal, vibreurs |
| **Shanghai** | Herbe | **Pas de `barriers.bin`** (murs à 23–29 m du bord). **Route en métal = 1** (reflets du ciel sur l'asphalte). Pas de stands ni de foule | 4,5 | **Murs réels**, **route corrigée** (métal 0) |
| **Yas Marina** (nuit) | Murs, stands, lightmap | **Asphalte saturé en blanc moucheté** : c'étaient les « trucs sur la piste ». L'émission du modèle (×1,5 à 1,9) s'ajoute à la lumière des projecteurs. Bâtiments en « métal » | 5 | Émission de la route ×0,25, vibreurs ×0,5, dégagements ×0,6 ; métal accidentel corrigé |

### Problèmes communs à tous les circuits (causes racines trouvées)

1. **Vibreurs qui disparaissent, surtout de nuit.** Le plan proche de la caméra était à **8 cm** dans toutes les vues. La précision de profondeur à 100 m devient alors plus grossière que les 1 à 4 cm qui séparent le vibreur de l'asphalte : le vibreur passe « sous » la route (z-fighting). La nuit, l'asphalte émissif rend l'effet encore plus visible. **Corrigé :**
   - plan proche à 30 cm en vue poursuite, TV et libre (8 cm conservés en cockpit, T-cam, nez et volant) ;
   - décalage de profondeur sur tous les vibreurs, lignes et la gomme (tous les circuits sauf Spa).
2. **« Métal accidentel ».** Beaucoup de matériaux ont été exportés **sans facteur métal**. Le glTF considère alors que le métal vaut 1 : ces surfaces deviennent des miroirs chromés qui reflètent le ciel blanc. C'est la vraie cause des bâtiments « presque blancs » de Silverstone (`metals1` rugosité 0,08, `box1_multimap` 0,2, `tile1` 0,3). Même chose pour la route de Shanghai, les arbres d'Albert Park et de Bahreïn, et les bâtiments de Yas. **Corrigé à l'exécution** pour tous les circuits sauf Spa :
   - béton, peinture et bardage peint → métal 0, rugosité ≥ 0,55 (0,4 pour le bardage) ;
   - métal nu (acier, alu, treillis) → métal 0,5, rugosité ≥ 0,35 ;
   - verre et eau inchangés.
3. **Bâtiments trop clairs.** Albédo moyen mesuré sur les textures publiées au-dessus de 0,40 en linéaire, alors qu'un béton ou une peinture extérieure réels sont autour de 0,25 à 0,38. **Corrigé** par une table par circuit (`src/render/trackFixes.ts`), plus la salissure procédurale déjà utilisée à Spa (aucune texture en plus).
4. **Murs invisibles ou absents.** Silverstone et Shanghai n'avaient aucun fichier de murs, et Red Bull Ring avait des trous. Le nouvel outil `tools/extract_barriers.mjs` reconstruit les murs à partir de la géométrie visible. Validation sur Interlagos contre le convertisseur officiel : écart médian de 0,2 m sur le premier mur touché.
5. **Rebonds.** Ils ne sont pas reproduits dans les données. Rugosité de surface au 99e centile : 0,2 à 0,26 cm/m² partout, sauf la zone des stands de Monza. Pistes à vérifier *(à mesurer)* :
   - hauteur des vibreurs physiques par rapport à la hauteur visuelle ;
   - différence entre la piste visible et la grille physique (0,25 m) dans les compressions ;
   - réaction de la suspension au passage sur `type 2` (vibreur).

   Ce point sera traité en phase 2 avec une télémétrie de la hauteur de caisse.

---

## 2. Audit des autres domaines

| Domaine | État | Problèmes | Priorité |
|---|---|---|---|
| **Éclairage de nuit** (Yas, Marina) | Lightmap d'émission par circuit + classes de matériaux | Tout est « auto-éclairé » au lieu d'être éclairé par les projecteurs : pas de spéculaire des projecteurs sur l'asphalte, pas de halo, ciel noir uni. Monuments (hôtel W de Yas, Marina Bay Sands, grande roue) sans éclairage propre | Haute (phase 3) |
| **Monuments et décor** | Modèles d'origine | Façades plates, certaines « écrans » géants (Interlagos), damier de test (Imola) | Moyenne |
| **Textures** | KTX2 pour Spa et Barcelone ; WebP ailleurs | Les WebP sont **décompressées en RGBA dans la mémoire GPU**, environ 4 à 6 fois plus lourdes que KTX2/ASTC. C'est la cause probable des plantages iOS (voir le bandeau) | **Haute** |
| **Photoréalisme** | ACES, GTAO (pas sur mobile), asphalte 2.0, AO cuite (Spa, Interlagos) | Pas d'AO sur iPhone hors Spa, pas d'ombres de bâtiments (sauf Ultra), albédos et métal faux (corrigés en partie) | Haute |
| **Ciel dynamique** | Skydome + soleil | Nuages statiques, pas de diffusion atmosphérique au coucher, pas d'étoiles ni de lune la nuit | Moyenne |
| **Pluie** | Mouillé procédural sur l'asphalte, gerbes | Pas de trajectoire qui sèche, pas de reflets réels, pas de gouttes sur la caméra cockpit | Moyenne |
| **Feux arrière / feux de pluie** | `rearGlow.ts` | Clignotement correct ; pas de bloom sur mobile, donc feux peu visibles | Basse |
| **Adversaires (rendu)** | `fieldView` : voitures instanciées, livrées 2020 | Peu de détail à distance, pas de roues qui braquent ou tournent de façon crédible hors des 4 voitures « hybrides », pas d'ombres propres | Moyenne |
| **IA** | Simulation « espace piste » (s, d, v) à 60 Hz ; **au plus 4 IA « hybrides »** avec la vraie physique `Vehicle` (6 en mode TV) | Les 15 autres **n'ont pas de vraie physique** : ce sont des profils de vitesse plus un écart latéral, d'où des trajectoires « sur rail », qui ne suivent pas la vraie ligne de course dans les enchaînements et n'ont aucune dérive. **Stratégie** : un seul arrêt calculé à l'avance, pas de réaction à la météo ni au safety car *(à confirmer dans `sim.ts`)* | **Haute** (phase 4) |
| **Voie des stands** | Spa, Monza, Barcelone, Sepang, Silverstone, Marina, Interlagos, Yas | Absente à Red Bull Ring, Bahreïn, Hungaroring, Imola, Albert Park, Nürburgring, Shanghai. **Bug corrigé : pénalité en longeant l'entrée sans entrer** (voir § 5) | Haute |
| **Commissaires et drapeaux** | Spa (`marshals.json`), Monza | Absents ailleurs ; drapeaux réduits à des icônes du HUD | Moyenne |
| **Safety car / VSC / drapeau rouge** | `control.ts` | Fonctionnent dans la simulation. Pas de voiture de sécurité 3D sur la plupart des circuits, pas de retour aux stands animé au drapeau rouge | Moyenne |
| **Sons moteur** | Mercedes : banque de 13 boucles. Ferrari, Honda, Renault : 10 boucles chacune (1,6 s) | **IA** : seulement les 3 voitures les plus proches, et **une seule boucle** jouée en vitesse variable. D'où un son pauvre, sans charge ni décharge, sans Doppler crédible. **Voix dans le moteur Red Bull** : expliqué juste après ce tableau | **Haute** |
| **Pneus** | Modèle complet (température, usure, crevaison) pour le joueur | Les IA ont un modèle simplifié ; pas de gomme sur la piste (marbles) | Moyenne |
| **Physique** | `Vehicle` à 240 Hz, collisions balayées sur 16 points, dégâts | Solide. Restent à voir : les rebonds (§ 1) et le fait que les **murs dépendent du fichier `barriers.bin`** | — |
| **Arbres** | Cartes croisées + alpha-to-coverage + vent | « Pas bons partout » : cartes de 512 px floues, pas de variation de teinte, pas de LOD par imposteur, arbres en métal (corrigé). Des arbres photogrammétriques légers ou des imposteurs octaédriques sont prévus en phase 6 | Moyenne |

**D'où vient la voix dans le moteur Red Bull ?** Red Bull et AlphaTauri ont le moteur Honda (`cars2020.ts`). La banque `audio/engine/honda/` vient de l'enregistrement `honda_pu.mp3` fourni avec le projet (`engine-map.json` : « droits à confirmer »). L'analyse spectrale des 10 boucles montre :
- une énergie dans la bande de la voix (300 à 3 400 Hz) de **0,57 à 0,72**, contre 0,44 à 0,52 pour Renault ;
- une hauteur fondamentale instable (coefficient de variation de 0,4 à 0,57).

L'enregistrement source contient donc **de la parole** : commentaire ou radio superposés au moteur. Elle est découpée dans les boucles et rejouée en boucle par `usePU('honda')` (joueur) et `updateNearby` (IA). La boucle choisie pour l'IA est la première au-dessus de 9 000 tr/min, `on_09500`, très chargée en voix.

**Correctif (phase 4) :** refaire la banque Honda depuis un enregistrement moteur propre. À défaut, la synthèse `enginesim/` existe déjà dans le code.

**Pourquoi le bandeau « Qualité réduite : plantage GPU précédent » apparaît (`src/diag.ts`) :**
1. Au démarrage, le jeu note l'heure (`w11.alive`), puis envoie un battement toutes les 5 s.
2. Si la session précédente s'est arrêtée **moins de 45 s après le démarrage** alors que la page était visible, le jeu considère qu'iOS a tué l'onglet par manque de mémoire. Il baisse alors la qualité d'un cran (`w11.drop`, jusqu'à 3 crans, puis mode sans échec) et affiche le bandeau.
3. Le cran n'est rendu qu'après **2 minutes de session stable**.

Les vraies causes possibles :
- **pic de mémoire au chargement d'un circuit** : textures WebP décompressées, plusieurs tuiles en parallèle, compilation des shaders ;
- **faux positif** : quitter Safari ou changer d'application dans les 45 premières secondes compte aussi comme un plantage, car iOS n'envoie pas toujours `pagehide`.

Phase 2 : KTX2/ASTC partout (division de la mémoire par 4 environ), chargement des tuiles en série sur iPhone, détection fondée sur `webglcontextlost`, et un bouton « rétablir la qualité ».

---

## 3. Listes d'améliorations

### 3.1 Quinze améliorations d'immersion
1. **Vue cockpit « yeux du pilote »** : vraie position de tête, halo, roues avant visibles, mouvement de tête en G latéraux et longitudinaux. On **supprime les rétroviseurs rendus en direct** : 2 rendus de scène en plus par image, et un chargement lent.
2. Éclairage de nuit « console » à Yas et Marina :
   - projecteurs en lumières réelles (groupes de lumières par zone, avec ombres et reflets précalculés) ;
   - spéculaire sur l'asphalte et halos volumétriques ;
   - ciel avec pollution lumineuse ;
   - monuments éclairés (hôtel W, Marina Bay Sands).

   Recherche : la série *F1* d'EA/Codemasters, *Gran Turismo 7* et *Forza Motorsport* utilisent des sondes de lumière précalculées et des reflets d'écran, pas de lumières dynamiques en masse.
3. Lumière du soleil qui change pendant la course (heure du jour) avec ciel diffusé (modèle de Hillaire simplifié).
4. Gomme qui s'accumule sur la trajectoire et « marbles » hors trajectoire (les pneus ramassent, l'adhérence baisse).
5. Piste qui sèche après la pluie, en commençant par la trajectoire ; flaques persistantes.
6. Gouttes et salissures sur la caméra cockpit et T-cam.
7. Commissaires animés et drapeaux physiques (jaune, double jaune, bleu, vert) à leurs postes sur tous les circuits.
8. Voiture de sécurité et voiture médicale 3D, avec gyrophares, sur tous les circuits.
9. Arrêts aux stands animés, mécaniciens et garage : **phase 2, les éléments déjà dans le dépôt sont conservés**.
10. Radio d'équipe contextuelle avec bruit radio réaliste et coupures.
11. Son spatial : réverbération sous les tribunes et les ponts, écho des murs, vent selon la vitesse.
12. Foule animée (cartes animées et drapeaux qui ondulent), plus dense sur les grands circuits.
13. Écrans de chargement « AAA » : présentation du circuit, carte 3D, records, conseil de pilotage.
14. Menus inspirés d'Apple (flou, typographie SF, transitions fluides) et **mode carrière réécrit** (contrats, développement, rivalités).
15. **HUD** :
    - meilleure lisibilité (contraste, taille, ombre portée) ;
    - **HUD du bas déplacé en T-cam** ;
    - le volant reste tel quel.

### 3.2 Dix optimisations de performance (vraies causes de chutes d'images)
1. **Textures WebP décompressées en GPU.** On passe tous les circuits en **KTX2/ASTC** (comme Spa) : mémoire ÷ 4, envoi au GPU sans à-coup, et fin des plantages qui affichent le bandeau.
2. **Rétroviseurs** : 2 rendus de scène supplémentaires par image en cockpit. On les supprime ou on les remplace par une image figée mise à jour toutes les 4 images.
3. **Sonde de reflet** : une face de cubemap par image en Haute (`probeEvery: 1`), soit un rendu de scène en plus par image. Passer à une face toutes les 3 images en course.
4. **Compilation de shaders en course** : chaque combinaison de correctifs (asphalte, mouillé, détail, AO, salissure) crée une variante. Il faut tout précompiler au chargement (`compileAsync` sur toutes les tuiles) pour éviter les saccades au premier passage.
5. **Ombres** : l'ombre du soleil est recalculée à chaque image. La mettre à jour une image sur deux en 30 i/s, et ne garder que les éléments proches (déjà limité à 34 m).
6. **Draw calls des tuiles** : 1 appel par matériau et par tuile. Fusionner les petits matériaux de décor en atlas (cible : moins de 400 appels par image).
7. **19 IA** : la simulation « espace piste » est légère, mais `fieldView` met à jour 19 voitures complètes (roues, livrées). Il faut un LOD des voitures (maillage à 3 000 triangles au-delà de 60 m) et ne pas animer celles qui sont hors champ.
8. **IA hybrides** : 4 `Vehicle` à 240 Hz, environ autant que la voiture du joueur ×4. Passer à 120 Hz pour celles qui sont à plus de 30 m *(à mesurer)*.
9. **Ramasse-miettes** : vérifier les allocations par image (tableaux temporaires dans `sim.ts`, `audio.updateNearby`, HUD) avec la timeline de Safari ; c'est la cause classique des micro-saccades.
10. **Résolution** : en « Haute » sur iPhone, le DPR monte jusqu'à 3. Il faut caler le budget de pixels sur l'écran de l'iPhone 13 (1 170 × 2 532 pixels), environ 1,6 à 2 MP en 60 i/s et 2,8 MP en 30 i/s, et laisser `AdaptiveResolution` gérer le reste.

### 3.3 Dix améliorations choisies librement
1. **Extracteur de murs** (`tools/extract_barriers.mjs`, livré en phase 1) : à utiliser pour tout nouveau circuit, ce qui donne des murs physiques fidèles au visuel.
2. **Audit automatique des matériaux** à chaque conversion : métal accidentel, albédo trop clair, alpha perdu, damier de test. Le convertisseur doit **refuser** ces cas.
3. **Test de non-régression visuelle** : captures automatiques à 5 points par circuit, comparées à la PR précédente (`tests/track_tour.mjs`, livré).
4. **Voie des stands** pour les 7 circuits qui n'en ont pas.
5. **Banques de sons IA** : 3 à 4 boucles par moteur avec un fondu enchaîné selon le régime et la charge, au lieu d'une seule boucle.
6. **Trajectoire IA recalculée** par optimisation de courbure sur la surface réelle (le Hungaroring et Shanghai sortent de la piste en pilote automatique).
7. **Télémétrie de la voiture du joueur** (hauteur de caisse, charges, glisse) dans l'onglet Diagnostic, pour traquer les rebonds.
8. **Mode photo** : caméra libre, profondeur de champ, heure du jour.
9. **Fantôme du meilleur tour** en contre-la-montre.
10. **Écran « Performance »** dans les options : i/s, mémoire GPU, draw calls, en direct, pour vérifier chaque phase sur iPhone 13.

---

## 4. Plan par phases (une PR par phase)

| Phase | Contenu | Vérification |
|---|---|---|
| **1 (cette PR)** | Audit. Murs réels pour Silverstone, Shanghai et Red Bull Ring. Vibreurs de nuit. Métal accidentel. Albédo des bâtiments. Écran géant et grillage d'Interlagos. Asphalte de Yas. Pénalité à l'entrée des stands. Ombres des bâtiments en Haute. Nettoyage | Build, tests, captures avant/après |
| **2** | **Mémoire et stabilité iPhone** : KTX2 partout, chargement en série, détection de plantage fiable. Arrêts aux stands et garages animés (éléments conservés). Rebonds (télémétrie). Murs de Marina et du Hungaroring (trajectoire IA d'abord) | Plus de bandeau en 3 courses ; 60 i/s en Basse |
| **3** | **Nuit console** à Yas et Marina, plus monuments. Ciel dynamique. Damier d'Imola. Façades | Captures nuit et comparaison avec les références console |
| **4** | **IA** : vraie ligne de course, stratégie (météo, safety car, arrêts), sons IA multi-boucles, banque Honda propre ; optimisation avec 19 IA | 60 i/s en course pleine sur iPhone 13 |
| **5** | **Interface** : menus Apple, carrière réécrite, écrans de chargement AAA, lisibilité du HUD, HUD de la T-cam | Tests d'interface |
| **6** | **Cockpit « yeux du pilote »** sans rétroviseurs rendus en direct. **Arbres** (imposteurs) | i/s en cockpit ≥ chase |
| **7** | Voies des stands manquantes, commissaires et drapeaux partout, safety car 3D | Tests de course |

---

## 5. Bugs corrigés en phase 1 (détail technique)
- **Pénalité « ligne de sortie des stands » sans entrer** (`core/game.ts`). Le jeu considérait le joueur « engagé » dans les stands dès qu'il passait à moins de 7 m du chemin de la voie des stands, même sur la piste. En continuant sa route, il recevait 5 s de pénalité. La limitation à 80 km/h pouvait aussi s'activer sur la piste. **Désormais**, il faut avoir quitté l'asphalte de la piste pour être engagé, et le limiteur ne s'applique qu'une fois engagé. Vérifié sur les 8 circuits avec stands : le chemin quitte toujours l'asphalte avant la zone limitée.
- **Vibreurs invisibles au loin** : voir § 1.
- **Murs traversables** à Silverstone et Shanghai ; trous à Red Bull Ring.

## 6. Ce qui n'est pas livré en phase 1, et pourquoi
- **Murs de Marina et du Hungaroring.** Les fichiers générés sont prêts (`tools/extract_barriers.mjs`), mais le pilote automatique des tests ne boucle plus le tour : il frôle les vrais murs, qui sont bien placés, et y reste bloqué. Sans tester ces murs dans les vraies courses, je ne les livre pas. Ce sera fait en phase 2, avec la trajectoire IA.
- **Rebonds** : non reproduits dans les données (§ 1), donc à mesurer sur l'iPhone en phase 2.
- **Éclairage de nuit complet, IA, stands, safety car** : hors du périmètre de la phase 1 (demandé).
- **Arbres** : remplacement prévu en phase 6. Le « métal accidentel » des arbres d'Albert Park et de Bahreïn est déjà corrigé.
