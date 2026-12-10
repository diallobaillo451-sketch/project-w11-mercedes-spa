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

## 0. Demande du propriétaire : liste maîtresse (référence pour toutes les phases)

Tout ce qui suit a été demandé et **doit être fait**. Chaque phase coche ce qu'elle livre ; rien n'est retiré de la liste.
Cible : qualité « console AAA » (réalisme, photoréalisme, immersion, physique) sur **iPhone 13 (GPU A15)**, avec **60 i/s constants en
basse résolution et 30 i/s constants en haute résolution**. Qualité avant quantité, pas à pas, sans gaspiller le budget.

**Première demande (détaillée)**
- [x] Audit complet + feuille de route (ce document) : inventaire noté de chaque circuit, audit des autres domaines, 15 améliorations
  d'immersion, 10 optimisations, 10 améliorations libres, plan par phases (phase 1).
- [x] Murs solides sur tous les circuits (phase 1 : Silverstone, Shanghai, Red Bull Ring ; phase 2 : Hungaroring). [ ] Marina Bay (§ 6).
- [ ] Rebonds supprimés (non reproduits dans les données ; mesure sur iPhone prévue).
- [x] Interlagos : murs noirs et obstacle du dernier secteur (phase 1). [x] Vibreurs de Marina Bay et Yas (phase 1).
- [x] Géométrie et données : Nürburgring, Shanghai, Monza, Barcelone et les autres (phase 1, § 1).
- [x] Vibreurs qui disparaissent la nuit, cause racine (phase 1). [x] Objets sur la piste à Yas, dont panneaux publicitaires (phase 2).
- [x] Red Bull Ring audité et corrigé (phase 1). [x] Pénalité à l'approche de l'entrée des stands (phase 1).
- [x] Bandeau « Qualité réduite » expliqué (§ 2). [x] Corrigé à la source (phase 3 : KTX2 partout, chargement 2 par 2, détection corrigée) — à confirmer sur iPhone.
- [x] Bâtiments presque blancs (Silverstone et autres) : matériaux, ombres/AO, asphalte réaliste (phase 1). [ ] Arbres (phase 6).
- [x] Nettoyage des fichiers inutiles dans un commit séparé, sans toucher aux stands/garages (phase 1).
- [ ] Éclairage de nuit de Yas et Marina d'après une vraie recherche (**phase 2 : zones + hôtel W livrés**, § 7 ; phase 3 : le reste).
- [ ] Menus inspirés d'Apple, vraiment soignés ; carrière réécrite ; écrans de chargement AAA.
- [ ] Vraie vue cockpit « yeux du pilote » ; suppression des rétroviseurs lents ; HUD du bas déplacé en T-cam ; lisibilité des textes.
- [ ] IA : vraie physique, meilleur aspect, ligne de course, stratégie ; sons IA ; voix dans le moteur Red Bull ; optimisation avec beaucoup d'IA.

**Demandes suivantes**
- [x] (phase 5) Pluie extrêmement réaliste, comme les retransmissions et caméras embarquées de F1 : adhérence, aquaplaning, conduite très réaliste,
  vrai **déluge**, vraies gerbes d'eau derrière les voitures, **gouttes sur la caméra**, piste qui sèche avec trajectoire sèche.
- [ ] Son de chaque moteur adverse aussi soigné que celui de la Mercedes.
- [ ] Photoréalisme « comme la vraie vie » : **15 éléments de réalisme** (§ 8.1), appliqués à tous les circuits.
- [ ] Stands : poser sur tous les circuits les panneaux d'équipe et le muret déjà présents dans le dépôt ; **mon emplacement d'arrêt** ;
  **choix des pneus** à l'arrêt.
- [ ] Marina Bay et Yas Marina très bien éclairés, avec les **vraies couleurs** de ces GP de nuit (§ 7).
- [ ] IA vraiment forte et intelligente selon la difficulté (bagarre, dépassement, défense, stratégie), avec vraie physique.
- [ ] Dégâts / destruction plus réalistes (pièces qui cassent, ailerons, débris, effet sur la conduite), joueur et IA.
- [ ] **Hub de replay** après la course : effets de caméra cinéma, angles TV de qualité retransmission (bord de piste, hélico, embarquée,
  T-cam), changement d'angle par le joueur, **caméra casque** immersive (mouvements de tête, visière). Nécessite d'enregistrer la course.
- [ ] **10 améliorations d'immersion en plus** (§ 8.2).
- [ ] **Introduction de course** façon TV : survol cinématique, plans de grille, commentateurs (voir § 8.3 pour la voix).
- [ ] **Animation de fin de course** : drapeau à damier, tour de décélération, célébrations / moment podium.
- [ ] **Son du public** très réaliste : ambiance placée aux vraies tribunes, réactions au départ et aux moments forts (ex. dépassement
  P1/P2 devant une tribune), subtil, seulement près des tribunes (**phase 2 : livré**, § 8.4).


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
| **2** (`phase2-yas-walls-memory`, empilée sur la 1) | **Livré** : objets/panneaux sur la piste de Yas retirés ; murs du Hungaroring ; **nuit par zones** à Yas et Marina d'après la recherche (§ 7) + résille LED animée de l'hôtel W ; **son du public** spatialisé (§ 8.4). **Reste** : KTX2 partout, chargement en série, détection de plantage fiable (bandeau) | Captures nuit avant/après ; test audio hors ligne ; tests physique/IA ; build |
| **3** (`phase3-memory-night`) | **Livré** : textures KTX2/ASTC sur les 11 circuits qui n'en avaient pas (Nürburgring 152 → 81 Mo, Yas 106 → 69 Mo, Marina 82 → 63 Mo de textures), tuiles du départ 2 par 2 sur mobile, détection de plantage limitée au chargement + bouton « Rétablir », **ciel de nuit de ville** à Yas et Marina (plus de Voie lactée ni de brume verte). **Reporté** : projecteurs en lumières réelles groupées + spéculaire de l'asphalte, tunnel de sortie des stands de Yas, Marina Bay Sands / Flyer lointains (besoin de géométrie ; à mesurer sur iPhone), ciel dynamique | Mémoire mesurée (`tests/tex_mem.mjs`), captures |
| **4** (`phase4-pits`) | **Livré** sur les 7 circuits qui ont une voie des stands (Monza, Barcelone, Sepang, Silverstone, Marina, Interlagos, Yas ; Spa avait déjà tout) : les **10 perchoirs du muret** du dépôt (`assets/spa_pits/pitwall_stands.glb`) posés en face du box de chaque équipe, les **bandeaux d'équipe** du dépôt (haut des textures `team_<id>`) au-dessus des garages quand une façade est trouvée, **les 10 box peints au sol** (cadre, repères de roues, ligne d'arrêt, nom d'équipe), **le mien en couleurs de l'équipe avec mon numéro**, **choix des pneus** à l'entrée des stands (Tendre / Medium / Dur / Inter / Pluie, conseil de l'ingénieur, monté à l'arrêt). Box, IA et peinture partagent un seul calcul (`pitBoxP`). Garages, animations d'arrêt et objets des garages **non touchés**. Correctif : les textures `team_*.ktx2` de `spa_pits` sont en base64 dans le dépôt (illisibles par le jeu) ; les bandeaux utilisent un atlas WebP décodé. **Reste** (phase 10) : voies des stands absentes sur 7 circuits (Red Bull Ring, Bahreïn, Hungaroring, Imola, Albert Park, Nürburgring, Shanghai), mécaniciens animés au box hors Spa (**en attente**, décision du propriétaire) | `tests/pit_tour.mjs`, `tests/pit_tyres.mjs`, captures |
| **5** (`phase5-rain`) | **Livré** : nouvelle météo **Déluge** (≈ 25 mm/h, film d'eau ≈ 3,4 mm, ciel sombre, brouillard de pluie ≈ 200 m), choisissable dans les menus, le week-end et le garage ; direction de course : **safety car** après 20 s de déluge, **drapeau rouge** (une fois par course) après 90 s. **Gerbes d'eau** refaites : « queue de coq » des roues arrière, panache du diffuseur, rideau qui reste suspendu ~2,5 s, gerbe des roues avant vue du cockpit ; brume grise texturée au lieu d'un nuage rose ; feu de pluie plus discret. **Gouttes sur l'objectif** (cockpit, T-cam, nez) : lentilles avec reflet, chassées par l'air à haute vitesse, petites perles qui restent. Rayures de pluie plus fines et proportionnées à l'intensité. **Son** : sifflement d'eau plus fort en aquaplaning, tambour de pluie en déluge. Déjà en place et vérifié par test : aquaplaning selon le pneu et la vitesse (slick ≫ inter > pluie), trajectoire qui sèche en premier, pneus inter/pluie qui surchauffent sur piste sèche. **Reste** : reflets des voitures dans les flaques, essuie-glace de visière, son des gerbes des autres voitures | `tests/rain_phase5.test.ts`, `tests/env.test.ts`, `tests/car_spray.test.ts`, `tests/rain_tour.mjs`, captures |
| **6** (`phase6-ai-damage-sound`) | **Livré** : **les 19 IA roulent en vraie physique** (modèle Vehicle complet de leur équipe ; 4 plus proches à 240 Hz, les autres à 120 Hz ; 10 si l'appareil passe en mode 30 i/s) ; pilote IA : couloir de trafic prédictif + test géométrique dans les épingles, freinage d'urgence, écart roue dans roue ; vitesse limitée par l'adhérence **mouillée** réelle du composé ; **stratégie pluie** : appel « box » en plein tour (plus tôt aux difficultés hautes), départ sous la pluie en inter/pluie, averse progressive (~30 s) ; drapeau rouge seulement à 3 accidents en 30 s. **Dégâts IA** : aileron avant / arrière qui disparaissent au-delà de 60 %, débris, voiture de secours si un modèle d'équipe manque (plus de voiture invisible). **Son** : chaque IA a la banque multi-régimes de SON motoriste (jusqu'à 5 boucles en charge + 1 hors charge, fondu à puissance constante), régime et rapport réels, stéréo (PannerNode), Doppler, filtre d'air ; **voix retirée** de l'échantillon Honda. Coût mesuré : ≈ 0,5 ms par pas de 1/240 s pour tout le plateau (≈ 2 ms par image à 60 i/s). **Reste** : plateau physique ≈ 10 % plus lent que le modèle 1D dans le trafic, encore ≈ 1 abandon pour 4 tours (accrochages au 1er virage), dégâts visuels du joueur inchangés | `tests/ai_field_phase6.test.ts`, `tests/ai_engines.mjs`, `tests/field_tour.mjs`, captures |
| **7** (`phase7-presentation`) | **Livré** : **intro TV** de 12 s en 3 plans (hélico en orbite, travelling bas le long de la grille, descente derrière la voiture) avec **carton titre** façon retransmission (circuit, tours, météo, plateau), retour automatique à la caméra du joueur au 1er feu ; **arrivée** : orbite au damier + **classement animé** (lignes en cascade, couleur d'équipe, écarts / tours / abandons) ; **hub de replay** : enregistrement de toute la course (20 voitures, 10 Hz, 6 dernières minutes, ≈ 4 Mo, sans allocation), bouton « Replay de la course » sur l'écran de résultats, lecture / pause, ±10 s, barre de défilement, vitesses ×0,25 à ×4, voiture précédente / suivante, **6 caméras** : TV, bord de piste (ras du sol, zoom), hélico (longue focale), **casque** (mouvements de tête dans les virages, roulis, vibrations), poursuite, T-cam. **Commentaire : aucun** (pas de voix préenregistrée de qualité disponible ; pas de synthèse robotique, § 8.3). **Reste** : répliques de commentateurs enregistrées ; tour de décélération / podium déplacés en § 9. Roues du joueur en replay : livrées | `tests/phase7_tour.mjs`, captures `w11-shots/phase7/` |
| **8** | **Interface** : menus Apple, carrière réécrite, écrans de chargement AAA, lisibilité du HUD, HUD de la T-cam | Tests d'interface |
| **9** (`phase9-cockpit-realism`) | **En cours.** Livré : bord de visière et rembourrage du casque en vue cockpit ; herbe tondue en bandes (n° 6) ; **traces de freinage** (zones déduites de la courbure) (n° 3) ; **vibreurs usés** (gomme, peinture écaillée) (n° 4) ; **lignes blanches** usées, plus lisses et **glissantes sous la pluie** (−25 %) (n° 5) ; **perspective atmosphérique par circuit** (Bahreïn, Sepang, Shanghai, Spa, Nürburgring, Hungaroring, Interlagos ; `?haze=0` pour couper) (n° 9) ; **murs et rails** : traces de gomme horizontales par plaques (n° 7, effet discret, à vérifier de près). Corrigé : replay à piste blanche (streaming des tuiles autour de la voiture rejouée) et harnais de capture. Déjà en place : œil sous le halo, volant/gants/écran vivant, ombres de contact, gomme/marbles, terre en piste, flaques, feux de départ (Spa). **Arbres refaits dans Blender** : 8 modèles (2 épicéas, 2 feuillus, 2 pins parasols, 2 palmiers ; 100 à 214 triangles) et un atlas d'imposteurs cuit depuis ces mêmes modèles. Le 3D est rendu à moins de 150 m, les imposteurs au-delà et dans les tuiles lointaines : il ne reste plus d'anciennes cartes d'arbres. Chaque ancien arbre est remplacé par un nouveau, au même endroit. Les essences dépendent de la région, sur 13 circuits ; sur les circuits aux noms anonymes, les arbres sont repérés par la classe du matériau. **Livré aussi** : vitres réfléchissantes (Fresnel), brume de chaleur, exposition « TV », poussière de dégagement plus dense, voiture qui se salit, ombres de nuages (§ 8.2 n° 9), écran Performance `?perf=1` (§ 3.3 n° 10), tableau de bord T-cam remis en bas. **Ajouté ensuite** : arbres de Yas, Marina et Shanghai (16 circuits couverts), petits arbres et bosquets larges remplacés aussi, feuillus plus fins de près ; **appels de dessin ramenés sous l'ancien niveau** (un lot d'imposteurs par tuile + un lot 3D par essence : Spa ≈ 590–1040 contre ≈ 1200 avec les anciennes cartes, Yas 473 → 363, Marina 1143 → 1080, Monza 305 → 312) ; **couleurs calées** (albédo par essence, verts désaturés, épicéas plus sombres, pins vert-olive, palmiers vert-jaune, variation par arbre, occlusion dans la couronne, imposteurs calés sur le 3D, même brume) ; panneau des stands (§ 8.2 n° 7, en course) ; panneaux lumineux des commissaires déjà présents (n° 3). **Reste** : mesure i/s sur iPhone, vérification visuelle du panneau des stands en course, autres éléments § 8.2 / § 3.3 non encore livrés | i/s en cockpit ≥ chase |
| **10** | Voies des stands manquantes, commissaires et drapeaux partout, safety car 3D ; 10 immersions supplémentaires (§ 8.2). **Mécaniciens animés : en attente** (le propriétaire dira quand les faire) | Tests de course |
| **10 bis** | **Hiérarchie pilotes / voitures et IA réaliste** (§ 8.7), **peintures qui ressortent** (IA au niveau de ma voiture), **ambiance des courses de nuit** (fusionnée avec la liste de fin, § 9) | Évaluation sur 12 courses : distribution des classements |
| **11** | **Météo adaptative en course** (demande du 9 décembre, § 8.6) : soleil → chaleur → nuages → pluie progressive → accalmie → piste qui sèche, selon le climat réel de chaque circuit ; stratégie de pneus joueur et IA | 12 courses : DNF, temps au tour sec / mouillé, i/s iPhone |

Chaque phase = une branche empilée sur la précédente et une PR contre `main` qui le signale.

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

---

## 7. Éclairage de nuit : recherche (Marina Bay, Yas Marina) et ce qui est appliqué

### 7.1 Ce que font les vrais circuits (sources)
**Marina Bay (Singapour)**
- ~1 600 projecteurs (1 618 en 2023) **Philips ArenaVision LED** montés par DZ Engineering, sur un portique d'aluminium à **10 m** de haut,
  **d'un seul côté** de la piste, un projecteur tous les **4 m**, pylônes tous les 32 m ; ~**3 000 lux** sur la piste (4× un stade de football).
  Sources : FIA (preview GP 2012), Philips/WebWire 2008, Signify (blog « Track lighting »), dossier de presse SGP 2023 (annexe A), CNA 2022.
- **Couleur** : 4 200 K jusqu'en 2022 (halogénures), **5 700 K ± 400 K depuis 2023** (LED), IRC 85-90 : rendu « lumière du jour ».
- La FIA privilégie l'**uniformité** à l'intensité (pas de zones d'ombre qui faussent la vitesse perçue) ; faisceaux réglés pour éviter
  l'éblouissement et les reflets.
- Autour : la ville (lampadaires chauds), façades coloniales et **Fullerton** éclairées, **pont Anderson**, passage sous le **pont Benjamin
  Sheares**, passage inférieur de l'**Esplanade**, tribune de la baie, passage sous l'ECP ; **Singapore Flyer** au bout des stands ;
  Marina Bay Sands visible des derniers virages. Vue de la baie, la piste est « un couloir lumineux dans la ville sombre ».

**Yas Marina (Abu Dhabi)**
- **Musco** : à l'origine ~4 700 luminaires sur ~550 structures (121 grands mâts + centaines de mâts bas de 3 à 12 m « Mirtran » contre
  les ombres dans les virages), ~**1 500 lux verticaux** sur la piste, objectif « une course de jour sans la chaleur ». Depuis 2023 :
  **TLC for LED**, 4 329 luminaires dont **496 à couleur variable** (accents des mâts, spectacles de lumière programmés).
  Sources : Musco (projet Yas Marina), WIRED 2011, Gulf News 2009, IV Lighting 2023.
- **Tunnel de sortie des stands** (sous le virage 1) : réglettes de plafond type station-service (400 W).
- **Hôtel W (ex-Yas Hotel)** au-dessus de la piste : résille de ~5 000 luminaires **LED RGBW** (Arup / Asymptote) qui jouent des vagues lentes,
  couleurs « ambiantes, éthérées », pas un écran de Las Vegas ; reprogrammable pour la course.
- Course qui commence au crépuscule et finit de nuit ; rendu TV très uniforme.

**Jeux console (comment ils obtiennent ce rendu)**
- *Gran Turismo 7* : HDR, éblouissement (glare/bloom) physique, exposition automatique et **balance des blancs** liées au tone mapping,
  lumières artificielles calculées d'après des mesures spectrales (SIGGRAPH 2025, Polyphony).
- *Forza Motorsport* : sondes de lumière dynamiques placées automatiquement + lightmaps précalculées pour l'éclairage fixe de la piste ;
  à la tombée de la nuit, des projecteurs « régularisent » les zones sombres (Digital Foundry 2023).
- Conséquence pour un iPhone 13 : l'éclairage fixe doit être **précalculé** (carte de lumière), avec peu de lumières dynamiques, et un bon
  tone mapping / bloom. C'est la voie suivie.

### 7.2 Appliqué en phase 2
- `tools/night_zones.py` produit une **carte de lumière RVB par zones**. La piste est un couloir **uniforme** (bord, murs, dégagements),
  avec un léger rythme des mâts. La balance des blancs est réglée sur 5 700 K : la piste paraît blanche neutre, comme à la TV.
  - **Marina** : pont Benjamin Sheares, passage de l'Esplanade, tribune de la baie et ECP à 4 300-4 600 K, plus chauds et un peu moins
    lumineux. Ville et façades coloniales en lumière parasite chaude (2 600-3 000 K) ; Fullerton doré ; pont de l'Esplanade sans
    parasite (au-dessus de l'eau). Ligne droite des stands +10 %.
  - **Yas** : ligne droite des stands +10-12 %. Les **142 lampadaires seuls laissaient la ligne droite des stands presque noire** :
    corrigé. Marina en parasite chaud ; dessous de l'hôtel W bleuté.
- **Hôtel W** : la résille (classe `ledshow`) joue des vagues bleu profond → violet → blanc → magenta, pour 1 uniforme par image.
- Les zones sont placées le long de la piste, d'après la géométrie couverte (`tools/find_covered_sections.mjs` : ponts, tribunes,
  hôtel). Les limites restent **estimées** à ±50 m ; elles sont à affiner avec des images de retransmission.
- Coût : identique à avant (même texture, lue en RVB au lieu de R).
- Captures : `/workspace/w11-shots/phase2/night_before|night_after/`, comparatifs `night_*_cmp.jpg`.

### 7.3 Reste à faire (phase 3)
- Projecteurs en vraies lumières groupées près de la voiture, avec un spéculaire de l'asphalte (reflets allongés des mâts sur le sol).
- Accents de couleur des mâts de Yas.
- Tunnel de sortie des stands de Yas : réglettes de plafond sur la voie des stands.
- Marina Bay Sands et Singapore Flyer éclairés au loin.
- Ciel avec pollution lumineuse orangée (Singapour) ou bleu-violet (Abu Dhabi).
- Bloom et exposition à la GT7.

---

## 8. Nouvelles listes demandées

### 8.1 Quinze éléments de réalisme (photoréalisme, tous les circuits)
1. **Asphalte** : granulats visibles de près (détail PBR tuilé, généralisé à tous les circuits, pas seulement Spa).
2. **Trajectoire gommée** : plus sombre et plus brillante ; « marbles » hors trajectoire.
3. **Traces de freinage** persistantes aux points de freinage.
4. **Vibreurs usés** : traces de pneus, peinture écaillée.
5. **Lignes blanches** : rugosité et brillance différentes de l'asphalte (glissantes sous la pluie).
6. **Herbe** : tonte en bandes, variation de teinte, brins 3D en bordure.
7. **Murs et rails** sales : traces de gomme et impacts (Singapour, Monaco).
8. **Vitres des bâtiments** avec reflets (cubemap) et AO de contact au pied des murs.
9. **Perspective atmosphérique** selon l'heure et l'humidité (brume chaude à Bahreïn, humide à Singapour).
10. **Brume de chaleur** au-dessus de l'asphalte chaud et derrière les échappements.
11. **Ombres de contact** sous les voitures (AO voiture/sol).
12. **Exposition automatique et balance des blancs** « caméra TV », bloom physique (méthode GT7).
13. **Piste mouillée** qui reflète, et flaques.
14. **Poussière et gravier** projetés en sortie de piste ; terre ramenée sur la piste.
15. **Voitures qui vivent** : salissure progressive, disques de frein incandescents, pneus qui s'usent visuellement (graining).

### 8.2 Dix améliorations d'immersion en plus
1. **Tour de formation** vivant : zigzags pour chauffer les pneus, mécaniciens qui quittent la grille, fumée des couvertures chauffantes.
2. **Feux de départ** physiques sur le portique (dans la scène, pas seulement dans le HUD).
3. **Panneaux lumineux des commissaires** (jaune, bleu, vert, rouge) tout autour de la piste.
4. Messages de **direction de course** (limites de piste, enquête) relayés par l'ingénieur.
5. **Caméra casque** : tremblements aux vibreurs et à haute vitesse (buffeting), tête qui suit les G.
6. **Écran du volant animé** : delta, ERS, messages.
7. **Panneau des stands** tendu au-dessus du muret à chaque passage.
8. **Ambiance par circuit** : avions à Abu Dhabi, bateaux et ville à Singapour, oiseaux et forêt à Spa, sono du circuit. Toujours subtile.
9. **Météo vivante** : nuages qui défilent, ombres de nuages sur la piste, vent dans les drapeaux.
10. **Retour haptique** des manettes compatibles (vibreurs, chocs). Sur iPhone, Safari ne donne pas accès au moteur Taptic.

### 8.3 Introduction, commentateurs, fin de course, replay
- **Intro** : survol du circuit, puis plans de grille (caméra au ras du sol, voitures, mécaniciens), puis plan de pole, puis feux.
  Musique et public du circuit (§ 8.4).
- **Voix des commentateurs**, sans « faire semblant » de qualité :
  - la synthèse vocale du navigateur (`speechSynthesis`) sonne robotique sur iPhone, donc on ne l'utilise pas pour des commentateurs ;
  - plan : ~60 répliques françaises **préenregistrées**, soit voix humaine, soit voix de synthèse neuronale de haute qualité générée
    hors ligne avec une licence d'usage claire ;
  - répliques paramétrées : circuit, poleman, météo, position du joueur ;
  - mixées comme une retransmission, avec la réverbération du circuit.
  - En attendant ces voix, l'intro tourne **sans** commentaire plutôt qu'avec une mauvaise voix.
- **Fin de course** : drapeau agité, tour de décélération (les IA saluent et ralentissent), arrivée au parc fermé, podium avec public
  et applaudissements (déjà disponibles en phase 2).
- **Hub de replay** :
  - enregistrement compact de l'état de course (positions/orientations de 20 voitures à 20 Hz, événements), environ 1 Mo pour 30 tours ;
  - relecture interpolée ;
  - caméras TV : bord de piste avec suivi et zoom, hélico, embarquées, T-cam ;
  - **caméra casque** : visière, mouvements de tête, flou de bord ;
  - changement d'angle au toucher, ralenti et effets cinéma (profondeur de champ, flou de mouvement léger).

### 8.4 Son du public (livré en phase 2)
- Les **tribunes réelles** de chaque circuit sont des sources sonores : `crowd_audio.json`, extrait des places de `crowd.bin` ou des
  matériaux de tribune. Shanghai n'a pas de tribune identifiable dans le modèle : tribune principale estimée.
- L'ambiance joue sur les 3 tribunes les plus proches, avec :
  - HRTF, atténuation, et l'air qui étouffe les aigus avec la distance ;
  - quasiment rien à bord (casque) ;
  - plus d'excitation sous les feux et à l'arrivée.
- **Réactions** :
  - au départ ;
  - au changement de leader et quand le joueur entre dans le top 3, **à moins de 160 m d'une tribune seulement** ;
  - au drapeau à damier (puis applaudissements).
- Chaque réaction arrive avec le **retard du son** (343 m/s) et se propage de tribune en tribune. Elle varie à chaque fois, et une même
  tribune ne réagit pas deux fois en 12 s.
- Sons réels sous licence libre, dont des **applaudissements et klaxons du GP de Grande-Bretagne 2012** (`public/audio/crowd/CREDITS.txt`).
- `tests/crowd_audio.mjs` vérifie hors ligne :
  - ambiance à −41 dB à 60 m ;
  - réaction +10 dB ;
  - retard 4,4 s pour 4,18 s attendues ;
  - aucune saturation ;
  - aucun public sur un circuit sans tribunes.
- **À écouter sur iPhone** : le réglage fin du niveau se fait à l'oreille (`?crowdG=`).

### 8.5 Constat sur le son des IA (pour la phase 6)
`audio.updateNearby` :
- 3 voix au plus ;
- **une seule boucle** par motoriste (la première en charge au-dessus de 9 000 tr/min) ;
- régime **inventé** à partir de la vitesse (`4200 + v × 68`) ;
- **aucune spatialisation** : pas de PannerNode, seulement du gain, donc pas de Doppler ni de côté gauche/droite.

C'est pourquoi les autres voitures sonnent moins bien que la Mercedes, qui a une banque multi-boucles et le Doppler. Le plan pour la
phase 6 est de donner à chaque IA :
- la banque complète de son motoriste ;
- un régime venant de son vrai rapport ;
- un PannerNode ;
- le Doppler.


### 8.6 Météo adaptative en course (phase 11, demande du propriétaire du 9 décembre)
Une météo qui **évolue pendant la course**, de façon naturelle et progressive, seulement avec les états possibles sur le circuit (climat réel).

**Enchaînement type** (chaque étape dure plusieurs minutes, avec des transitions lissées) :
1. **Plein soleil**.
2. **Plus chaud** : plus de brume de chaleur, piste plus chaude, l'adhérence change (pneus qui chauffent plus vite, dégradation plus forte).
3. **Nuages qui se forment** : les ombres de nuages (phase 9) deviennent plus nombreuses et plus sombres, la lumière baisse, le vent se lève.
4. **Pluie** : intensité qui monte puis redescend (bruine, puis pluie forte, puis accalmie). On réutilise les systèmes de la phase 5 : gouttes sur la caméra, gerbes, flaques, adhérence mouillée.
5. **Retour au calme** : les flaques rétrécissent et une **trajectoire sèche apparaît** peu à peu sur la ligne idéale, alors que des zones mouillées restent hors trajectoire.
6. **Pneus** : le moment où il faut changer de pneus (slicks ↔ intermédiaires ↔ pluie) découle de l'état de la piste. L'ingénieur le propose au joueur ; l'IA décide selon son niveau et son équipe.

**Profils par circuit** (probabilités par course ; aucun état impossible sur un circuit). **La pluie reste rare** : beaucoup de courses restent entièrement sèches, comme en vrai. Elle n'est plus probable qu'à Spa, Silverstone et Interlagos, et sous forme d'orages à Sepang et Marina Bay ; jamais à Bahreïn ni à Yas :

| Circuit | Soleil / chaleur | Nuages | Pluie | Remarque |
|---|---|---|---|---|
| Bahreïn, Yas Marina | Très fréquent, forte brume de chaleur (Bahreïn de jour) | Rare | **Jamais** | Désert. Yas et Bahreïn se courent de nuit : pas de chaleur visible de nuit |
| Sepang, Marina Bay | Chaud et humide | Fréquent | Orages possibles (≈ 1 course sur 4), courts et forts | Marina de nuit : averses possibles, pas de brume de chaleur |
| Interlagos | Variable | Fréquent | Assez probable (≈ 1 course sur 3) | Météo très changeante |
| Spa, Nürburgring | Doux, rarement chaud | Très fréquent | Assez probable (≈ 1 course sur 3 ; Nürburgring un peu moins), parfois sur une partie du circuit seulement | Microclimat des Ardennes / de l'Eifel |
| Silverstone | Doux | Fréquent | Assez probable (≈ 1 course sur 4, bruine) | |
| Red Bull Ring, Hungaroring, Monza, Imola | Chaud l'été | Moyen | Rare (orage ≈ 1 course sur 10) | |
| Barcelone | Chaud et sec | Peu | Très rare | |
| Shanghai, Albert Park | Variable | Moyen | Rare (≈ 1 course sur 8) | |

**Technique** :
- Un seul état météo continu (température de l'air et de la piste, couverture nuageuse, intensité de pluie, eau sur la piste) piloté par une courbe tirée au début de la course à partir du profil du circuit.
- On réutilise : la pluie de la phase 5 (eau par zone, flaques, gerbes, gouttes sur l'objectif, adhérence mouillée), les ombres de nuages, la brume de chaleur et la perspective atmosphérique de la phase 9.
- Séchage : l'eau diminue plus vite là où les voitures passent (trajectoire), plus lentement hors ligne et dans les creux.
- Tests : 12 courses avec changement de temps (aucun DNF de plus qu'en sec ou en pluie fixe, stratégies de pneus cohérentes) ; i/s mesurées sur iPhone 13.

### 8.7 Demandes du propriétaire du 9 décembre (suite)
1. **Mécaniciens animés : en attente.** Retirés de la phase 10 ; le propriétaire dira quand les faire.
2. **Photoréalisme encore plus poussé sur chaque circuit** : asphalte, herbe, gravier, murs, bâtiments et arbres repris circuit par circuit, avec des captures avant/après au même endroit.
3. **Pluie rare, comme en vrai** : voir les profils du § 8.6 (beaucoup de courses sèches, jamais à Bahreïn ni à Yas).
4. **Hiérarchie pilotes / voitures (IA)** :
   - rythme = **note de la voiture** (par équipe) + **talent du pilote** ;
   - Hamilton et Verstappen sont les plus forts et ont une voiture de pointe : un peu plus rapides ;
   - le milieu de tableau n'est **jamais plus rapide** que les équipes de tête ;
   - chaque pilote a un **taux d'erreurs** (blocage de roue, sortie large, tête-à-queue), plus faible chez les meilleurs : si un pilote de tête se trompe, un pilote du milieu peut finir haut, mais rarement ;
   - posé sur le plan IA en attente (vitesses cibles par virage tirées de la vraie physique, puis échelle de difficulté) ;
   - validation : 12 courses ou plus, distribution des classements (équipes de tête presque toujours devant, podium du milieu de tableau occasionnel), DNF qui n'augmentent pas.
5. **Peintures qui ressortent, sans exagérer**, surtout sur les voitures IA : vernis (clearcoat), saturation, paillettes métalliques, vrais reflets de l'environnement. Les matériaux des IA doivent être au niveau de ma voiture.
6. **Courses de nuit (Yas, Marina Bay)** : ambiance des lumières des bâtiments, lampadaires et autres lumières qui font le charme de ces courses (ponts, enseignes, bateaux, LED de l'hôtel, traînées de lumière). Fusionné avec la passe d'éclairage de la liste de fin (§ 9).
7. **Optimisation : exigence permanente** pour chaque changement (appels de rendu, instanciation, budget iPhone 13), mesurée avec l'écran Performance (`?perf=1`).

### Plan IA (mis en attente, à reprendre après la phase 9)
- Constat (banc « IA seule », `PROF=1`) : sans trafic, l'IA physique est ~4,5 % plus lente que l'ancien modèle 1D (113,7 s contre 108,8 s au tour 3 à Spa) ; le trafic ajoute le reste (tour 2 en course ≈ 121–126 s).
- Plan : **recalculer les consignes de vitesse de l'IA à partir de ce que la voiture physique tient réellement, virage par virage** (tour de calibrage de l'autopilote enregistré par tranche de 10 m, au lieu du profil μ × marge), puis **mise à l'échelle par difficulté** sur ce profil réel ; valider à 1–2 % de l'ancien modèle en solo, puis sur 12 courses sans hausse des abandons.
- Pistes testées sans gain net en course (réglages d'essai désactivés) : OFFT, GSK/GSF/GSR, BKG, TCM, AIGRIP, AIK, CF, PT, YLD.

## 9. À faire à la fin de toutes les phases (demandes du propriétaire du 9 décembre)
1. **Éclairage de nuit de Yas** (Marina Bay est déjà bien éclairée) : voitures trop sombres, projecteurs, hôtel W (LED violet / rouge / bleu), marina, eau et bateaux, toits de tentes violets, dégagements turquoise avec logo (références : `w11-input/night-refs/`).
2. **Plus de lampadaires qui « s'allument » à l'approche** (Yas et Marina) : lumières toujours allumées, sans LOD visible.
3. **Sortie des stands de Yas** : vrai tunnel en asphalte, praticable et éclairé.
4. **Marina Bay** : Flyer, skyline, Padang, traînées de lumière sur le pont, reflets dans l'eau, lampadaires, fenêtres, enseignes. Captures avant / après dans `w11-shots/lighting/`.
5. **Revêtement de piste peu naturel** sur la plupart des circuits (Nürburgring, Interlagos, Sepang…; bons : Barcelone, Silverstone, Spa).
6. **Rebonds** (Red Bull Ring ligne droite de départ, Bahreïn, Albert Park hors trajectoire, Shanghai, Imola, Sepang) : trouver la cause racine (normales du maillage de collision, écart entre la grille de hauteur et le visuel, contact de suspension) et corriger.
7. **Physique des pneus plus poussée** (adhérence, température, usure ressenties au volant) ; usure affichée sur l'écran du volant et dans le HUD.
8. **10 améliorations visuelles** des pneus et de la piste : dégradation visible, graining, blistering, gommes (marbles) hors trajectoire, trajectoire caoutchoutée qui fonce au fil de la course, flanc qui chauffe (fumée légère au blocage), méplat après un blocage, poussière / herbe collée sur la gomme, débris de carbone qui restent sur la piste, traces de pneus après un tête-à-queue.
9. **Fin de course** (déplacé ici à la demande du propriétaire) : la cinématique d'arrivée masque TOUT le HUD ; **tour de décélération** pour tout le monde (joueur et IA, pilotés automatiquement), que l'on peut passer ; puis **tableau de classement** refait en vraie qualité Apple ; moment podium.
