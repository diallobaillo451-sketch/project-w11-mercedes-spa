/** Régime et accélérateur des IA pour le son (phase 6). Voitures en physique complète : valeurs réelles écrites par
 *  hybrid.ts (r.rpm, r.thr, r.gear). Voitures encore en modèle 1D (aux stands, juste promues, très loin) : boîte 8 rapports
 *  émulée (montée à upshiftRpm, descente à downshiftRpm, comme la boîte auto de la physique) et accélérateur déduit de
 *  l'accélération longitudinale. */
import type { Racer } from './sim.ts'
import { GEAR_RATIOS } from '../physics/powertrain.ts'
import { W11 } from '../physics/params.ts'

const st = new WeakMap<Racer, { v: number; g: number; thr: number }>()
export function aiEngineState(r: Racer, dt: number, physical: boolean): { rpm: number; thr: number } {
  if (physical && r.rpm != null) return { rpm: r.rpm, thr: r.thr ?? 0.5 }
  let s = st.get(r); if (!s) { s = { v: r.v, g: 1, thr: 0.5 }; st.set(r, s) }
  const R = W11.wheelRadiusR, k = 60 / (2 * Math.PI)
  const rpmAt = (g: number) => Math.max(W11.rpmIdle, r.v / R * GEAR_RATIOS[g - 1] * k)
  const n = GEAR_RATIOS.length
  s.g = Math.max(1, Math.min(n, s.g))
  while (s.g < n && rpmAt(s.g) > W11.upshiftRpm) s.g++
  while (s.g > 1 && rpmAt(s.g) < W11.downshiftRpm - 600) s.g--
  const a = (r.v - s.v) / Math.max(1e-3, dt); s.v = r.v
  const thrT = r.v < 1 ? 0.1 : a > 0.6 ? 1 : a < -2.5 ? 0 : 0.55
  s.thr += (thrT - s.thr) * Math.min(1, dt * 8)
  r.gear = s.g
  return { rpm: Math.min(W11.rpmMax, rpmAt(s.g)), thr: s.thr }
}
