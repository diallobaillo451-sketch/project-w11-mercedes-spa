/** Lot 8 B — physique par voiture 2020. Les écarts sont exprimés par rapport à la W11 (params.ts) et calibrés sur
 *  les qualifications de Spa 2020 (meilleur temps de l'équipe, Q1–Q3) et les vitesses officielles du week-end.
 *  Sources et raisonnement : docs/RESEARCH_CARS_2020.md. P = publié, E = estimation, C = calibré par simulation
 *  (tests/cars2020.test.ts : tour pilote automatique, ligne recalculée pour chaque voiture). */
import { W11 } from './params.ts'
import { rebuildGears } from './powertrain.ts'
import { GT3_PHYS, GT3_TYRE } from './gt3.ts'

export type PU = 'mercedes' | 'ferrari' | 'honda' | 'renault'
export interface CarPhys {
  id: string; team: string; pu: PU; chassis: string
  /** facteur sur la puissance du moteur thermique (rendement) — E, voir PU_POWER */
  ice: number
  ClA: number; CdA: number; aeroBalF: number
  massMin: number
  /** Spa 2020 : meilleur temps de qualification de l'équipe (s) et vitesse « speed trap » moyenne des 2 voitures (km/h) — P */
  spaQ: number; spaTrap: number; spaI1: number
}
/** puissance thermique relative 2020 (E, consensus presse : Mercedes réf. ; Honda ≈ −10 ch ; Renault ≈ −10 ch ;
 *  Ferrari ≈ −35 ch après l'accord confidentiel FIA / directives techniques de fin 2019 sur le débit carburant) */
export const PU_POWER: Record<PU, number> = { mercedes: 1.0, honda: 0.986, renault: 0.986, ferrari: 0.952 }
// Estimations de réponse transitoire, pas des données constructeur.
const SPOOL: Record<PU, number> = { mercedes: .115, honda: .12, renault: .13, ferrari: .125 }
const mk = (id: string, team: string, pu: PU, chassis: string, ClA: number, CdA: number, spaQ: number, spaTrap: number, spaI1: number, aeroBalF = 0.405, massMin = 746): CarPhys =>
  ({ id, team, pu, chassis, ice: PU_POWER[pu], ClA, CdA, aeroBalF, massMin, spaQ, spaTrap, spaI1 })
// ClA / CdA : valeurs C (calibrées) — voir le tableau de validation dans docs/RESEARCH_CARS_2020.md
export const CARS2020: Record<string, CarPhys> = {
  w11:         mk('w11', 'mercedes', 'mercedes', 'Mercedes-AMG F1 W11 EQ Performance', 6.0, 1.45, 101.252, 307.9, 329.8),
  redbull:     mk('redbull', 'redbull', 'honda', 'Red Bull RB16', 5.894, 1.45, 101.778, 308.5, 327.8, 0.41),
  renault:     mk('renault', 'renault', 'renault', 'Renault R.S.20', 5.291, 1.37, 102.061, 313.0, 333.6),
  mclaren:     mk('mclaren', 'mclaren', 'renault', 'McLaren MCL35', 5.462, 1.44, 102.438, 311.8, 326.6),
  racingpoint: mk('racingpoint', 'racingpoint', 'mercedes', 'Racing Point RP20', 5.038, 1.39, 102.491, 312.0, 335.2),
  alphatauri:  mk('alphatauri', 'alphatauri', 'honda', 'AlphaTauri AT01', 4.96, 1.38, 102.730, 312.0, 335.3),
  ferrari:     mk('ferrari', 'ferrari', 'ferrari', 'Ferrari SF1000', 5.277, 1.40, 102.996, 307.7, 331.0),
  williams:    mk('williams', 'williams', 'mercedes', 'Williams FW43 (modèle 3D : FW42 2019)', 4.658, 1.41, 103.468, 308.2, 332.6),
  alfaromeo:   mk('alfaromeo', 'alfaromeo', 'ferrari', 'Alfa Romeo C39', 4.901, 1.40, 103.743, 306.9, 331.6),
  haas:        mk('haas', 'haas', 'ferrari', 'Haas VF-20', 4.881, 1.41, 103.838, 305.5, 329.0),
}
const BASE = JSON.parse(JSON.stringify(W11)) as typeof W11
const BASE_ICE = W11.iceEff
let cur = 'w11', kind: 'f1' | 'gt' = 'f1'
export const currentCar = () => cur

/** Classe GT (voitures de course à moteur atmosphérique, voir gt3.ts) : registre à part, pour ne pas toucher aux calibrations F1 de CARS2020. */
export interface GtCar { id: string; name: string; chassis: string; sound: 'v6tt' }
export const GT_CARS: Record<string, GtCar> = {
  gt296: { id: 'gt296', name: 'Ferrari 296 GT3', chassis: 'Ferrari 296 GT3 · V6 3,0 L twin-turbo · propulsion', sound: 'v6tt' },
}
export const isGT = (id: string) => id in GT_CARS
/** type de bruit moteur d'une voiture (échantillons F1 par groupe propulseur, ou V6 twin-turbo de synthèse pour la GT) */
export const engineSound = (id: string): PU | 'v6tt' => GT_CARS[id]?.sound ?? CARS2020[id]?.pu ?? 'mercedes'

/** applique la voiture au modèle physique du joueur (W11 muté sur place : tout le code lit W11.* à l'exécution).
 *  Changer de classe (F1 ↔ GT) change aussi la géométrie, la boîte et les pneus : après cet appel, Vehicle.reconfigure()
 *  reconstruit la voiture déjà créée (le passage F1 → F1 ne touche que l'aéro / la masse / la puissance, comme avant). */
/** `keep` (0..1, IA seulement) : part des écarts de VOITURE réels (appui, traînée, puissance moteur) conservée par rapport à la W11 : 1 = voiture 2020 réelle */
export function applyCarPhysics(id: string, keep = 1) {
  const g = GT_CARS[id]
  if (g) {
    Object.assign(W11, { ...BASE, ...GT3_PHYS, tyre: W11.tyre, hasDAS: false })
    Object.assign(W11.tyre, BASE.tyre, GT3_TYRE) // le même objet « tyre » est muté sur place : tyre.ts le lit par référence
    rebuildGears()
    kind = 'gt'; cur = g.id
    return g
  }
  const c = CARS2020[id] ?? CARS2020.w11
  const wasGT = kind === 'gt'
  // En peloton les sept paramètres par châssis ci-dessous sont les seuls
  // à changer. La restauration du modèle complet est réservée au retour GT.
  if (wasGT) {
    Object.assign(W11.tyre, BASE.tyre)
    Object.assign(W11, { ...BASE, tyre: W11.tyre })
    rebuildGears(); kind = 'f1'
  }
  const w = CARS2020.w11, bl = (a: number, b: number) => b + (a - b) * keep
  W11.iceEff = BASE_ICE * bl(c.ice, w.ice)
  W11.spoolTime = bl(SPOOL[c.pu], SPOOL[w.pu])
  W11.hasDAS = c.id === 'w11'
  W11.ClA = bl(c.ClA, w.ClA); W11.CdA = bl(c.CdA, w.CdA); W11.aeroBalF = c.aeroBalF; W11.massMin = c.massMin
  cur = c.id
  return c
}
