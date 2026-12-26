/** Physique complète des IA : tout le plateau (19 IA) tourne le même modèle Vehicle que le joueur, avec la physique de
 *  LEUR équipe. Niveau de détail : les FINE voitures les plus proches de la voiture suivie intègrent à 240 Hz, les autres à
 *  120 Hz (même modèle, pas plus long). Les voitures aux stands / sur la grille / arrêtées restent en 1D.
 *  sim.hybridMax borne le nombre actif (19 par défaut ; réduit par le pilote d'adaptation si l'iPhone sature).
 *  Hystérésis : une voiture déjà promue le reste tant qu'elle est dans les 6 plus proches.
 *  Intégration à 240 Hz (sous-pas), comme le joueur. Le W11 global est restauré après chaque voiture.
 *  Conduite et détection d'incidents : driver.ts (AiDriver). À la promotion la voiture reçoit sa gomme et sa température
 *  (modèle 1D), le cap de la ligne de course, des pièces neuves puis ses dégâts, une batterie pleine ; l'ERS repart à zéro à chaque tour. */
import type { RaceSim, Racer } from './sim.ts'
import { ERS } from '../physics/powertrain.ts'
import { Vehicle } from '../physics/vehicle.ts'
import { applyCarPhysics, currentCar } from '../physics/cars2020.ts'
import { W11, type Compound } from '../physics/params.ts'
import { AiDriver, type DriveCmd } from './driver.ts'
import { AI_TEAM_SPREAD } from './tuning.ts'
import { TYRE } from './data.ts'
import { effTemp, type TyreState } from '../physics/tyre.ts'
export type { DriveCmd } from './driver.ts'

const MAX = 19 // emplacements alloués : tout le plateau ; sim.hybridMax borne le nombre réellement actif
const SUB = 1 / 240, SUB_FAR = 1 / 120, FINE = 4
/** gomme du modèle 1D → composé Pirelli du modèle physique */
export const COMP: Record<string, Compound> = { S: 'C4', M: 'C3', H: 'C2', I: 'I', W: 'W' }

interface Slot { v: Vehicle; r: Racer | null; d: AiDriver; acc: number; far: boolean }

export class HybridBank {
  private slots: Slot[] = []
  // The key changes on a pit stop, even if the new set has the same compound.
  private sets = new WeakMap<Racer['tyre'], {compound:Compound; tyres:TyreState[]; wear:number; temp:number}>()
  private thermal = new WeakMap<Racer, {
    brakes: number[]; water: number; oil: number; clutch: number; diff: number
  }>()
  private batteries = new WeakMap<Racer, { ers: ERS; lap: number }>()
  constructor(sim: RaceSim) {
    for (let i = 0; i < MAX; i++) {
      const v = new Vehicle(sim.track)
      v.damageMode = 'real'
      v.env = sim.vehicle?.env ?? null
      this.slots.push({ v, r: null, d: new AiDriver(), acc: 0, far: false })
    }
  }
  active(r: Racer) { return this.slots.some(s => s.r === r) }
  /** corps rigide d'une IA en physique complète (null si elle est en 1D) : contacts, impulsions */
  vehicleOf(r: Racer): Vehicle | null { for (const s of this.slots) if (s.r === r) return s.v; return null }
  /** choisit 2 devant + 2 derrière, en gardant celles qui sont encore dans le top 6 */
  pick(sim: RaceSim, near: Set<number>) {
    const pl = sim.player
    // mode TV / spectateur : la physique complète se recentre sur la voiture regardée (le joueur est alors arrêté ou hors course)
    const p = sim.focus && sim.focus !== pl ? sim.focus : pl
    const cap = Math.max(1, Math.min(MAX, Math.round(sim.hybridMax))), half = Math.ceil(cap / 2)
    const pool = sim.cars.filter(o => o !== pl && sim.onTrack(o) && o.mode !== 'pit' && o.mode !== 'grid' && o.mode !== 'garage' && o.mode !== 'dnf' && o.mode !== 'redq' && o.mode !== 'spun')
    const gap = (o: Racer) => sim.road(p.s, o.s)
    const ahead = pool.filter(o => gap(o) >= 0).sort((a, b) => gap(a) - gap(b))
    const behind = pool.filter(o => gap(o) < 0).sort((a, b) => gap(b) - gap(a))
    const ideal: Racer[] = [...ahead.slice(0, half), ...behind.slice(0, cap - half)]
    for (const o of [...ahead.slice(half), ...behind.slice(cap - half)]) { if (ideal.length >= cap) break; ideal.push(o) }
    const ranked = pool.slice().sort((a, b) => Math.abs(gap(a)) - Math.abs(gap(b)))
    const keep: Racer[] = []
    for (const id of near) {
      const r = sim.cars[id]
      if (!r) continue
      const rank = ranked.indexOf(r)
      if (rank >= 0 && rank < cap + 2) keep.push(r)
    }
    const next: Racer[] = []
    for (const r of keep) { if (next.length < cap) next.push(r) }
    for (const r of ideal) { if (next.length >= cap) break; if (!next.includes(r)) next.push(r) }
    near.clear()
    for (const r of next) near.add(r.i)
    const want = new Set(next)
    for (const s of this.slots) if (s.r && !want.has(s.r)) { this.release(sim, s) }
    for (const r of next) {
      if (this.slots.some(x => x.r === r)) continue
      const s = this.slots.find(x => !x.r)
      if (s) this.assign(sim, s, r)
    }
  }
  /** retour au modèle 1D : la dérive latérale reprend le cap réel de la voiture (la voiture 1D se dessine « tangente + dérive ») → pas de saut de cap visible */
  private release(sim: RaceSim, s: Slot) {
    const r = s.r; if (!r) return
    const c = sim.track.centre(r.s), R = s.v.R, hx = -R[6], hz = -R[8], n = Math.hypot(hx, hz)
    if (n > 1e-6 && r.v > 3) { const a = Math.atan2((hx * -c.tz + hz * c.tx) / n, (hx * c.tx + hz * c.tz) / n); if (Number.isFinite(a) && Math.abs(a) < 0.5) r.lat = r.v * Math.tan(a) }
    const v = s.v
    this.thermal.set(r, { brakes: v.wheels.map(w => w.brakeT), water: v.waterT,
      oil: v.oilT, clutch: v.mechanics.clutchT, diff: v.mechanics.diffT })
    r.q = null; s.r = null
  }
  /** une IA passe en physique : gomme + température du modèle 1D, pièces neuves puis dégâts du modèle 1D, cap de la ligne de course, batterie pleine */
  private assign(sim: RaceSim, s: Slot, r: Racer) {
    const v = s.v
    s.r = r
    v.env = sim.vehicle?.env ?? v.env
    v.setup.engineMode = sim.kind === 'race' ? 'race' : 'quali'
    const comp = COMP[r.tyre.c] ?? 'C3'
    const previous = this.sets.get(r.tyre)
    const wear = sim.wearOf(r)
    v.fitTyres(comp)
    v.wearMul = sim.wearScale
    const heat = this.thermal.get(r)
    v.consumeFuel = sim.kind === 'race'
    v.waterT = heat?.water ?? 95
    v.oilT = heat?.oil ?? 105
    v.heatDerate = Math.max(0, Math.min(1, (v.waterT - 125) / 10))
    v.mechanics.clutchT = heat?.clutch ?? 85
    v.mechanics.diffT = heat?.diff ?? 85
    for (let i=0;i<4;i++) {
      const w = v.wheels[i]
      w.brakeT = heat?.brakes[i] ?? (w.front ? 420 : 380)
      if (previous?.compound === comp && wear >= previous.wear - .0001) {
        const tyre = w.tyre = previous.tyres[i]
        if (wear > previous.wear + 1e-9) tyre.wear += wear-previous.wear
        const change = 40*(r.tyre.temp-previous.temp)
        tyre.core = Math.min(170,Math.max(5,tyre.core+change))
        tyre.temp = Math.min(190,Math.max(5,tyre.temp+change))
      } else {
        w.tyre.wear = wear
        if (wear > 0) w.tyre.temp = w.tyre.core = W11.tyre.window[comp][0]+40*(r.tyre.temp-1)
      }
    }
    this.sets.set(r.tyre,{compound:comp,tyres:v.wheels.map(w=>w.tyre),wear,temp:r.tyre.temp})
    v.repair()
    v.damage.frontWing = r.dmg.fw; v.damage.rearWing = r.dmg.rw; v.damage.floor = r.dmg.floor
    // cap : direction de la ligne de course (pas de coup de volant à l'apparition)
    const L = sim.line, T = sim.track, N = L.N, i = r.idx, a = (i + 4) % N, b = (i - 4 + N) % N
    const lx = L.x[a] - L.x[b], lz = L.z[a] - L.z[b]
    // cap affiché en 1D (tangente + dérive) : promotion sans saut visible ; dérive extrême → direction de la ligne.
    const yaw1D = Math.atan2(r.lat, Math.max(3, r.v)), yaw = r.v > 5 ? (Math.abs(r.lat) < r.v * 0.4 ? yaw1D : Math.atan2(T.tx[i] * lz - T.tz[i] * lx, T.tx[i] * lx + T.tz[i] * lz)) : 0
    v.placeAt(r.s, r.d, Math.max(0, r.v), yaw)
    v.fuel = sim.kind === 'race' ? r.fuel : W11.fuelQuali
    let battery = this.batteries.get(r)
    if (!battery) {
      battery = { ers: new ERS(), lap: r.laps }
      this.batteries.set(r, battery)
    }
    v.ers = battery.ers
    if (battery.lap !== r.laps) v.ers.newLap()
    battery.lap = r.laps
    v.ers.mode = sim.kind === 'race' ? 'balanced' : 'hotlap'
    s.d.reset(); s.acc = 0
  }
  step(sim: RaceSim, dt: number) {
    const prev = currentCar()
    // niveau de détail : rang de distance à la voiture suivie (joueur, ou voiture regardée en TV)
    const foc = sim.focus && sim.focus !== sim.player ? sim.focus : sim.player
    const act = this.slots.filter(x => x.r).sort((a, b) => Math.abs(sim.road(foc.s, a.r!.s)) - Math.abs(sim.road(foc.s, b.r!.s)))
    const fine = Number(((globalThis as any).process?.env ?? {}).FINE ?? FINE)   // FINE=19 (Node) : tout à 240 Hz pour comparer
    act.forEach((x, k) => { x.far = k >= fine && Math.abs(sim.road(foc.s, x.r!.s)) > 60 })
    try {
    for (const s of this.slots) {
      const r = s.r
      if (!r) continue
      if (!sim.near.has(r.i) || !sim.onTrack(r)) { this.release(sim, s); continue }
      const v = s.v
      if (sim.kind === 'race') v.fuel = r.fuel
      v.damage.frontWing = Math.max(v.damage.frontWing, r.dmg.fw)
      v.damage.rearWing = Math.max(v.damage.rearWing, r.dmg.rw)
      v.damage.floor = Math.max(v.damage.floor, r.dmg.floor)
      v.drsAvailable = !!(r.drs && sim.inZone(r.s))
      const set = this.sets.get(r.tyre)
      if (!set || set.compound !== COMP[r.tyre.c]) {
        v.fitTyres(COMP[r.tyre.c])
        this.sets.set(r.tyre,{compound:v.setup.compound,tyres:v.wheels.map(w=>w.tyre),wear:0,temp:r.tyre.temp})
      }
      if (r.tyre.punct && !v.wheels.some(w=>w.tyre.puncture>0)) v.wheels[0].tyre.puncture = .02
      if (r.tyre.flat > v.wheels[0].tyre.flatSpot && !v.wheels.some(w=>w.tyre.flatSpot>=r.tyre.flat)) v.wheels[0].tyre.flatSpot = r.tyre.flat
      v.lead = sim.wakeSource(r)
      const cmd = sim.cmd.get(r.i) ?? { vt: r.v, dT: r.d }
      applyCarPhysics(r.car, AI_TEAM_SPREAD)
      const ctl = s.d.control(sim, r, v, cmd, dt)
      const hs = s.far ? SUB_FAR : SUB
      s.acc = Math.min(s.acc + dt, 8 * hs)
      while (s.acc >= hs * 0.999) { v.step(hs, ctl); s.acc -= hs }
      // physique en vrac (NaN) : voiture détruite plutôt que de contaminer la simulation
      if (!Number.isFinite(v.s) || !Number.isFinite(v.d) || !Number.isFinite(v.pos[0]) || !Number.isFinite(v.pos[2]) || !Number.isFinite(v.vel[0])) { sim.physIncident(r, 'wreck', 0); r.q = null; s.r = null; continue }
      this.readTyres(sim,v,r)
      const prevS = r.s
      r.s = v.s; r.d = v.d; r.v = Math.max(0, v.forwardSpeed()); r.idx = v.trackIdx
      r.dist += sim.road(prevS, r.s); r.lastS = r.s
      r.wx = v.pos[0]; r.wy = v.pos[1]; r.wz = v.pos[2]
      r.hx = -v.R[6]; r.hz = -v.R[8]
      r.nx = v.R[3]; r.ny = v.R[4]; r.nz = v.R[5]
      if (r.q) { r.q[0] = v.q[0]; r.q[1] = v.q[1]; r.q[2] = v.q[2]; r.q[3] = v.q[3] } else r.q = [v.q[0], v.q[1], v.q[2], v.q[3]]
      r.steer = ctl.steer; r.rpm = v.rpm; r.thr = ctl.throttle; r.gear = v.gear
      r.steerRad = (v.wheels[0].steer + v.wheels[1].steer) / 2 // angle des roues avant (+ = droite), pincement inclus
      r.dmg.fw = v.damage.frontWing; r.dmg.rw = v.damage.rearWing; r.dmg.floor = v.damage.floor
      if (v.debris.length) { sim.debrisOut.push(...v.debris.splice(0)); if (sim.debrisOut.length > 24) sim.debrisOut.splice(0, sim.debrisOut.length - 24) }
      if (sim.kind === 'race') r.fuel = v.fuel
      const battery = this.batteries.get(r)!
      if (battery.lap !== r.laps) { v.ers.newLap(); battery.lap = r.laps }
      // tête-à-queue, immobilisée, épave : retour au modèle 1D avec incident (drapeaux jaunes, SC, abandon)
      if (s.d.event) { this.release(sim, s); sim.physIncident(r, s.d.event, s.d.yaw) }
    }
    } finally { applyCarPhysics(prev) }
  }
  private readTyres(sim:RaceSim,v:Vehicle,r:Racer) {
    const set = this.sets.get(r.tyre)!
    let wear = 0, temp = 0, flat = 0
    for (const w of v.wheels) {
      wear = Math.max(wear,w.tyre.wear)
      flat = Math.max(flat,w.tyre.flatSpot)
      temp += .25*effTemp(w.tyre)
      if (w.tyre.puncture > 0) r.tyre.punct = 1
    }
    r.tyre.flat = flat
    set.wear = wear
    set.temp = r.tyre.temp = 1+(temp-W11.tyre.window[set.compound][0])/40
    r.tyre.age = wear * TYRE[r.tyre.c].cliff / (.66 * sim.wearScale)
  }
  /** la séparation 1D a poussé la voiture : on décale le corps rigide pour que ça tienne */
  nudge(sim: RaceSim) {
    for (const s of this.slots) {
      const r = s.r; if (!r) continue
      const dd = r.d - s.v.d
      if (Math.abs(dd) > 0.02) {
        const c = sim.track.centre(s.v.s)
        s.v.pos[0] += -c.tz * dd; s.v.pos[2] += c.tx * dd; s.v.d = r.d
        r.wx = s.v.pos[0]; r.wz = s.v.pos[2]
      }
      const vv = Math.max(0, s.v.forwardSpeed())
      if (r.v < vv - 0.4) { const f = Math.max(0, r.v) / Math.max(0.5, vv); s.v.vel[0] *= f; s.v.vel[2] *= f }
    }
  }
}
