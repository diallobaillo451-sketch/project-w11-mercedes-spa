/**
 * Classe GT3 — Ferrari 296 GT3 : voiture de course à moteur V6 120° twin-turbo en position centrale arrière (répartition ≈ 44/56),
 * propulsion, boîte séquentielle 6 rapports, ABS + antipatinage, pneus slicks 18", freins acier, aéro modérée (splitter, diffuseur,
 * aileron) sans effet de sol.
 *
 * Même modèle physique que la W11 (vehicle.ts) : seuls les paramètres changent. applyCarPhysics('gt296') les pose dans W11 (comme pour
 * les voitures F1 de cars2020.ts) et les retire en revenant à une F1. Plus de DRS, ERS ni DAS (mis à zéro / désactivés ici).
 *
 * Dimensions : M = mesurées sur le modèle 3D (public/cars/gt296.json, produit par tools/build_gt_car.mjs : empattement 2,660 m, voies
 * 1,694 / 1,687 m, rayons de roue 0,3389 / 0,3508 m = pneus GT3 680 / 710 mm). Le reste : P = publié (règlement SRO GT3), E = estimation
 * (aucune donnée constructeur publiée), puis calibré par simulation (tests/gt.test.ts : 0-100, freinage, g latéral, tour de Spa).
 */
import type { W11 as W11Type } from './params.ts'

type Params = typeof W11Type
export const GT3_PHYS: Partial<Params> = {
  isGT: true,
  massMin: 1260,           // P : poids minimal GT3 avec pilote (BoP, ≈ 1 250–1 320 kg selon la série), sans carburant
  fuelQuali: 20,           // E : ≈ 27 L
  frontMassMin: 0.445,     // E : 44,5 % sur l'essieu avant (moteur central arrière)
  cgHeight: 0.43,          // E
  wheelbase: 2.6603,       // M
  halfTrackF: 0.8471, halfTrackR: 0.8434, // M
  wheelRadiusF: 0.3389, wheelRadiusR: 0.3508, // M / P : 30/68-18 et 31/71-18 (680 / 710 mm)
  tyreWidthF: 0.30, tyreWidthR: 0.31, // P
  inertia: { roll: 480, yaw: 1800, pitch: 1750 }, // E (kg·m²) : masses concentrées au centre (moteur central)
  wheelInertiaF: 1.7, wheelInertiaR: 2.1,         // E (roue 18" + disque acier + demi-arbre)
  // Suspension : doubles triangles, ressorts coaxiaux (raideurs E, fréquences propres ≈ 3,0–3,3 Hz, amortissement ≈ 0,65)
  springF: 140_000, springR: 170_000, dampF: 8400, dampR: 10_000,
  arbF: 15_000, arbR: 32_000, bumpTravel: 0.045, bumpK: 900_000, droop: 0.060, damperKnee: 0.30, damperBlow: 0.2, // amortisseurs digressifs (E)
  rideF: 0.070, rideR: 0.085, rideRefF: 0.070, rideRefR: 0.085, // E : hauteurs statiques (splitter / fond arrière)
  // Aéro (E) : appui ≈ 940 kgf à 250 km/h, finesse ≈ 3,1 ; aucun effet de sol, aucun DRS
  ClA: 3.8, CdA: 1.05, aeroBalF: 0.40, drsCdA: 0, drsClA: 0, groundEffect: 0,
  // Moteur V6 3,0 L twin-turbo ≈ 410 kW (≈ 550 ch, plage GT3 sous BoP) : courbe de couple vilebrequin [tr/min, N·m] (E) ; suralimentation compensée
  engine: [[1000, 232], [1500, 305], [2000, 388], [2500, 460], [3000, 516], [3500, 553], [4000, 580], [5000, 600], [5500, 600], [6000, 590], [6500, 572], [7000, 543], [7500, 502], [8000, 451], [8300, 405]],
  rpmMax: 8300, rpmIdle: 1300, spoolTime: .205, // s, estimation à régime intermédiaire
  fuelFlowCap: 0.036, fuelEff: 0.34, airExp: 0.35, // 130 kg/h max ; consommation ≈ 2,5–3 kg/tour à Spa
  engineBrake0: 40, engineBrakeK: 0.009,
  // pas d'hybride
  mgukPower: 0, mgukTorque: 0, esDeployLap: 0, esHarvestLap: 0, esCapacity: 0, mguhPower: 0, dasTravel: 0,
  driveEff: 0.90, engineInertia: 0.25,
  // Boîte séquentielle 6 rapports (palettes) : vitesses à 7 500 tr/min (E)
  gearRefRpm: 7500, gearTopKmh: [92, 124, 158, 194, 238, 290],
  shiftCut: 0.05, downShiftTime: 0.07, upshiftRpm: 7700, downshiftRpm: 5000,
  clutchRpm0: 2200, clutchRpmK: 2000, // patinage d'embrayage au départ : ≈ 4 200 tr/min plein gaz (le régime suit ensuite les roues)
  downshiftBrake: 6800, downshiftLimit: 7900, manualDownLimit: 8400,
  // Freins acier ventilés (6 pistons AV) : couples par roue E ; fading au-delà de ≈ 780 °C
  brakeTorqueF: 3250, brakeTorqueR: 2250, brakeBias: 0.575,
  brakeHeatCap: 4200, brakeCool: 25, brakeOptLo: 200, brakeOptHi: 750, brakeFadeT: 780,
  steerLock: 0.5,          // E : braquage roue max (rad), limité selon la vitesse par l'aide
  steeringWheelRatio: 13,  // E : ≈ 2,1 tours de butée à butée
  toeF: -0.0010, toeR: 0.0015,
  // contact du fond (splitter AV, plancher, diffuseur, bas de caisse) et contour de collision, repère modèle
  underbody: [[0, 0.060, 0, -2.3], [0, 0.10, 0, 0], [0, 0.15, 0, 1.9], [-0.8, 0.09, 0, -0.2], [0.8, 0.09, 0, -0.2]],
  contour: [[0, -2.45, 1], [-0.85, -2.4, 5], [0.85, -2.4, 6], [-0.45, -2.45, 1], [0.45, -2.45, 1],
    [-1.0, -1.7, 10], [1.0, -1.7, 11], [-1.0, -1.0, 10], [1.0, -1.0, 11],
    [-0.95, -0.2, 7], [0.95, -0.2, 8], [-0.9, 0.7, 0], [0.9, 0.7, 0],
    [-1.0, 1.0, 12], [1.0, 1.0, 13], [-1.0, 1.65, 12], [1.0, 1.65, 13],
    [-0.8, 2.2, 2], [0.8, 2.2, 2], [0, 2.25, 2]],
  debrisZ: [-2.45, 2.15],
  coolRpmRef: 6600, waterHeat: 1.0, tcSlip: 1.10,
  // profil de vitesse de la ligne de course (calé sur le skidpad GT, tests/gt.test.ts)
  profileMuM: 1.538, profileMuA: 1.614,
}

/** Pneus slicks GT3 18" (E) : adhérence plus basse que le F1 mais moins sensible à la charge ; fenêtres plus froides. */
export const GT3_TYRE: Partial<Params['tyre']> = {
  mu0: 2.05, muX: 0.9, fz0: 3300, loadSens: 0.09, kPeak: 0.095, aPeak: 0.105, C: 1.45,
  relax: 0.30, heatGain: 0.06, coolBase: 2.6, coolSpeed: 0.11, heatCap: 1.0, frontHeat: 1.25,
  window: { C1: [88, 118], C2: [84, 114], C3: [80, 110], C4: [76, 106], C5: [72, 102], I: [50, 85], W: [40, 75] },
  gripC: { C1: 0.955, C2: 0.97, C3: 0.985, C4: 1.0, C5: 1.01, I: 1.0, W: 1.0 },
  wearC: { C1: 0.45, C2: 0.6, C3: 0.8, C4: 1.1, C5: 1.5, I: 1.3, W: 1.5 },
  grainC: { C1: 0.6, C2: 0.8, C3: 1.0, C4: 1.2, C5: 1.0, I: 1.5, W: 1.2 },
  blanketF: 75, blanketR: 75, pColdF: 24.0, pColdR: 23.0,
}
