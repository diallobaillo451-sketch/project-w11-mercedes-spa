import redbullKerbs from './redbullKerbs.json' with {type:'json'}
import { PitContact, conditionRoad } from './contactPatch.ts'
/** Surface physique : grille (s, d) précalculée dans Blender (t9_surface.py). Coordonnées glTF (Y haut). */
export interface SurfaceMeta {
  N: number; ND: number; D0: number; DSTEP: number; ds: number; length: number
  cx: number[]; cy: number[]; cz: number[]; wl: number[]; wr: number[]; wallL: number[]; wallR: number[]
}
export interface SurfaceSample { h: number; nx: number; ny: number; nz: number; type: number; s: number; d: number; i: number }
export interface Surface {
  length: number
  sample(x: number, z: number, hint: number, out: SurfaceSample): SurfaceSample
  walls(i: number, s: number): [number, number]
  edges(i: number, s: number): [number, number]
  centre(s: number): { x: number; y: number; z: number; tx: number; tz: number; i: number }
}

export class TrackSurface implements Surface {
  N: number; ND: number; D0: number; DS: number; ds: number; length: number
  cx: Float64Array; cy: Float64Array; cz: Float64Array; tx: Float64Array; tz: Float64Array
  wl: Float32Array; wr: Float32Array; WL: Float32Array; WR: Float32Array
  grid: Uint16Array; H: Float32Array; T: Uint8Array
  /** largeur exploitable par la trajectoire (asphalte + vibreurs contigus depuis le centre, bornée par les murs) */
  wlR: Float32Array; wrR: Float32Array
  /** barrières réelles (facultatif) : la voiture les reçoit à sa création */
  barriers: import('./barriers.ts').Barriers | null = null
  /** tunnel praticable sous la piste (Yas Marina, facultatif) : chaque voiture le reçoit à sa création */
  tunnel: import('./tunnel.ts').Tunnel | null = null
  /** cellules isolées corrigées au chargement */
  despiked = 0
  private pit: PitContact | null = null
  fitPit(p: import('./pitlane.ts').PitlaneData | null) {
    this.pit = null
    if (p && p.x.length > 4 && !this.tunnel) this.pit = new PitContact(this,p,newSample())
  }
  constructor(meta: SurfaceMeta, grid: Uint16Array, filter = true, circuit = '') {
    const { N, ND } = meta
    const columns = [meta.cx, meta.cy, meta.cz, meta.wl, meta.wr, meta.wallL, meta.wallR]
    if (!Number.isSafeInteger(N) || !Number.isSafeInteger(ND) || N < 4 || ND < 2 ||
        grid.length !== N * ND || !Number.isFinite(meta.length) || meta.length <= 0 ||
        !Number.isFinite(meta.ds) || meta.ds <= 0 || !Number.isFinite(meta.DSTEP) || meta.DSTEP <= 0 ||
        !Number.isFinite(meta.D0) || columns.some(c => !c || c.length !== N || !c.every(Number.isFinite))) {
      throw new Error(`Surface de piste invalide (${N} × ${ND}, ${grid.length} cellules reçues)`)
    }
    this.N = meta.N; this.ND = meta.ND; this.D0 = meta.D0; this.DS = meta.DSTEP; this.ds = meta.ds; this.length = meta.length
    this.cx = Float64Array.from(meta.cx); this.cy = Float64Array.from(meta.cy); this.cz = Float64Array.from(meta.cz)
    this.wl = Float32Array.from(meta.wl); this.wr = Float32Array.from(meta.wr)
    this.WL = Float32Array.from(meta.wallL); this.WR = Float32Array.from(meta.wallR)
    for (let i = 0; i < this.wl.length; i++) { this.wl[i] = Math.min(this.wl[i], Math.max(1.2, this.WL[i] - 0.3)); this.wr[i] = Math.min(this.wr[i], Math.max(1.2, this.WR[i] - 0.3)) }
    this.grid = grid
    // hauteurs lissées (quantification 1 cm du bake → micro-marches qui excitent les amortisseurs)
    const N0 = meta.N, ND0 = meta.ND, raw = new Float32Array(N0 * ND0)
    this.T = new Uint8Array(N0 * ND0)
    for (let k = 0; k < raw.length; k++) { raw[k] = ((grid[k] >> 3) - 4096) * 0.01; this.T[k] = grid[k] & 7 }
    if(circuit==='redbull' && N===4058 && ND===361 && meta.DSTEP===.25){
      for(const k of redbullKerbs) this.T[k]=2
    }
    // Grille de Barcelone. Le bake a classé certains marquages affleurants
    // comme objets (7), ce qui faussait aussi la largeur de la ligne IA.
    // Ne corriger que les îlots courts, plans et bordés de bitume du départ.
    if (circuit === 'barcelona' && N === 4642 && ND === 361 && meta.DSTEP === .25) {
      for (let s = -18; s <= 90; s++) {
        const row = ((s + N) % N) * ND
        const mid = row + Math.round(-meta.D0 / meta.DSTEP)
        for (let k = mid - 24; k <= mid + 24; k++) {
          if (this.T[k] !== 7 || this.T[k-1] !== 1) continue
          let end = k + 1
          while (end <= k + 4 && this.T[end] === 7) end++
          if (end > k + 4 || this.T[end] !== 1) continue
          const slope = (raw[end] - raw[k-1]) / (end - k + 1)
          let flat = true
          for (let q = k; q < end; q++)
            if (Math.abs(raw[q] - raw[k-1] - slope * (q - k + 1)) > .021) flat = false
          if (flat) this.T.fill(1, k, end)
        }
      }
    }
    // circuits-fix : pointes isolées (1 cellule de 25 cm qui sort de ±5 cm ou plus d'un sol régulier, artefact du bake) → médiane des voisines.
    // Un vrai relief (vibreur, bosse) couvre plusieurs cellules et n'est pas touché. Ex. Shanghai s≈1280 : +38 cm au milieu de la piste.
    this.despiked = 0
    { const nb = new Float32Array(8)
      for (let i = 0; i < N0; i++) for (let j = 1; j < ND0 - 1; j++) {
        const t0 = this.T[i * ND0 + j]; if (t0 < 1 || t0 > 3) continue
        let n = 0, ok = true
        for (let di = -1; di <= 1 && ok; di++) for (let dj = -1; dj <= 1; dj++) { if (!di && !dj) continue
          const q = ((i + di + N0) % N0) * ND0 + j + dj, t = this.T[q]; if (t < 1 || t > 3) { ok = false; break } nb[n++] = raw[q] }
        if (!ok) continue
        const h0 = raw[i * ND0 + j]; let lo = 1e9, hi = -1e9; for (let k = 0; k < 8; k++) { lo = Math.min(lo, nb[k]); hi = Math.max(hi, nb[k]) }
        if (hi - lo < 0.06 && (h0 > hi + 0.05 || h0 < lo - 0.05)) { const sr = Array.from(nb).sort((a, b) => a - b); raw[i * ND0 + j] = (sr[3] + sr[4]) / 2; this.despiked++ }
      } }
    // Les sept lignes voisines sont identiques pour toutes les cellules d'une section.
    const tmp = new Float32Array(raw.length), weights = [1, 2, 3, 4, 3, 2, 1]
    const rows = new Int32Array(weights.length)
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < rows.length; k++) rows[k] = ((i + k - 3 + N) % N) * ND
      const row = i * ND
      for (let j = 0; j < ND; j++) {
        const h0 = raw[row + j]
        let sum = 0, weight = 0
        for (let k = 0; k < rows.length; k++) {
          const h = raw[rows[k] + j]
          if (Math.abs(h - h0) < 0.06) { sum += h * weights[k]; weight += weights[k] }
        }
        tmp[row + j] = sum / weight
      }
    }
    // La deuxième passe ne lit que tmp. Réutiliser raw économise 4 octets par cellule.
    this.H = raw
    for (let i = 0; i < N; i++) for (let j = 0; j < ND; j++) {
      const index = i * ND + j, h = tmp[index]
      let sum = h * 2, weight = 2
      if (j > 0 && Math.abs(tmp[index - 1] - h) < 0.04) { sum += tmp[index - 1]; weight++ }
      if (j + 1 < ND && Math.abs(tmp[index + 1] - h) < 0.04) { sum += tmp[index + 1]; weight++ }
      this.H[index] = sum / weight
    }
    if (filter) conditionRoad(this, tmp)
    this.wlR = new Float32Array(this.N); this.wrR = new Float32Array(this.N)
    // The widened Silverstone bake spans -45 to +105 m. Its midpoint
    // is 30 m off the road. Use the same signed grid origin as sample().
    const jc = Math.max(0, Math.min(ND0-1, Math.round(-this.D0 / this.DS)))
    for (let i = 0; i < this.N; i++) for (const sg of [-1, 1]) {
      let j = jc
      let hard = false
      while (j + sg >= 0 && j + sg < ND0) { const t = this.T[i * ND0 + j + sg]; if (t !== 1 && t !== 2 && t !== 3) { hard = t === 7 || t === 0; break } j += sg }
      const ext = Math.abs(j - jc) * this.DS - (hard ? 0.6 : 0), base = sg < 0 ? this.wl[i] : this.wr[i], wall = sg < 0 ? this.WL[i] : this.WR[i]
      const v = hard ? Math.min(ext, wall - 0.4) : Math.max(base, Math.min(ext, base + 1.6, wall - 0.4))
      if (sg < 0) this.wlR[i] = v; else this.wrR[i] = v
    }
    // les élargissements courts (sorties de stand, dégagements, voies parallèles) ne sont pas de la piste :
    // minimum glissant ±20 m puis plafond à 8 m par côté
    for (const A of [this.wlR, this.wrR]) {
      const src = A.slice(), n = this.N
      for (let i = 0; i < n; i++) { let m = 1e9; for (let k = -20; k <= 20; k++) m = Math.min(m, src[(i + k + n) % n]); A[i] = Math.min(m, 8) }
    }
    this.tx = new Float64Array(N); this.tz = new Float64Array(N)
    for (let i = 0; i < N; i++) {
      const a = (i + 2) % N, b = (i - 2 + N) % N
      const dx = this.cx[a] - this.cx[b], dz = this.cz[a] - this.cz[b], n = Math.hypot(dx, dz) || 1
      this.tx[i] = dx / n; this.tz[i] = dz / n
    }
  }
  /** Projection locale (recherche autour de l'indice « hint »). */
  project(x: number, z: number, hint: number): { i: number; f: number } {
    const N = this.N
    let best = -1, bd = Infinity
    const span = hint < 0 ? N : 12
    const start = hint < 0 ? 0 : hint - span
    const step = hint < 0 ? 4 : 1
    // Balayage dans le même ordre, y compris les égalités sur la ligne de
    // départ. Un seul modulo au lieu de deux par station et par sonde.
    const stop = hint < 0 ? N - 1 : hint + span
    let i = start >= 0 && start < N ? start : ((start % N) + N) % N
    for (let k = start; k <= stop; k += step) {
      const dx = x - this.cx[i], dz = z - this.cz[i], d = dx * dx + dz * dz
      if (d < bd) { bd = d; best = i }
      i += step
      if (i >= N) i -= N
    }
    if (hint < 0) return this.project(x, z, best)
    // loin de la ligne centrale (voie des stands, route de sortie autour de La Source) : la recherche locale peut rester
    // sur un minimum local (épingle) → recherche globale grossière puis locale
    if (bd > 625 && span === 12) {
      let g = -1, gd = Infinity
      for (let i = 0; i < N; i += 3) { const dx = x - this.cx[i], dz = z - this.cz[i], d = dx * dx + dz * dz; if (d < gd) { gd = d; g = i } }
      if (gd < bd - 4) return this.project(x, z, g)
    }
    // projection sur les segments voisins (sans allocation : appelée des milliers de fois par image par la physique)
    const i0 = best, im = (i0 - 1 + N) % N, ip = (i0 + 1) % N, cx = this.cx, cz = this.cz
    let ex = cx[ip] - cx[i0], ez = cz[ip] - cz[i0], L2 = ex * ex + ez * ez || 1
    let tA = ((x - cx[i0]) * ex + (z - cz[i0]) * ez) / L2; tA = tA < 0 ? 0 : tA > 1 ? 1 : tA
    let px = cx[i0] + ex * tA - x, pz = cz[i0] + ez * tA - z; const dA = px * px + pz * pz
    ex = cx[i0] - cx[im]; ez = cz[i0] - cz[im]; L2 = ex * ex + ez * ez || 1
    let tB = ((x - cx[im]) * ex + (z - cz[im]) * ez) / L2; tB = tB < 0 ? 0 : tB > 1 ? 1 : tB
    px = cx[im] + ex * tB - x; pz = cz[im] + ez * tB - z; const dB = px * px + pz * pz
    const o = this.pj // objet réutilisé : à lire tout de suite (ne pas le conserver d'un appel à l'autre)
    if (dA <= dB) { o.i = i0; o.f = tA } else { o.i = im; o.f = tB }
    // projection continue : la grille est cuite le long des normales de chaque station, interpolées entre stations →
    // on cherche f tel que (P − C(f))·T(f) = 0 (T interpolé). La projection sur la polyligne seule est discontinue loin de
    // la ligne centrale (coins de la polyligne : f bloqué à 0/1 côté extérieur, deux segments côté intérieur) → dents de scie
    // de plusieurs cm sur les voies des stands et les bords des virages serrés (bosses fantômes, « murs » de quelques cm).
    for (let pass = 0; pass < 3; pass++) {
      const a = o.i, b = (a + 1) % N
      const Ax = x - cx[a], Az = z - cz[a], Ex = cx[b] - cx[a], Ez = cz[b] - cz[a]
      const T0x = this.tx[a], T0z = this.tz[a], dTx = this.tx[b] - T0x, dTz = this.tz[b] - T0z
      const c0 = Ax * T0x + Az * T0z, c1 = Ax * dTx + Az * dTz - (Ex * T0x + Ez * T0z), c2 = -(Ex * dTx + Ez * dTz)
      let f: number
      if (Math.abs(c2) < 1e-9) f = Math.abs(c1) > 1e-12 ? -c0 / c1 : o.f
      else {
        const disc = c1 * c1 - 4 * c2 * c0
        if (disc < 0) break
        const sq = Math.sqrt(disc), r1 = (-c1 + sq) / (2 * c2), r2 = (-c1 - sq) / (2 * c2)
        f = Math.abs(r1 - o.f) < Math.abs(r2 - o.f) ? r1 : r2
      }
      if (!(f === f)) break
      if (f < 0) { if (f < -0.02 && pass < 2) { o.i = (a - 1 + N) % N; o.f = 1; continue } f = 0 }
      else if (f > 1) { if (f > 1.02 && pass < 2) { o.i = b; o.f = 0; continue } f = 1 }
      o.f = f; break
    }
    return o
  }
  private pj = { i: 0, f: 0 }
  cell(i: number, j: number): number {
    const k=i*this.ND+j
    return (this.grid[k]&~7)|this.T[k]
  }
  sample(x: number, z: number, hint: number, out: SurfaceSample): SurfaceSample {
    const { i, f } = this.project(x, z, hint)
    const N = this.N, i1 = (i + 1) % N
    const cx = this.cx[i] + (this.cx[i1] - this.cx[i]) * f
    const cz = this.cz[i] + (this.cz[i1] - this.cz[i]) * f
    const cy = this.cy[i] + (this.cy[i1] - this.cy[i]) * f
    const tx = this.tx[i] + (this.tx[i1] - this.tx[i]) * f, tz = this.tz[i] + (this.tz[i1] - this.tz[i]) * f
    const tn = Math.hypot(tx, tz) || 1, Tx = tx / tn, Tz = tz / tn
    const Rx = -Tz, Rz = Tx // droite (glTF, Y haut)
    const d = (x - cx) * Rx + (z - cz) * Rz
    const u = (d - this.D0) / this.DS
    const ND = this.ND
    let j = Math.floor(u); let g = u - j
    if (j < 0) { j = 0; g = 0 } else if (j >= ND - 1) { j = ND - 2; g = 1 }
    const Hh = this.H, b0 = i * ND + j, b1 = i1 * ND + j
    const h00 = Hh[b0], h01 = Hh[b0 + 1], h10 = Hh[b1], h11 = Hh[b1 + 1]
    const h0 = h00 + (h01 - h00) * g, h1 = h10 + (h11 - h10) * g
    const rel = h0 + (h1 - h0) * f
    const cy1 = this.cy[i1] - this.cy[i]
    // pente le long de s : écart réel entre les deux rangées à cet écart d (au-delà de ±45 m, grille élargie, les rangées
    // convergent à l'intérieur d'un virage — ds nominal → pente surestimée, sauts de normale) ; inchangé sur une grille standard
    let dsr = this.ds
    if (d > 45 || d < -45) { const ta = Math.hypot(this.tx[i], this.tz[i]) || 1, tb = Math.hypot(this.tx[i1], this.tz[i1]) || 1
      const ax = this.cx[i] - this.tz[i] / ta * d, az = this.cz[i] + this.tx[i] / ta * d, bx = this.cx[i1] - this.tz[i1] / tb * d, bz = this.cz[i1] + this.tx[i1] / tb * d
      dsr = Math.max(0.25, Math.hypot(bx - ax, bz - az)) }
    const dhds = (h1 - h0 + cy1) / dsr
    const dhdd = ((h01 - h00) * (1 - f) + (h11 - h10) * f) / this.DS
    // normale = normalize(-dhds·T - dhdd·R + Y)
    let nx = -dhds * Tx - dhdd * Rx, ny = 1, nz = -dhds * Tz - dhdd * Rz
    const nn = Math.hypot(nx, ny, nz); nx /= nn; ny /= nn; nz /= nn
    out.h = cy + rel; out.nx = nx; out.ny = ny; out.nz = nz
    out.type = this.T[(f < 0.5 ? b0 : b1) + (g < 0.5 ? 0 : 1)]
    out.s = (i + f) * this.ds; out.d = d; out.i = i
    this.pit?.apply(x,z,out)
    return out
  }
  walls(i: number, _s: number): [number, number] { return [this.WL[i], this.WR[i]] }
  edges(i: number, _s: number): [number, number] { return [this.wl[i], this.wr[i]] }
  centre(s: number) {
    const N = this.N; let u = s / this.ds; u = ((u % N) + N) % N
    const i = Math.floor(u), f = u - i, i1 = (i + 1) % N
    return { x: this.cx[i] + (this.cx[i1] - this.cx[i]) * f, y: this.cy[i] + (this.cy[i1] - this.cy[i]) * f,
      z: this.cz[i] + (this.cz[i1] - this.cz[i]) * f, tx: this.tx[i], tz: this.tz[i], i }
  }
}

/** Plan infini (tests). */
export class FlatSurface implements Surface {
  length = 1e9
  type: number
  constructor(type = 1) { this.type = type }
  sample(_x: number, z: number, _h: number, out: SurfaceSample) {
    out.h = 0; out.nx = 0; out.ny = 1; out.nz = 0; out.type = this.type; out.s = -z; out.d = _x; out.i = 0; return out
  }
  walls(): [number, number] { return [1e9, 1e9] }
  edges(): [number, number] { return [1e9, 1e9] }
  centre(s: number) { return { x: 0, y: 0, z: -s, tx: 0, tz: -1, i: 0 } }
}
export const newSample = (): SurfaceSample => ({ h: 0, nx: 0, ny: 1, nz: 0, type: 1, s: 0, d: 0, i: -1 })
