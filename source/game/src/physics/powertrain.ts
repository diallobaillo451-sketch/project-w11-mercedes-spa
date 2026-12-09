import { W11 } from './params.ts'
export type EngineMode = 'quali' | 'race' | 'save'
export type ErsMode = 'hotlap' | 'balanced' | 'charge' | 'overtake'
export const ENGINE_MODE_F: Record<EngineMode, number> = { quali: 1.0, race: 0.975, save: 0.93 } // E
/** Rapports de transmission globaux (moteur → roue) déduits des vitesses cibles à gearRefRpm (12 500 tr/min en F1).
 *  Le tableau est modifié sur place : tous les modules qui l'importent voient la boîte de la voiture courante. */
export const GEAR_RATIOS: number[] = []
export let REVERSE_RATIO = 0
/** (Re)calcule la boîte depuis W11 : à l'import et à chaque changement de classe de voiture (applyCarPhysics). */
export function rebuildGears() {
  const R = W11.wheelRadiusR, ref = W11.gearRefRpm
  GEAR_RATIOS.length = 0
  for (const k of W11.gearTopKmh) GEAR_RATIOS.push((ref * 2 * Math.PI / 60) / (k / 3.6 / R))
  REVERSE_RATIO = GEAR_RATIOS[0] * 1.1
}
rebuildGears()

/** Débit carburant max réglementaire (kg/h) — FIA TR 2020 art. 5.1.4. */
export function fuelFlowMax(rpm: number): number { return rpm >= 10500 ? W11.fuelFlowMax : Math.max(0, 0.009 * rpm + 5.5) }
/** Rendement (E) : baisse à bas et très haut régime (frottements). */
export function iceEfficiency(rpm: number): number {
  let e = W11.iceEff
  if (rpm < 7000) e *= 0.82 + 0.18 * Math.max(0, (rpm - 4000) / 3000)
  if (rpm > 12300) { const x = (rpm - 12300) / 2700; e *= 1 - 0.16 * x * x }
  return e
}
/** Couple vilebrequin (N·m) d'un moteur atmosphérique : interpolation linéaire de la courbe W11.engine (GT). */
export function engineTorqueAt(rpm: number): number {
  const c = W11.engine!
  if (rpm <= c[0][0]) return c[0][1] * Math.max(0, rpm) / c[0][0]
  for (let i = 1; i < c.length; i++) if (rpm <= c[i][0]) { const a = c[i - 1], b = c[i]; return a[1] + (b[1] - a[1]) * (rpm - a[0]) / (b[0] - a[0]) }
  return c[c.length - 1][1]
}
/** Puissance du moteur (W) à un régime et une ouverture donnés : V6 hybride F1 (débit carburant FIA) ou courbe de couple GT. */
export function icePower(rpm: number, throttle: number, mode: EngineMode): number {
  if (W11.engine) return engineTorqueAt(rpm) * (rpm * 2 * Math.PI / 60) * throttleMap(throttle) * ENGINE_MODE_F[mode]
  const flow = fuelFlowMax(rpm) * throttleMap(throttle) / 3600
  return flow * W11.fuelLHV * iceEfficiency(rpm) * ENGINE_MODE_F[mode]
}
export function throttleMap(t: number): number { return t <= 0 ? 0 : Math.pow(t, 1.25) }
export function engineBrakeTorque(rpm: number): number { return -(W11.engineBrake0 + rpm * W11.engineBrakeK) } // E, N·m vilebrequin
/** Puissance disponible aux roues pour le profil de vitesse de la ligne de course (W) à la vitesse va (m/s) :
 *  F1 = formule calée (régime 9000 + 40·v, + MGU-K) ; GT = meilleur rapport de la boîte, sans hybride. */
export function profilePower(va: number): number {
  if (!W11.engine) return icePower(Math.min(12000, 9000 + va * 40), 1, 'quali') + W11.mgukPower * 0.9
  let best = 0
  for (const gr of GEAR_RATIOS) {
    const rpm = va / W11.wheelRadiusR * gr * 60 / (2 * Math.PI)
    if (rpm > W11.rpmMax) continue
    best = Math.max(best, icePower(Math.max(rpm, W11.rpmIdle), 1, 'quali'))
  }
  return best
}

export class ERS {
  soc = 3.2e6            // J dans la batterie (fenêtre 4 MJ)
  deployedLap = 0        // J batterie → MGU-K ce tour (≤ 4 MJ)
  harvestedLap = 0       // J MGU-K → batterie ce tour (≤ 2 MJ)
  hToK = 0               // J MGU-H → MGU-K direct (illimité)
  mode: ErsMode = 'hotlap'
  kPower = 0             // W courant (+ déploiement, − récupération)
  hPower = 0
  /** Bilan du dernier tour complet (le compteur « ce tour » est remis à zéro à la ligne). */
  last = { deployed: 0, harvested: 0, hToK: 0 }
  newLap() { this.last = { deployed: this.deployedLap, harvested: this.harvestedLap, hToK: this.hToK }; this.deployedLap = 0; this.harvestedLap = 0; this.hToK = 0 }
  /** Déploiement demandé (W) sur l'arbre selon pédale et mode. */
  deploy(throttle: number, rpm: number, speed: number, dt: number): number {
    const hAvail = (throttle > 0.85 && rpm > 9000) ? W11.mguhPower * Math.min(1, (rpm - 9000) / 2500) * (this.mode === 'charge' ? 1 : 1) : 0
    this.hPower = hAvail
    let want = 0
    if (throttle > 0.9) {
      if (this.mode === 'hotlap' || this.mode === 'overtake') want = W11.mgukPower
      else if (this.mode === 'balanced') want = speed < 80 ? W11.mgukPower : W11.mgukPower * 0.35
    } else if (throttle > 0.6 && this.mode !== 'charge') want = W11.mgukPower * (throttle - 0.6) / 0.3 * 0.5
    const fromH = Math.min(want, hAvail)
    let fromES = want - fromH
    const esLeft = Math.min(this.soc, W11.esDeployLap - this.deployedLap)
    fromES = Math.max(0, Math.min(fromES, esLeft / dt))
    // surplus H → batterie
    const hSurplus = hAvail - fromH
    if (hSurplus > 0) this.soc = Math.min(W11.esCapacity, this.soc + hSurplus * dt * 0.95)
    this.soc -= fromES * dt; this.deployedLap += fromES * dt; this.hToK += fromH * dt
    this.kPower = fromH + fromES
    return this.kPower
  }
  /** Récupération au freinage / lever (W), renvoie la puissance réellement absorbée. */
  harvest(wantW: number, dt: number): number {
    const room = Math.min(W11.esCapacity - this.soc, W11.esHarvestLap - this.harvestedLap)
    const p = Math.max(0, Math.min(wantW, W11.mgukPower, room / dt))
    this.soc += p * dt * 0.92; this.harvestedLap += p * dt; this.kPower = -p
    return p
  }
}
