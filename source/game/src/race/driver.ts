/** Pilote des voitures physiques. Lois de l'autopilote de calibrage (1:39,8 à Spa, sans bonus d'adhérence),
 *  plus l'écart latéral de course, la consigne de trafic / drapeaux, et la difficulté = fraction de la limite. */
import type { Vehicle, Controls } from '../physics/vehicle.ts'
import type { RaceSim, Racer } from './sim.ts'
import { W11 } from '../physics/params.ts'
import { gripUse, skillOf, LIMIT_PACE } from './tuning.ts'

export interface DriveCmd { vt: number; vtLook?: number; dT: number; cap?: number }
export type PhysEvent = 'spin' | 'stuck' | 'wreck'

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const fin = (x: number) => (Number.isFinite(x) ? x : 0)

export class AiDriver {
  event: PhysEvent | null = null
  yaw = 0
  private dev = 0
  private devInit = false
  private bScale = 1
  private gS = 1
  private spinT = 0
  private stuckT = 0

  reset() { this.event = null; this.yaw = 0; this.dev = 0; this.devInit = false; this.bScale = 1; this.gS = 1; this.spinT = 0; this.stuckT = 0 }

  control(sim: RaceSim, r: Racer, car: Vehicle, cmd: DriveCmd, dt: number): Controls {
    const L = sim.line, T = sim.track, N = L.N
    const v = Math.max(0, car.forwardSpeed())
    const i = car.trackIdx
    const skill = skillOf(sim.difficulty)
    const grip = gripUse(sim.difficulty)
    const pace = LIMIT_PACE * Math.sqrt(grip) * 0.992

    const goal = clamp(cmd.dT - L.e[i], -9, 9)
    if (!this.devInit) { this.dev = clamp(car.d - L.e[i], -9, 9); this.devInit = true }
    const rate = 1.0 + 0.03 * v
    this.dev += clamp((goal - this.dev) * Math.min(1, dt * 3.2), -rate * dt, rate * dt)

    const baseLook = 5 + v * 0.30
    let curveAhead = 0
    const samples = Math.max(1, Math.ceil(baseLook / 4))
    for (let q = 0; q <= samples; q++) {
      const k = (i + Math.round(q * baseLook / samples / L.ds)) % N
      curveAhead = Math.max(curveAhead, Math.abs(L.k[k]))
    }
    const look = Math.min(baseLook, 6 + 2.4 / Math.sqrt(Math.max(curveAhead, 0.002)))
    const j = (i + Math.round(look / L.ds)) % N
    // point de la ligne de course, décalé de l'écart de course le long de la normale piste
    const off = Math.abs(this.dev) < 0.04 && Math.abs(goal) < 0.04 ? 0 : clamp(this.dev, -(T.wlR[j] - 0.9) - L.e[j], (T.wrR[j] - 0.9) - L.e[j])
    const tx = (off === 0 ? L.x[j] : L.x[j] - T.tz[j] * off) - car.pos[0]
    const tz = (off === 0 ? L.z[j] : L.z[j] + T.tx[j] * off) - car.pos[2]
    const R = car.R
    const lx = tx * R[0] + tz * R[2], lz = tx * R[6] + tz * R[8]
    const alpha = Math.atan2(lx, -lz)
    const dist = Math.hypot(lx, lz)
    let delta = Math.atan(2 * W11.wheelbase * Math.sin(alpha) / Math.max(dist, 3))
    const lock = W11.steerLock
    const yawDes = -v * 2 * Math.sin(alpha) / Math.max(dist, 3)
    delta += (car.wb[1] - yawDes) * 0.04
    const vr = car.vel[0] * R[0] + car.vel[2] * R[2], vf = -(car.vel[0] * R[6] + car.vel[2] * R[8])
    if (v > 8) delta += Math.atan2(vr, Math.max(vf, 3)) * 0.9
    const fl = car.wheels[0], fr = car.wheels[1]
    const curDelta = (fl.steer + fr.steer) / 2, aF = (fl.alpha + fr.alpha) / 2
    const kin = curDelta + aF
    const aT = W11.tyre.aPeak * 1.1
    if (v > 12 && Math.sign(delta) === Math.sign(kin + Math.sign(delta) * aT)) {
      const dl = kin + Math.sign(delta) * aT
      if (Math.abs(delta) > Math.abs(dl)) delta = dl
    }
    const steer = clamp(delta / lock, -1, 1)

    const ia = (i + Math.round((v * 0.2 + 3) / L.ds)) % N
    const latErr = Math.abs(car.d - (L.e[i] + this.dev))
    this.gS += (Math.sqrt(Math.min(1.03, car.wetGrip)) * (car.wetGrip < 0.95 ? 0.93 : 1) - this.gS) * 0.01
    let vt = L.v[ia] * pace * this.gS
    // la simulation peut demander moins vite : trafic, drapeau, stand, difficulté déjà dans pace via la consigne
    const cmdV = Math.min(cmd.vtLook ?? cmd.vt, cmd.vt)
    if (cmdV > 1) vt = Math.min(vt, cmdV * 1.01)
    if (this.gS < 0.97) {
      const far = (i + Math.round((v * v / (2 * 9.81 * 2.2 * this.gS * this.gS) + 5) / L.ds)) % N
      vt = Math.min(vt, Math.sqrt(Math.max(0, (L.v[far] * pace * this.gS) ** 2 + 2 * 9.81 * 2.4 * this.gS * this.gS * Math.max(0, ((far - ia + N) % N) * L.ds))))
    }
    if (car.offTrack) vt = Math.min(vt, Math.max(16, Math.min(48, v * 0.9)))
    if (r.mode === 'spun' || r.err?.kind === 'launch') vt = 0

    const err = vt - v
    let throttle = 0, brake = 0
    if (r.mode === 'spun' || r.err?.kind === 'launch') brake = 1
    else if (err > 0.3) throttle = Math.min(1, 0.55 + err * 0.5)
    else if (err < -1.2) brake = Math.min(1, -err * 0.16)
    else throttle = 0.25 + err * 0.2

    const kF = Math.max(-fl.kappa, -fr.kappa)
    if (brake > 0 && kF > W11.tyre.kPeak * 0.85) this.bScale = Math.max(0.35, this.bScale - 0.01 * (kF / (W11.tyre.kPeak * 0.85)))
    else this.bScale = Math.min(1, this.bScale + 0.015)
    const lat = Math.min(1, Math.abs(aF) / W11.tyre.aPeak)
    brake *= this.bScale * Math.sqrt(Math.max(0.08, 1 - lat * lat * 0.9))
    const aR = (car.wheels[2].alpha + car.wheels[3].alpha) / 2
    const latR = Math.min(1, Math.abs(aR) / W11.tyre.aPeak)
    if (latErr > 1.2 && lat > 0.8) throttle = Math.min(throttle, Math.max(0.15, 0.6 - 0.08 * latErr))
    if (latR > 0.6) throttle *= Math.max(0.3, 1 - (latR - 0.6) * 1.5)
    if (r.mode === 'out' || r.mode === 'cool' || r.mode === 'in') throttle = Math.min(throttle, 0.6)
    // basse difficulté : un peu moins de gaz en sortie de virage
    if (skill < 0.95 && lat > 0.7) throttle *= 0.9 + 0.1 * skill

    const fx = -R[6], fz = -R[8], tcx = T.tx[i], tcz = T.tz[i]
    this.yaw = Math.atan2(tcx * fz - tcz * fx, tcx * fx + tcz * fz)
    const D = car.damage
    if (D.wheelOff.some(x => x) || D.suspension.some(x => x > 0.85) || D.floor > 0.8 || D.total > 0.92 || car.flipped > 0.8) this.event = 'wreck'
    else {
      this.spinT = Math.abs(this.yaw) > 1.9 && v < 45 ? this.spinT + dt : Math.max(0, this.spinT - dt)
      this.stuckT = v < 1.5 && vt > 10 && r.err?.kind !== 'launch' ? this.stuckT + dt : Math.max(0, this.stuckT - dt)
      if (this.spinT > 0.3) this.event = 'spin'
      else if (this.stuckT > 4) this.event = 'stuck'
    }
    const drs = !!(sim.inZone(r.s) && (sim.kind !== 'race' || (r.drs && sim.ctrl.drsGlobal())))
    return { throttle: fin(Math.max(0, throttle)), brake: fin(brake), steer: fin(steer), drs, noReverse: true }
  }
}
