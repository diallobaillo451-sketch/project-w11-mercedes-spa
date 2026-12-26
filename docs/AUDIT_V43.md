# Audit W11 V43 — premier lot

Référence 028191e sur cue/w11-v43-mobile-memory-20261212. Le build initial produit index-DYn-R8UP.js comme la version Pages examinée. Les chemins ci-dessous sont relatifs à source/game/src. Aucune publication Pages. Ce diagnostic couvre les chemins examinés et les données de surface, sans inspection visuelle exhaustive des modèles.

## Dix priorités par risque

| Rang | Système et fichier | Gravité | Problème et conséquence | Intervention et effet attendu | Difficulté |
|---|---|---|---|---|---|
|1|race/sim.ts, data.ts, render/tyreColor.ts|Critique|C5 absent de la conversion, accès possible à une gomme indéfinie. C1 mal classé.|Conversion partagée et tests des deux extrêmes. Évite une exception et aligne stratégie et couleur selon la convention du jeu.|Faible|
|2|track/surface.ts, main.ts|Élevée|Réponse HTTP invalide ou grille tronquée exploitable comme géométrie.|Validation avant construction pour isoler les erreurs de chargement.|Moyenne|
|3|render/renderer.ts, skydome.ts, planarWet.ts, grade.ts|Élevée|Des ressources GPU survivent à la scène. Risque de perte de contexte sur mobile.|Libération explicite des cibles et matériaux. Mesurer la mémoire après dix changements de piste.|Élevée|
|4|race/sim.ts|Élevée|Delta VSC dépendant de la cadence et voie des stands évaluée tardivement.|Transmettre le pas réel et actualiser la zone avant les règles. Filtre de qualification en temps continu.|Moyenne|
|5|race/hybrid.ts, tuning.ts|Élevée|Bonus de grip de 14 % et énergie renouvelée artificiellement. Duels biaisés.|Retrait du bonus, état ERS par pilote, carburant et mode course. Recalibrer le rythme sur plusieurs graines.|Élevée|
|6|track/surface.ts|Élevée|Copie temporaire proportionnelle à la grille au chargement.|Réutilisation du tampon et des offsets. Réduction du pic théorique, données vérifiées ci-dessous.|Moyenne|
|7|core/game.ts, quality/pacer.ts, main.ts|Élevée|Reliquat du pas physique et fréquence effective difficiles à contrôler.|Conserver la fraction de pas. Séparer cible et mesure, tester le repli de cadence.|Moyenne|
|8|render/asphalt.ts, detail.ts, groundRoles.ts|Moyenne|Rotation des détails et des normales incohérente, classification réutilisée entre pistes.|Réorienter les normales, distinguer peinture et dégagements, réinitialiser le cache. Vérifier en lumière rasante.|Moyenne|
|9|render/livery.ts, renderer.ts|Moyenne|Humidité incohérente après changement de LOD et éclairage après changement de piste.|Retirer les anciens matériaux du suivi, appliquer la pluie aux nouveaux, réévaluer le rendu du ciel et des tons.|Moyenne|
|10|audio/audio.ts|Moyenne|Une ancienne requête moteur peut finir après la nouvelle. Reprise audio en arrière-plan.|Annuler les requêtes obsolètes et contrôler la visibilité. Écoute iOS à faire.|Moyenne|

## Circuits et chargement

Inventaire des tuiles des manifestes. Le nombre de tuiles ne mesure ni les triangles ni les appels de rendu.

|Circuit|Tuiles|Circuit|Tuiles|
|---|---:|---|---:|
|Albert Park|15|Bahreïn|15|
|Barcelone|13|Hungaroring|15|
|Imola|19|Interlagos|12|
|Magny-Cours|15|Marina Bay|14|
|Montréal|11|Monza|15|
|Nürburgring|84|Red Bull Ring|14|
|Sepang|1|Shanghai|60|
|Silverstone|13|Spa|13|
|Yas Marina|17| | |

Pour chaque paire surface.json / surface.bin de Pages, construction des versions avant et après sous Node 24, puis comparaison binaire de H, T, wlR et wrR. Identité sur 17/17. Tampon temporaire évité de 4 × N × ND octets, soit 9,64 Mio à Spa et 13,54 Mio à Silverstone. Ce calcul ne mesure pas la mémoire totale. Profiler d’abord Sepang pour la granularité du chargement et Nürburgring et Shanghai pour les changements de tuiles.

## Mesures et limites

- Référence simulée W11 avant intervention, 0–100 km/h en 2,58 s, 0–200 en 4,61 s, pointe 328 km/h et 342 avec DRS, 300–80 en 74,1 m. Tour automatique de Spa 1 min 41,058 s, 375 pas hors piste. Aucune validation par télémétrie réelle.
- Sous Linux, npm run lint, npm run build et npm run test:unit réussis. Avertissement de découpage Vite sur BufferGeometryUtils déjà importé statiquement. Pour les essais avec ressources, monter la racine Pages en public dans une copie de travail de source/game.
- Node 24, node --test --test-concurrency=2 sur 26 fichiers, 25 réussites. Nouveaux contrôles dans pacer.test.ts et race_control.test.ts. Échec de surface.test.ts sur gravier à Spa, 150 à 79 km/h en 1,5 s, 1,34 g contre 1,30 maximum. Seuil et modèle conservés. Isoler frein moteur, récupération et résistance du gravier avant recalage.
- Safety Car sur 1 001 échantillons, 99,9 % sur piste et 99,9 % avec au moins trois roues au contact, maximum 201 km/h. Grille sur trois tours secs, difficulté 85, meilleur tour 107,412 s, 180 dépassements comptés, 24 arrêts, trois tête-à-queue, un blocage et un abandon. Vérifier le comptage des échanges de position et les fenêtres d’arrêt avant validation.
- Chromium logiciel sur la référence, conduite atteinte en environ 31,2 s puis expiration après la première image. Aucun comparatif visuel validé. Aucun chiffre de FPS Apple. Le panneau de performance distingue demande, cible, fréquence estimée, débit, minimum, 1 % bas, p95 et temps JS. Le temps JS exclut le travail asynchrone du GPU.
- Auto conserve les préréglages. 30, 60 et 120 sont des demandes. Le 120 nécessite 48 intervalles rAF consécutifs de 9 ms maximum, repli après 16 intervalles supérieurs à 11 ms. Tester la gigue et la chauffe sur appareil réel.

## Suite

1. Rejouer les mêmes graines avant et après, journaliser les arrêts par motif et les transitions entre IA distante et physique. La grille reste hybride. Le même solveur intégral pour tous et la conformité FIA 2020 restent à valider.
2. Sur iPhone et Mac, enregistrer cockpit et poursuite, grille, stands et pluie pendant 15 minutes par profil. Comparer p95, 1 % bas, appels, triangles et textures à résolution fixe, puis avec adaptation. Conserver WebGL tant que le bénéfice de WebGPU reste inconnu.
3. Comparer des captures fixes sec/pluie pour chaque circuit, inspecter UV, densité des textures et LOD des voitures. Prioriser grain et gomme en freinage, peinture usée et carbone sous lumière rasante. Aucun remplacement artistique global des ressources dans ce lot.
