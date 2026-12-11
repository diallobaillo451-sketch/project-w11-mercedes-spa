/** Améliorations « F1 24 » sur toutes les voitures (joueur + IA proches de la caméra), sans aucun appel de rendu en plus
 *  (pools de particules existants d'effects.ts) :
 *  n°1 · étincelles des patins en titane sous le plancher : en compression (fond d'Eau Rouge, Raidillon, bosses, entrées de
 *        stands) et ponctuellement à très haute vitesse (marsouinage léger) ; intensité ∝ vitesse² × courbure verticale ;
 *  n°7 · tourbillons de condensation aux extrémités de l'aileron arrière en air humide / sous la pluie (fins filets blancs
 *        qui traînent derrière les dérives, comme à la TV par temps lourd). */
import type { Effects } from './effects.ts'
import { newSample, type TrackSurface } from '../track/surface.ts'

const THREE_smooth = (x: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
export interface FxCar { x: number; y: number; z: number; fx: number; fz: number; v: number; s: number; id: number; off?: boolean }
export class CarFxPlus {
  private rnd = Math.random
  private smp = newSample(); private ov = [0, 0, 0]
  /** ultra #4 : vitesse précédente par voiture → décélération (freinage appuyé = le nez plonge, les patins avant frottent) */
  private pv = new Map<number, number>()
  /** 1 la nuit : gerbes plus grosses et plus nombreuses (elles se voient de loin, comme à Singapour / Abu Dhabi) */
  night = 0
  /** 0..1 : densité (Performance = 0,5, pas d'appel de rendu en plus) */
  density = 1
  private v = [0, 0, 0]
  private fx: Effects; private surf: TrackSurface
  constructor(fx: Effects, surf: TrackSurface) { this.fx = fx; this.surf = surf }
  /** courbure verticale (1/m) lissée sur ±10 m : > 0 = creux (compression) */
  kv(s: number) {
    const S = this.surf, N = S.N, ds = S.ds || 1, i = Math.round(s / ds), k = Math.max(1, Math.round(10 / ds))
    const a = S.cy[((i - k) % N + N) % N], b = S.cy[((i % N) + N) % N], c = S.cy[((i + k) % N + N) % N]
    return (a - 2 * b + c) / ((k * ds) * (k * ds))
  }
  update(cars: FxCar[], camX: number, camZ: number, dt: number, humid: number, sparksOn: boolean) {
    if (dt <= 0) return
    const fx = this.fx, v = this.v, R = this.rnd
    for (const c of cars) {
      const dx = c.x - camX, dz = c.z - camZ, d2 = dx * dx + dz * dz
      // ultra #10 : IA hors piste → poussière et gravillons (même pools que le joueur), selon le revêtement réel sous la voiture
      if (c.off && c.v > 6 && d2 < 140 * 140) {
        const sm = this.surf.sample(c.x, c.z, this.smp.i, this.smp)
        if (sm && sm.type >= 4 && sm.type <= 5) { this.ov[0] = c.fx * c.v; this.ov[2] = c.fz * c.v; for (const sd of [-0.7, 0.7]) this.fx.offroad(c.x - c.fx * 1.6 - c.fz * sd, c.y, c.z - c.fz * 1.6 + c.fx * sd, this.ov, c.v, sm.type) }
      }
      if (d2 > 160 * 160 || c.v < 30) continue
      const rx = -c.fz, rz = c.fx
      if (sparksOn) {
        const comp = Math.max(0, this.kv(c.s)) * 900, hs = Math.max(0, (c.v - 72) / 15) * 0.05
        const pv = this.pv.get(c.id) ?? c.v; this.pv.set(c.id, c.v)
        const dec = (pv - c.v) / dt, brk = c.v > 45 ? THREE_smooth(dec, 18, 40) : 0   // ≥ 4 g au freinage : le nez touche
        const rate = Math.min(1, Math.pow(Math.max(0, (c.v - 42) / 35), 2)) * Math.min(1.6, comp + hs + brk * 0.9 + (R() < 0.006 ? 1 : 0)) * this.density * (1 + this.night * 0.5)
        const n = Math.floor(rate * 34 * dt * 6 + R())
        for (let k = 0; k < n; k++) {
          const side = (R() - 0.5) * 0.5, back = brk > 0.3 && R() < 0.6 ? -1.6 + R() * 0.5 : 1.0 + R() * 0.6   // freinage : patin avant (sous le nez)
          v[0] = c.fx * c.v * (0.5 + R() * 0.25) + (R() - 0.5) * 3; v[1] = 0.3 + R() * 1.6; v[2] = c.fz * c.v * (0.5 + R() * 0.25) + (R() - 0.5) * 3
          fx.sparks.emit(c.x - c.fx * back + rx * side, c.y + 0.03, c.z - c.fz * back + rz * side, v[0], v[1], v[2], (0.035 + R() * 0.04) * (1 + this.night * 0.6), 0.25 + R() * 0.35 + this.night * 0.15)
        }
      }
      if (humid > 0.25 && c.v > 40 && d2 < 110 * 110) {
        const p = Math.min(1, (c.v - 40) / 30) * humid
        for (const sd of [-1, 1]) {
          if (R() > p) continue
          const ox = c.x - c.fx * 2.62 + rx * 0.52 * sd, oz = c.z - c.fz * 2.62 + rz * 0.52 * sd
          fx.vortex.emit(ox + (R() - 0.5) * 0.05, c.y + 0.9 + (R() - 0.5) * 0.05, oz + (R() - 0.5) * 0.05, c.fx * c.v * 0.8, 0, c.fz * c.v * 0.8, 0.05 + R() * 0.03, 0.3 + R() * 0.2)
        }
      }
    }
  }
}
