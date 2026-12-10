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

## Reste à faire
- Yas : sortie des stands par le tunnel. Aujourd'hui `pitlane.json` rejoint la piste à s≈136 (avant le virage 1) alors que
  `tunnel.json` (déjà en physique) va de (48,131) à (284,−36), sous le virage 1, et ressort vers s≈500. Prolonger le chemin
  par les points du tunnel, `limitToS` ≈ 480, et vérifier IA + joueur (la sim IA voit s/d : le passage sous la piste à d≈0 doit être ignoré pour les contacts).
- Grille de Yas : revêtement plus lumineux (YAS_NIGHT_CLASS road k 0,38 / hi 1,9, kerb k 0,6 / hi 1,8 dans nightlight.ts) — à confirmer sur iPhone (pas de moucheture visible en capture).
- Bâtiments : fenêtres émissives (façades de Marina, hôtel W de Yas déjà en LED animée).
