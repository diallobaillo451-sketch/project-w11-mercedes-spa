# Phase 14 — nuit Marina Bay / Yas Marina (branche phase14-night)

## Fait
- **Yas : 121 mâts de projecteurs** (`source/game/public/track_yas/floods.json`, généré par `python3 source/yas/yas_floods.py`) :
  un mât tous les 44 m en alternance gauche/droite derrière le premier mur, tourné vers la piste, aucun dans la voie des stands ni
  dans le tunnel. Même rendu que Marina (mât + portique + panneau LED en instances, halo additif, lumières réelles réaffectées).
  `circuit.ts` : `yas.optionalAssets.floods: true`.
- **Stands et grille éclairés** (`source/game/tools/night_zones.py`) : la voie des stands (pitlane.json), les murets et l'avant des
  garages reçoivent un plancher LED 5 700 K (±14 m, dégradé jusqu'à 30 m) ; grille de départ +18 %.
  Régénéré : `track_yas/lightmap.png`, `track_marina/lightmap.png` (même taille / même lightmap.json).
  Commande : `python3 tools/night_zones.py yas public/track_yas <ancienne lightmap.png>` (idem marina).
- **Plus de lumière qui saute à l'approche** (`src/render/night.ts`) : les lumières réelles (3 sur mobile, 6 sur PC) s'allument et
  s'éteignent en fondu et suivent la distance à la voiture ; les halos restent visibles de loin (points sans culling, taille plancher).
  Aucune lumière dynamique en plus : performance inchangée.

## Assets pour publier (gh-pages)
Fichiers suivis par git (le build `vite build` les copie dans dist/) :
- `public/track_yas/floods.json` (nouveau), `public/track_yas/lightmap.png`, `public/track_marina/lightmap.png` (modifiés).
Rien d'autre à copier : les tuiles `assets/marina/*` et `track_marina/{lamps,floods,pitlane,surface…}` déjà en ligne sont inchangées
(elles ne sont pas dans le dépôt : elles viennent de la copie gh-pages).

## Yas : sortie des stands par le tunnel (PAR DÉFAUT depuis a73e29d / suite)
- `track_yas/pitlane.json` = nouveau chemin (stands → tranchée → tunnel sous le virage 1 → voie le long du mur extérieur à d = 11 m
  jusqu'à s≈630 → piste à d = 3 m vers s≈700). Ancien chemin : `track_yas/pitlane_t1.json` (`?pittun=0`). Générateur : `source/yas/yas_pit_tunnel.py`.
- Voie relevée sur les barrières (vue de dessus : `w11-shots/phase14/nuit/apres/yas_tunnel_vue_dessus.png`) ; dégagement minimal 2,0 m
  (`node tests/_pit_clear.ts`, `node tests/yas_pit.ts` : 0 point non roulable, 2,01 m).
- `circuit.ts` : `yas.pit.limitToS` 109 → 505 (80 km/h jusqu'à la sortie du tunnel).
- Essais : `node tests/yas_pit_tunnel_drive.ts` (joueur, physique du jeu, 80 km/h : 0 contact, 0 impact, 0 dégât, fond du tunnel −4,5 m) ;
  `npx tsx tests/yas_pit_tunnel_ai.ts` (6 IA en course : toutes passent au fond du tunnel, 80 km/h tenus, retour en piste à s = 698).
- `race/sim.ts` : voitures IA des stands posées au fond du tunnel (hauteur du profil du tunnel). Les voitures des stands sont hors contacts (inchangé).

## Fenêtres éclairées (nightlight.ts)
- Matériaux de classe `building` (Marina 223, Yas) : grille d'étages procédurale dans le shader (faces verticales > 6 m, ~55 % allumées,
  3 teintes, étages éteints), moyenne de loin (pas de scintillement). Aucun asset ni lumière en plus. `?win=0` (désactive), `?win=1.5` (intensité).

## Reste à faire
- Hôtel W de Yas : résille LED déjà animée ; ses fenêtres de chambres (classe `ledshow`) ne reçoivent pas la grille.
- Capture dans le tunnel lui-même (la caméra de poursuite ne s'y place pas : placeAt pose la voiture sur la piste au-dessus).
- Mesure sur iPhone.
