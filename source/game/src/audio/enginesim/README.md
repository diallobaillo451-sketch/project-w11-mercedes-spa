# Engine_Sim (copie adaptée)

Synthétiseur de moteur procédural (Web Audio + AudioWorklet), sans échantillon.
Auteur : YigitSalihEmecen — https://github.com/YigitSalihEmecen/Engine_Sim — licence MIT (déclarée dans package.json et README du dépôt d'origine).

Ancienne synthèse du V6 twin-turbo. La Ferrari 296 GT3 utilise désormais le régime et la suralimentation du jeu dans ../gtEngine.ts.

Adaptation faite ici (marquée « [adaptation jeu] » dans physics.js et engine-sim.js) :
- `setExternalWheelSpeed(rad/s)` : la vitesse des roues motrices vient de la physique du jeu ; le groupe motopropulseur
  (embrayage, boîte, jeu de transmission, moteur → régime, charge, passages de rapport) reste simulé par Engine_Sim.

Les autres fichiers sont ceux du dépôt d'origine, non modifiés.

Licence MIT — Copyright (c) YigitSalihEmecen. Permission est accordée, gratuitement, d'utiliser, copier, modifier, fusionner,
publier, distribuer et vendre des copies du logiciel, sous réserve d'inclure cet avis de copyright et de licence dans toutes les
copies ou parties substantielles. LE LOGICIEL EST FOURNI « TEL QUEL », SANS GARANTIE D'AUCUNE SORTE.
