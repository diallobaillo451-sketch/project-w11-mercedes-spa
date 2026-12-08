# Interlagos — convertisseur (`source/interlagos/`)

Reconstruit le circuit d'Interlagos **entièrement depuis le modèle 3D**, sur le même principe que Sepang (convertisseur Python indépendant de
Blender, exécutable localement et intégrable à un pipeline adapté) avec la complétude de Barcelone (stands, barrières, public, herbe 3D) et les noms de matériaux de Spa/Silverstone
pour que les ombrages du jeu s'appliquent tels quels. **Aucun fichier de l'ancienne version d'Interlagos n'est réutilisé** (ni ses chemins
`*_2023_v2`, ni ses valeurs).

## Contenu

| Fichier | Rôle |
|---|---|
| `interlagos_circuit_2023_layout.glb.001 .002 .003` | modèle d'origine (63 Mo) découpé en morceaux de 23 000 000 octets (limite d'envoi de 25 Mo de l'interface GitHub, comme `source/marina/`) ; `cat *.glb.0* > modèle.glb` le reconstitue |
| `build_interlagos.py` | chef d'orchestre : physique → stands → public → barrières → scène → `meta.json` + garde-fous |
| `interlagos_core.py` | lecture du GLB, ligne centrale fermée (squelette du ruban de gomme), tangentes |
| `interlagos_tables.py` | **table de classification des 100 matériaux** (voir plus bas) + réglages (relevé de la gomme, noir relevé, plafonds de textures) |
| `build_physics.py` | `surface.json`, `surface.bin`, `grassmask.bin` (format de `track/surface.ts`) |
| `build_extras.py` | `crowd.bin`, `barriers.bin`, `pitlane.json` |
| `build_scene.py` | tuiles glTF + textures WebP (`tiles.json`, `base.gltf`, `t00…t10.gltf`, `tex/*.webp`) |
| `check_circuit_ts.py` | échoue si l'entrée `interlagos` de `circuit.ts` ne correspond plus aux valeurs mesurées (`meta.json`) |
| `../game/tests/interlagos.test.ts` | tour complet en pilote automatique avec la vraie physique du jeu sur les fichiers générés |

## Utilisation

```
pip install numpy scipy opencv-python-headless pillow
python3 source/interlagos/build_interlagos.py source/interlagos public_interlagos     # dossier avec les morceaux .glb.001…, ou un .glb
python3 source/interlagos/check_circuit_ts.py public_interlagos/track_interlagos/meta.json source/game/src/core/circuit.ts
IL_TRACK=$PWD/public_interlagos/track_interlagos node source/game/tests/interlagos.test.ts          # Node ≥ 22.18
```

Sortie : `public_interlagos/track_interlagos/` (surface, grille d'herbe, public, barrières, stands, `meta.json`) et `public_interlagos/assets/interlagos/`
(scène). Pour cette intégration, la génération locale a écrit dans `source/game/public/`, puis le build Vite a été exécuté avec `VITE_INTERLAGOS=1`.
Les données physiques sont dans `source/game/public/track_interlagos/`; le dossier de scène `source/game/public/assets/interlagos/` reste ignoré par Git dans ce checkout. Les 121 fichiers de scène et les 7 fichiers physiques ont été publiés par un commit ciblé de `gh-pages` (`b7624fb07a453fdb60e9d08133f50ef9ae549722`), après l’intégration source `5ef4e263cf6952de0a2ec7656872f7c4c42ddbbc`. Pages a confirmé le statut `built`; l’index public sert le nouveau bundle et les ressources testées répondent HTTP 200.
Un pipeline spécifique de génération n’a pas été ajouté; la publication a été faite par fast-forward de `gh-pages`, sans remplacer les anciens répertoires `_2023_v2` ni les bundles non référencés.

## Comment le modèle a été lu

Les 100 matériaux du GLB s'appellent `rmbla.004_N` : leur nom ne dit rien. Chaque indice a donc été classé en regardant sa **texture**, la
**position réelle de ses triangles** (vue de dessus au z-buffer, coupes transversales de la piste, surfaces verticales par bande de distance à
la ligne centrale) et ses **statistiques** (aires, hauteurs, taille des triangles). Résultat, dans `interlagos_tables.py` :

- **asphalte** M90 (110 000 m², en 2 couches par endroits) + **surcouche de gomme** M13 (alpha ≤ 40 %, posée ~2 cm au-dessus : c'est elle qui donne l'emprise de la piste) ;
- **lignes** M94/M88 (rive), M91 (grille de départ), M87 ; **vibreurs** M53 aux couleurs du Brésil ; **zones de dégagement peintes** M92/M93/M89 ;
- **herbe** M85/M96, **sol photographique** M97 + terrain lointain M29, **gravier** M8, **eau** M57/M5 (lac) ;
- **murs** M68 (béton), M74, M83, M62 ; **grillages** M14/M16/M19/M2/M17/M15 ; **pneus** M72 ; **tribunes** M12 (toitures), M10 (tribunes temporaires), M18 (gradins avec sièges) ;
- bâtiments, favelas, arbres (M98/M99), éléments divers ; à écarter : M6 (plaque de remerciements du mod d'origine), M35 (logo publicitaire), M84 (10 350 triangles minuscules).

## Choix de conception (ce qui diffère de Sepang)

- **Sens de course antihoraire** (réel). Le convertisseur de Sepang suppose l'horaire : ici le sens est déduit puis **contrôlé** (le cap à la ligne doit être +Z, sinon la conversion s'arrête).
- **Ligne d'arrivée** = la fine ligne transversale 2,4 m devant l'avant de la grille peinte (M91) ; origine du monde du jeu = cet endroit (`surface.json.origin`).
- **Gomme relevée de 2 cm** (et le liseré M52) pour éviter le z-fighting avec l'asphalte dessous ; le même relevé est appliqué à la physique, donc la voiture roule sur ce qu'on voit.
- **Noir relevé** : les textures de lignes/grille (M91, M94, M88, M87) ont un fond d'un noir absolu (0) ; il est ramené à la valeur de l'asphalte voisin (les lignes blanches ne bougent pas).
- **Inscriptions de Silverstone effacées** de l'atlas des tribunes temporaires (M10 : « SILVERSTONE », chiffres, « BROOKLANDS »).
- **Voie des stands** : axe de la voie rapide suivi station par station dans le modèle (asphalte M90 hors piste), raccordé à la piste aux deux bouts (70 m / 45 m). La voie réelle est longue : entrée à s = 3903, **muret de s = 4283 à s = 271 (372 m ; officiel 387,1 m)**, sortie courbe qui contourne la S do Senna et rejoint la piste à s = 814 (chemin de 1 295 m). Zone à 80 km/h : de s = 4268 à s = 281 (≈ 332 m de chemin), calée sur le muret.
- **Barrières** : segments réels des murs/grillages/pneus (jamais sur la chaussée) + garde-fou continu (premier mur ou 36 m) là où le modèle n'a rien, **jamais en travers de la voie des stands** (testé : 0 intersection, ≥ 2,8 m de marge).
- **Public** : une personne assise tous les ~0,36 m² de marche des gradins M18, 80 % de remplissage, tournée vers la piste (6 676 personnes).
- **Scène** : 470 717 triangles en **11 tuiles de ~42 700 + base**, partition k-d équilibrée ; matériaux partagés entre tuiles (`extras.mid`), textures `tex/<hash>.webp` partagées (une seule copie GPU).
  Mémoire de textures ≈ 53 Mo si **toutes** les tuiles étaient chargées (le jeu n'en garde que les plus proches sur iPhone) : plafonds par classe, textures quasi unies réduites à 32 px.

## Valeurs mesurées (`meta.json`)

Longueur de ligne centrale **4 322,4 m** (officielle : 4 309 m, « centreline length » du document FIA 2022 ; écart +0,3 %) · dénivelé **42,4 m** (officiel ≈ 43 m) · Reta Oposta 609 m ·
largeurs 11–18 m lignes blanches comprises · virages reconnus par la courbure (S do Senna 118° G + 76° D, Curva do Sol, Descida do Lago, Mergulho, Junção, Subida dos Boxes…).

**Estimés** (pas de donnée officielle exploitable) : zones DRS `[[761, 1235], [3744, fin], [0, 167]]` (FIA : activation 30 m après T3 et T13, fin ~90 m avant T1) et fins de secteurs `[1431, 3300]`.

## Validation locale effectuée

- `interlagos.test.ts` (physique du jeu, pilote automatique) : trois tours valides (**1:07.358, 1:06.578, 1:06.554**), 0 sortie de piste, 0 choc ; 20 positions de grille stables ; voie des stands sans intersection avec une barrière (marge minimale mesurée : 2,82 m).
- Vérifications de cohérence des métadonnées et d'intégrité des assets : réussies. `npx tsc --noEmit`, `npx --yes tsx tests/career.test.ts` et build Vite avec `VITE_INTERLAGOS=1` : réussis (avertissement Vite existant sur `w11-look.js` sans `type="module"`).
- Le premier smoke test Playwright était bloqué par les ressources de base absentes (`./assets/w11_lh2020_high.glb`, `./assets/sky/sky.json`). Dans un assemblage complet de test, en utilisant les seuls assets Spa de Pages nécessaires au boot, le parcours Interlagos et le smoke test du sélecteur ont ensuite réussi : tour complet valide de 67,684 s, zéro erreur JavaScript, 16 manches actives et bascules entre Spa, Red Bull Ring, Silverstone, Monza, Nürburgring et Shanghai sans erreur.
- Pages public : `https://diallobaillo451-sketch.github.io/project-w11-mercedes-spa/`; l’index pointe vers `assets/index-fZchMf3o.js`, dont le SHA-256 public est identique au build local; les ressources Interlagos vérifiées répondent HTTP 200.

## Limites connues (honnêtement)

- **Pas testé sur un vrai iPhone** : la mémoire GPU et la fluidité réelles restent à mesurer.
- Les assets Spa utilisés pour compléter l’assemblage n’ont servi qu’au test temporaire; ils ne sont pas ajoutés à la source Interlagos. Le rendu n’a pas été vérifié sur un iPhone réel.
- Pas de LOD de tuiles, pas d'AO cuite, pas de KTX2 (repli WebP), pas de postes de commissaires.
- Le côté de la pole est à droite en réel ; le jeu place la pole à gauche (`d = −2,2`) sur tous les circuits, ce n'est pas modifié.
- Le modèle source (« failed import ») n'a des murs que sur une partie du tracé : ailleurs, le garde-fou invisible à ≤ 36 m protège.
- DRS et secteurs : estimations (voir plus haut).
