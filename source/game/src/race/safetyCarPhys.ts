/** Safety car en vraie physique : un corps rigide Vehicle (même modèle que le joueur : suspension, 4 pneus Pacejka qui
 *  lisent la surface réelle de la piste, vibreurs, dévers, compressions d'Eau Rouge) piloté par le même pilote IA que les
 *  voitures hybrides (AiDriver) vers la consigne de la direction de course (vitesse SC, trajectoire de course).
 *  Les roues du modèle 3D tournent, braquent et débattent d'après la physique ; la caisse prend roulis, tangage et cap réels.
 *  Repli sûr : si le corps rigide part en vrac (NaN, tête-à-queue, sortie de piste), il est replacé sur la trajectoire. */
import type { RaceSim, Racer } from './sim.ts'
import { Vehicle } from '../physics/vehicle.ts'
import { applyCarPhysics, currentCar } from '../physics/cars2020.ts'
import { AiDriver } from './driver.ts'

const SUB = 1 / 240
export class SafetyCarPhys {
  v: Vehicle
  private drv = new AiDriver()
  /** « pilote » minimal attendu par AiDriver */
  private r = { mode: 'race', sk: { craft: 1 }, err: null, drs: false, s: 0 } as unknown as Racer
  live = false
  /** angle de braquage appliqué (rad, pour les roues avant du modèle) et rotation cumulée des roues */
  steer = 0; spin = 0
  constructor(sim: RaceSim) {
    this.v = new Vehicle(sim.track)
    this.v.damageMode = 'off'
    this.v.consumeFuel = false
    this.v.setup.stability = 1; this.v.setup.tc = 2; this.v.setup.abs = true
    this.v.wearMul = 0
    this.v.env = sim.vehicle?.env ?? null
  }
  place(sim: RaceSim, s: number, d: number, speed: number) {
    const L = sim.line, T = sim.track, N = L.N, i = sim.idxOf(s), a = (i + 4) % N, b = (i - 4 + N) % N
    const lx = L.x[a] - L.x[b], lz = L.z[a] - L.z[b]
    const yaw = speed > 5 ? Math.atan2(T.tx[i] * lz - T.tz[i] * lx, T.tx[i] * lx + T.tz[i] * lz) : 0
    this.v.repair(); this.v.placeAt(s, d, Math.max(0, speed), yaw)
    const water = sim.wetness()
    if (water > .3) this.v.fitTyres(water > .75 ? 'W' : 'I', 60, 60)
    else this.v.fitTyres('C3', 85, 85)
    this.drv.reset(); this.live = true
  }
  /** un pas de simulation vers (vt, dT) ; renvoie false si le corps rigide a dû être abandonné */
  step(sim: RaceSim, vt: number, dT: number, dt: number, vtLook = vt): boolean {
    const v = this.v, prev = currentCar()
    applyCarPhysics('w11')
    this.r.s = v.s
    const ctl = this.drv.control(sim, this.r, v, { vt, vtLook, dT }, dt)
    const n = Math.max(1, Math.min(8, Math.round(dt / SUB))), h = dt / n
    for (let k = 0; k < n; k++) v.step(h, ctl)
    applyCarPhysics(prev)
    this.steer += (ctl.steer * 0.35 - this.steer) * Math.min(1, dt * 12)
    this.spin -= Math.max(0, v.forwardSpeed()) / 0.34 * dt
    const ok = Number.isFinite(v.s) && Number.isFinite(v.pos[0]) && Number.isFinite(v.vel[0]) && !this.drv.event
      && Math.abs(v.d) < Math.max(sim.track.wlR[v.trackIdx], sim.track.wrR[v.trackIdx]) + 4
    if (!ok) this.live = false
    return ok
  }
}
