# Rendu photoréaliste : ce que font les meilleurs jeux de course, et ce qu'on reprend sur iPhone 13

Note du 9 décembre 2026 (phase 10). Sources : la présentation SIGGRAPH 2025 de Polyphony Digital sur le tone mapping de GT7
(« Driving Toward Reality », code d'exemple publié sous licence MIT), l'analyse de Forza Motorsport par Digital Foundry,
la documentation de BeamNG (qui utilise le tone mapping GT7 depuis la 0.39), et deux conférences sur des jeux de course mobiles
(GDC 2023 « 90 fps réaliste sur mobile », le GameLook 2022 sur l'éclairage d'un jeu de course mobile).

## Ce que font les grands jeux

| Domaine | GT7 / Forza / F1 / ACC (console, PC) | Jeux mobiles (Real Racing 3, GRID mobile, jeux chinois récents) |
|---|---|---|
| Tone mapping | GT7 : courbe « GT » (pied + partie linéaire + épaule) par canal, mélangée à 60 % avec une version qui garde la teinte (espace ICtCp) → pas de feu stop rouge qui vire à l'orange, pas de ciel cyan. Forza, F1 : ACES ou proche | courbe filmique simple + LUT d'étalonnage |
| Exposition | GT7 : adaptation de l'œil (rapide 1-2 s + lente) ; « blanc papier » réglable | exposition fixe par circuit / heure |
| Éclairage indirect | Forza : GI « surfels » temps réel (+ RTGI sur PC) ; GT7, ACC : GI précalculée + sondes | lightmaps précalculées pour le décor, sondes SH pour la voiture |
| Occlusion ambiante | RTAO (Forza Series X), SSAO/GTAO | AO cuite dans les textures / sommets |
| Reflets | cubemaps le long de la piste + sonde temps réel sur la voiture, SSR sur piste mouillée, RT sur la carrosserie | sondes IBL placées le long de la piste (avec correction de parallaxe), sonde dynamique « moitié haute / moitié basse » une image sur deux |
| Anticrénelage | TAA / DLSS / FSR | MSAA ×4 + anticrénelage spéculaire (rugosité relevée selon la dérivée de la normale : plus de scintillement sur la carrosserie et les vibreurs) |
| Ombres | cascades haute résolution, ombres de contact | une carte d'ombre autour de la voiture + ombres cuites |
| Ciel | ciel physique + nuages volumétriques | dôme HDRI |
| Mémoire / LOD | streaming de textures, LOD agressifs | textures ASTC, LOD, tuiles chargées autour de la voiture, plafond mémoire strict |

## Où en est le jeu

Déjà en place : ACES + étalonnage léger, IBL du dôme HDRI, AO Cycles précalculée (sommets), GTAO en Ultra, MSAA ×4, une carte
d'ombre suivant la voiture, sonde de reflets sur la voiture (désactivée sous Safari), exposition « TV » automatique de jour,
textures ASTC (KTX2) sur iPhone, tuiles en flux, arbres 3D instanciés, sols par rôle (phase 10).

## Ce qu'on reprend, dans l'ordre (impact visible ÷ coût sur iPhone 13)

1. **Tone mapping GT7** (courbe GT + mélange qui garde la teinte), à la place d'ACES. Coût : quelques instructions par pixel,
   aucune texture. Gain : couleurs naturelles, hautes lumières douces, rouges et bleus qui ne virent plus. Version mobile :
   la partie ICtCp est remplacée par un équivalent en luminance (même idée, sans les 9 puissances du PQ).
2. **Anticrénelage spéculaire** (Kaplanyan / Tokuyoshi) sur asphalte, vibreurs, carrosserie : rugosité relevée selon la
   variation de la normale à l'écran. Coût : 2 dérivées par pixel. Gain : fin du scintillement des reflets à distance.
3. **Mémoire d'abord** (fait le 9 déc.) : une image plus belle ne sert à rien si Safari tue l'onglet. Copies CPU libérées,
   un seul transcodeur, plus de baisse automatique de résolution.
4. **Sondes de reflets fixes le long de la piste** (cubemaps précalculés dans Blender, 1 tous les ~300 m, 64 px, ASTC) pour la
   voiture sous Safari où la sonde temps réel est coupée : la carrosserie reflète les tribunes réelles au lieu du seul ciel.
5. **Adaptation de l'œil** façon GT7 (entrée / sortie de tunnel, sous-bois de Spa), en reprenant l'exposition « TV » existante.
6. Plus tard : lightmaps de GI cuites dans Blender par tuile (coût mémoire à mesurer), ombres de contact sous la voiture.

Chaque point passe par une planche avant / après et une mesure d'appels de rendu et de mémoire avant d'être activé par défaut.
