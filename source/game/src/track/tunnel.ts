/** Tunnel de sortie des stands de Yas Marina (public/track_yas/tunnel.json, relevé sur la scène publiée).
 *  La grille physique (s, d) n'a qu'une hauteur par point : sous la piste du virage 1 elle donne la piste, pas le fond du tunnel
 *  (voiture « téléportée » 4,8 m plus haut, murs traversables). Surcouche par voiture : tant que la voiture roule dans la tranchée
 *  (moins de 2,2 m au-dessus du sol du tunnel), la hauteur, la normale et le revêtement (asphalte) viennent du profil du tunnel et
 *  ses murs sont tenus par la physique ; sur la piste au-dessus, rien ne change. Le revêtement « objet » de la grille sur la voie
 *  (rampe, voie de sortie à niveau) devient de l'asphalte. */
import type { Surface, SurfaceSample } from './surface.ts'
import type { Barriers } from './barriers.ts'

export interface TunnelData { pts: [number, number, number, number, number][]; cov: [number, number]; clamp: [number, number]; water: [number, number] }
export interface TunnelHit { k: number; t: number; u: number; l: number; y: number; slope: number; tx: number; tz: number; wl: number; wr: number }

/** largeur prise en compte quand aucun mur n'a été relevé de ce côté (élargissement) */
const OPEN_SIDE = 9

export class Tunnel {
  n: number; x: Float64Array; z: Float64Array; y: Float64Array; wl: Float64Array; wr: Float64Array; u: Float64Array
  cov: [number, number]; clamp: [number, number]; water: [number, number]
  minX: number; maxX: number; minZ: number; maxZ: number
  /** grille de 8 m : segments à moins de 12 m de chaque case (projection en quelques segments au lieu de ~100) */
  private cells = new Map<number, number[]>()
  private static readonly C = 8
  constructor(d: TunnelData) {
    const n = this.n = d.pts.length
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.y = new Float64Array(n); this.wl = new Float64Array(n); this.wr = new Float64Array(n); this.u = new Float64Array(n)
    d.pts.forEach((p, i) => { this.x[i] = p[0]; this.z[i] = p[1]; this.y[i] = p[2]; this.wl[i] = p[3]; this.wr[i] = p[4]
      this.u[i] = i ? this.u[i - 1] + Math.hypot(p[0] - d.pts[i - 1][0], p[1] - d.pts[i - 1][1]) : 0 })
    this.cov = d.cov; this.clamp = d.clamp; this.water = d.water
    this.minX = Math.min(...this.x) - 12; this.maxX = Math.max(...this.x) + 12; this.minZ = Math.min(...this.z) - 12; this.maxZ = Math.max(...this.z) + 12
    const C = Tunnel.C
    for (let k = 0; k < n - 1; k++) {
      const x0 = Math.min(this.x[k], this.x[k + 1]) - 12 - C, x1 = Math.max(this.x[k], this.x[k + 1]) + 12, z0 = Math.min(this.z[k], this.z[k + 1]) - 12 - C, z1 = Math.max(this.z[k], this.z[k + 1]) + 12
      for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) for (let cz = Math.floor(z0 / C); cz <= Math.floor(z1 / C); cz++) {
        const key = (cx + 2048) * 4096 + (cz + 2048); let a = this.cells.get(key); if (!a) this.cells.set(key, a = []); a.push(k) }
    }
  }
  /** projection sur la ligne centrale (null hors de la boîte englobante ou à plus de 12 m) ; l > 0 à droite */
  project(px: number, pz: number, out: TunnelHit): TunnelHit | null {
    if (px < this.minX || px > this.maxX || pz < this.minZ || pz > this.maxZ) return null
    const C = Tunnel.C, list = this.cells.get((Math.floor(px / C) + 2048) * 4096 + (Math.floor(pz / C) + 2048))
    if (!list) return null
    let best = -1, bd = 144, bt = 0
    for (const k of list) {
      const ex = this.x[k + 1] - this.x[k], ez = this.z[k + 1] - this.z[k], L2 = ex * ex + ez * ez || 1e-9
      let t = ((px - this.x[k]) * ex + (pz - this.z[k]) * ez) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t
      const dx = px - this.x[k] - ex * t, dz = pz - this.z[k] - ez * t, d2 = dx * dx + dz * dz
      if (d2 < bd) { bd = d2; best = k; bt = t }
    }
    if (best < 0) return null
    const k = best, ex = this.x[k + 1] - this.x[k], ez = this.z[k + 1] - this.z[k], L = Math.hypot(ex, ez) || 1e-9
    const tx = ex / L, tz = ez / L
    out.k = k; out.t = bt; out.u = this.u[k] + L * bt; out.tx = tx; out.tz = tz
    out.l = (px - this.x[k]) * -tz + (pz - this.z[k]) * tx
    out.y = this.y[k] + (this.y[k + 1] - this.y[k]) * bt; out.slope = (this.y[k + 1] - this.y[k]) / L
    const a = (w: number) => w > 0 ? w : OPEN_SIDE
    out.wl = Math.min(a(this.wl[k]), a(this.wl[k + 1])); out.wr = Math.min(a(this.wr[k]), a(this.wr[k + 1]))
    return out
  }
}

/** surface vue par une voiture : celle du circuit, plus le tunnel */
export class TunnelSurface implements Surface {
  length: number; barriers: Barriers | null
  /** la voiture roule dans la section couverte (et non sur la piste au-dessus) : sol du tunnel */
  inT = false
  /** la voiture est dans la tranchée (rampe, tunnel, remontée) : murs du tunnel */
  inTrench = false
  private h: TunnelHit = { k: 0, t: 0, u: 0, l: 0, y: 0, slope: 0, tx: 0, tz: 1, wl: 0, wr: 0 }
  readonly base: Surface & { barriers?: Barriers | null }; readonly T: Tunnel
  constructor(base: Surface & { barriers?: Barriers | null }, T: Tunnel) { this.base = base; this.T = T; this.length = base.length; this.barriers = base.barriers ?? null }
  /** état de la voiture (position du CG) : appelé au début de chaque pas physique et après un placement */
  update(x: number, y: number, z: number) {
    const p = this.T.project(x, z, this.h), T = this.T
    const lat = !!p && p.l > -p.wl - 0.5 && p.l < p.wr + 0.5 && y - p.y < 2.2
    this.inT = lat && p!.k >= T.cov[0] - 2 && p!.k < T.cov[1] + 2
    this.inTrench = lat && p!.k >= T.clamp[0] && p!.k < T.clamp[1] && p!.y < -0.9
  }
  sample(x: number, z: number, hint: number, out: SurfaceSample): SurfaceSample {
    this.base.sample(x, z, hint, out)
    const p = this.T.project(x, z, this.h)
    if (!p || p.l < -p.wl - 0.3 || p.l > p.wr + 0.3) return out
    if (this.inT && p.k >= this.T.cov[0] - 3 && p.k < this.T.cov[1] + 3) {
      // sol du tunnel : profil longitudinal, plat en travers
      const n = Math.hypot(p.slope, 1)
      out.h = p.y; out.nx = -p.slope * p.tx / n; out.ny = 1 / n; out.nz = -p.slope * p.tz / n; out.type = 1
    } else if (Math.abs(out.h - p.y) < 0.35 && out.type >= 4) out.type = 1
    return out
  }
  /** murs du tunnel pour un point du contour de la voiture : null = barrières habituelles ; sinon pénétration et normale (pen = 0 : rien) */
  wall(px: number, pz: number, o: { pen: number; nx: number; nz: number }): typeof o | null {
    if (!this.inTrench) return null
    const p = this.T.project(px, pz, this.h), T = this.T
    if (!p || p.k < T.clamp[0] || p.k >= T.clamp[1]) return null
    o.pen = 0; o.nx = 0; o.nz = 0
    const rx = -p.tz, rz = p.tx
    if (p.wl < OPEN_SIDE && p.l < -p.wl) { o.pen = -p.wl - p.l; o.nx = rx; o.nz = rz }
    else if (p.wr < OPEN_SIDE && p.l > p.wr) { o.pen = p.l - p.wr; o.nx = -rx; o.nz = -rz }
    return o
  }
  walls(i: number, s: number): [number, number] { return this.inTrench ? [1e9, 1e9] : this.base.walls(i, s) }
  edges(i: number, s: number): [number, number] { return this.base.edges(i, s) }
  centre(s: number) { return this.base.centre(s) }
}
