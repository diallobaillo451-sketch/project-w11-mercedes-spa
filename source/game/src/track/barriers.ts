/** Barrières RÉELLES de Spa : contours 2D (vue de dessus, glTF x/z) des rails, murs béton, murs de pneus, grillages
 *  et objets de bord de piste extraits de la géométrie rendue (tools/coll/*.py, raster 0,2 m → segments ≈ 0,12 m
 *  de tolérance) + hachage spatial 8 m. Chaque segment porte un type → frottement / restitution / absorption. */
export const BARRIER_KIND = {
  1: { name: 'pneus', e: 0.1, mu: 0.75, absorb: 0.55 },   // mur de pneus : très absorbant
  2: { name: 'rail', e: 0.28, mu: 0.32, absorb: 0.2 },    // glissière métallique (Armco) : la voiture glisse le long
  3: { name: 'béton', e: 0.2, mu: 0.45, absorb: 0.1 },    // mur béton / jersey : dur
  4: { name: 'objet', e: 0.2, mu: 0.5, absorb: 0.25 },    // poteaux, panneaux, postes de commissaires…
} as Record<number, { name: string; e: number; mu: number; absorb: number }>
export class Barriers {
  // Indice compact en accès direct, 0 désigne une cellule vide. Le tableau
  // trié d'origine reste le repli pour une carte très étendue ou clairsemée.
  private lookup: Uint16Array | null = null
  n: number; S: Float32Array; K: Uint8Array; keys: Uint32Array; off: Uint32Array; idx: Uint32Array
  x0: number; z0: number; C: number; gw: number
  constructor(buf: ArrayBuffer) {
    const dv = new DataView(buf); const n = dv.getUint32(0, true), nc = dv.getUint32(4, true)
    this.n = n; this.x0 = dv.getFloat32(8, true); this.z0 = dv.getFloat32(12, true); this.C = dv.getFloat32(16, true); this.gw = dv.getUint32(20, true)
    let o = 28
    this.S = new Float32Array(buf, o, n * 4); o += n * 16
    this.K = new Uint8Array(buf, o, n); o += n + ((4 - n % 4) % 4)
    this.keys = new Uint32Array(buf, o, nc); o += nc * 4
    this.off = new Uint32Array(buf, o, nc + 1); o += (nc + 1) * 4
    this.idx = new Uint32Array(buf, o, this.off[nc])
    const size = nc ? this.keys[nc - 1] + 1 : 0
    if (nc < 65536 && size <= 262144) {
      this.lookup = new Uint16Array(size)
      for (let i = 0; i < nc; i++) this.lookup[this.keys[i]] = i + 1
    }
  }
  /** indices [a, b) dans idx des segments proches du point (x, z) (cellule de 8 m, marge 1,6 m incluse) */
  cell(x: number, z: number): [number, number] {
    const i = this.cellIndex(x, z)
    return i < 0 ? [0, 0] : [this.off[i], this.off[i + 1]]
  }
  cellIndex(x: number, z: number) {
    const gx = Math.floor((x - this.x0) / this.C), gy = Math.floor((z - this.z0) / this.C)
    if (gx < 0 || gx >= this.gw || gy < 0) return -1
    const key = gy * this.gw + gx, k = this.keys
    if (this.lookup) return (this.lookup[key] || 0) - 1
    let lo = 0, hi = k.length - 1
    while (lo <= hi) { const m = (lo + hi) >> 1, v = k[m]; if (v === key) return m; if (v < key) lo = m + 1; else hi = m - 1 }
    return -1
  }
}
/** segments de barrière extraits par erreur SUR la piste ou les vibreurs (murs invisibles : Barcelone virage 2, vibreurs…) :
 *  on raccourcit le bout qui empiète sur la surface praticable. On ne neutralise le segment entier que si ses
 *  deux extrémités et son milieu sont concernés. Renvoie le nombre de segments modifiés. */
export function cleanTrackBarriers(B: Barriers, S: import('./surface.ts').TrackSurface): number {
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }, P = B.S
  let n = 0, hint = -1
  const nearby = new Int32Array(B.n).fill(-1)
  for(let i=0;i<S.N;i+=2)for(let d=-S.wl[i]-3;d<=S.wr[i]+3;d+=2){
    const [a,b]=B.cell(S.cx[i]-S.tz[i]*d,S.cz[i]+S.tx[i]*d)
    for(let j=a;j<b;j++)nearby[B.idx[j]]=i
  }
  const onTrack = (x: number, z: number) => { S.sample(x, z, hint, smp); const e = smp.d < 0 ? S.wl[smp.i] : S.wr[smp.i], w = smp.d < 0 ? S.WL[smp.i] : S.WR[smp.i]
    return Math.abs(smp.d) < e + 2.5 && Math.abs(smp.d) < w - 1.0 && (smp.type === 1 || smp.type === 2 || smp.type === 3) }
  for (let k = 0; k < B.n; k++) {
    hint=nearby[k]
    if(hint<0)continue
    const ax = P[k * 4], az = P[k * 4 + 1], bx = P[k * 4 + 2], bz = P[k * 4 + 3]
    const a=onTrack(ax,az), b=onTrack(bx,bz)
    if (!a && !b) continue
    if(a && b && onTrack((ax+bx)/2,(az+bz)/2)) {
      P.fill(1e7,k*4,k*4+4); n++; continue
    }
    // Trim only the end inside the drivable band. The remaining segment
    // stays in its original spatial cells and still protects the outside.
    if(a===b)continue
    let lo=0, hi=1
    for(let i=0;i<8;i++){
      const u=(lo+hi)*.5
      if(onTrack(ax+(bx-ax)*u,az+(bz-az)*u)===a)lo=u
      else hi=u
    }
    const o=k*4+(a?0:2),u=a?hi:lo
    P[o]=ax+(bx-ax)*u;P[o+1]=az+(bz-az)*u;n++
  }
  return n
}
/** murs invisibles — test « on roule dessus » : on balaie toute la surface roulable (asphalte, vibreur, tapis contigus depuis
 *  la ligne centrale, au plus bord + 3 m) par des lignes parallèles tous les 0,4 m, pas de 1 m ; tout segment coupé par une de
 *  ces trajectoires bloquerait une voiture sur la piste ou les vibreurs → indices renvoyés. Les vrais murs (muret des stands,
 *  rails) sont au-delà de la surface roulable et ne sont jamais coupés. */
export function drivableBlockers(B: Barriers, S: import('./surface.ts').TrackSurface, pit?: { s: number[]; d: number[] } | null, extra = 3): Set<number> {
  const out = new Set<number>(), N = S.N, ND = S.ND, D0 = S.D0, DS = S.DS, T = S.T
  const okT = (t: number) => t === 1 || t === 2 || t === 3
  const band = new Float32Array(N * 2)
  for (let i = 0; i < N; i++) {
    const jc = Math.round(-D0 / DS); let l = 0, r = 0
    for (let j = jc; j >= 0 && okT(T[i * ND + j]) && (jc - j) * DS <= S.wl[i] + extra; j--) l = (jc - j) * DS
    for (let j = jc; j < ND && okT(T[i * ND + j]) && (j - jc) * DS <= S.wr[i] + extra; j++) r = (j - jc) * DS
    band[i * 2] = Math.max(0, l - 0.2); band[i * 2 + 1] = Math.max(0, r - 0.2)
  }
  // voie des stands : côté stands, on ne balaie que au plus jusqu'au bord de piste et 7 m avant la voie, ±30 m (muret, nez d'entrée/sortie et murs du garage gardés)
  if (pit) for (let k = 0; k < pit.s.length; k++) {
    const i = ((Math.round(pit.s[k] / S.ds) % N) + N) % N, d = pit.d[k], lim = Math.max(0, Math.min(Math.abs(d) - 7, (d < 0 ? S.wl[i] : S.wr[i]) - 0.5))
    for (let q = -30; q <= 30; q++) { const ii = (i + q + N) % N, o = ii * 2 + (d < 0 ? 0 : 1); band[o] = Math.min(band[o], lim) }
  }
  const pt = (i: number, d: number) => { const tx = S.tx[i], tz = S.tz[i], tn = Math.hypot(tx, tz) || 1; return [S.cx[i] - tz / tn * d, S.cz[i] + tx / tn * d] }
  for (let i = 0; i < N; i++) {
    const i1 = (i + 1) % N, l = Math.min(band[i * 2], band[i1 * 2]), r = Math.min(band[i * 2 + 1], band[i1 * 2 + 1])
    for (let d = -l; d <= r; d += 0.4) {
      const [ox, oz] = pt(i, d), [px, pz] = pt(i1, d), mx = px - ox, mz = pz - oz
      const [a, b] = B.cell((ox + px) / 2, (oz + pz) / 2)
      for (let j = a; j < b; j++) {
        const k = B.idx[j]; if (out.has(k)) continue
        const si = k * 4, x1 = B.S[si], z1 = B.S[si + 1], ex = B.S[si + 2] - x1, ez = B.S[si + 3] - z1, den = mx * ez - mz * ex
        if (Math.abs(den) < 1e-9) continue
        const u = ((x1 - ox) * ez - (z1 - oz) * ex) / den, v = ((x1 - ox) * mz - (z1 - oz) * mx) / den
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) out.add(k)
      }
    }
  }
  return out
}
