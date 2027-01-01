/** Trajectoire de course (courbure minimale approchée par lissage contraint) + profil de vitesse quasi-statique. */
import type { TrackSurface } from './surface.ts'
import { W11 } from '../physics/params.ts'
import { profilePower } from '../physics/powertrain.ts'

export interface RoadGuide { grade:Float32Array; roll:Float32Array; pace:Float32Array; pedal:Uint8Array }
export const Pedal = { brake:66, flat:70, lift:76, partial:80 } as const
export interface RacingLine { x: Float64Array; z: Float64Array; e: Float64Array; k: Float64Array; v: Float64Array; N: number; ds: number; venue?:string; road?:RoadGuide }

const O2MIN = Number((globalThis as any).process?.env?.O2MIN ?? 99)
export function buildRacingLine(t: TrackSurface, iters = 1600, mu = 0.92, edgeMargin = 0.95, venue=''): RacingLine {
  const N = t.N, MU_M = W11.profileMuM, MU_A = W11.profileMuA
  const lim = (arr: Float32Array, boundary: Float32Array) => {
    const o = new Float64Array(N)
    // A driveable kerb can extend past the timing boundary. Keep the centre inside it.
    for (let i = 0; i < N; i++) {
      let m = 9
      for (let k = -4; k <= 4; k++) {
        const j = (i + k + N) % N
        m = Math.min(m, arr[j], boundary[j] + Math.min(edgeMargin, W11.halfTrackR))
      }
      o[i] = Math.max(0.3, m - edgeMargin)
    }
    return o
  }
  const L = lim(t.wlR ?? t.wl, t.wl), Rr = lim(t.wrR ?? t.wr, t.wr)
  // An inside offset subtracts from the radius of a constant-radius turn.
  // Bound it before smoothing. A grid station is a metre along the *centre*
  // line, not a metre on the inside of a hairpin. Without this constraint
  // adjacent points can almost coincide, then demand impossible steering.
  const radius = W11.wheelbase / Math.tan(W11.steerLock)
  const span = Math.max(1, Math.round(7 / t.ds))
  for(let i=0;i<N;i++){
    const a=(i+N-span)%N,b=(i+span)%N
    const angle=Math.atan2(t.tx[a]*t.tz[b]-t.tx[b]*t.tz[a],t.tx[a]*t.tx[b]+t.tz[a]*t.tz[b])
    const inside=angle>0?Rr:L, outside=angle>0?L:Rr
    const limit=2*span*t.ds/Math.abs(angle)-radius
    if(limit>=inside[i])continue
    // Spread the constraint around the apex. Preserve enough room to
    // follow a changing radius through the second leg of a chicane.
    for(let d=-2*span;d<=2*span;d++){
      const j=(i+d+N)%N
      inside[j]=Math.min(inside[j],Math.max(-outside[j]+.5,limit+.029*(d*t.ds)**2))
    }
  }
  // Constrain the solver *before* deriving curvature and braking. On these
  // bakes the old pit exit and escape roads are contiguous with the tarmac.
  for(let i=0;i<N;i++){
    const s=i*t.ds
    if(venue==='spa' && s>845 && s<1240){
      const clearance=1.18
      L[i]=Math.min(L[i],Math.max(.3,Math.min(5.4,t.wl[i])-clearance))
      Rr[i]=Math.min(Rr[i],Math.max(.3,Math.min(5.4,t.wr[i])-clearance))
    }else if(venue==='monza' && (s>t.length-120 || s<475)){
      // The centre spline shifts towards the grass after the timing line.
      // Stay on the main carriageway until the braking approach.
      L[i]=Math.min(L[i],Math.max(.3,Math.min(5.5,t.wl[i])-1.9))
      Rr[i]=Math.min(Rr[i],Math.max(.3,Math.min(7,t.wr[i])-1.9))
    }else if(venue==='monza' && s>=555 && s<=735){
      L[i]=Math.min(L[i],Math.max(.3,t.wl[i]-1.38))
      Rr[i]=Math.min(Rr[i],Math.max(.3,t.wr[i]-1.38))
    }else if(venue==='barcelona' && s>=3420 && s<=3476){
      // The outside narrows by several metres on the exit of La Caixa.
      if(s>=3440)L[i]=Math.max(L[i],-1)
      else L[i]=Math.min(L[i],-Math.min(Rr[i],3.65))
      Rr[i]=Math.max(-L[i],Math.min(Rr[i],-2+.023*Math.max(0,3464-s)**2))
    }else if(venue==='imola' && s>=2710 && s<=2840){
      // The kerb ahead of Acque Minerali is narrower than its baked apron.
      L[i]=Math.min(L[i],Math.max(.3,t.wl[i]-1.85))
    }else if(venue==='redbull' && s>=1100 && s<=1215){
      Rr[i]=Math.min(Rr[i],Math.max(.3,t.wr[i]-1.55))
    }
  }
  const e = new Float64Array(N)
  const rx = new Float64Array(N), rz = new Float64Array(N)
  for (let i = 0; i < N; i++) { rx[i] = -t.tz[i]; rz[i] = t.tx[i] }
  const x = new Float64Array(N), z = new Float64Array(N)
  const upd = () => { for (let i = 0; i < N; i++) { x[i] = t.cx[i] + rx[i] * e[i]; z[i] = t.cz[i] + rz[i] * e[i] } }
  upd()
  // multi-résolution : lissage de courbure sur des pas de 24 m → 1 m (convergence rapide sur des virages de 100–300 m)
  void iters
  for (const st of [24, 12, 6, 3, 1]) {
    const M = Math.floor(N / st)
    const its = st === 1 ? 300 : 500
    for (let it = 0; it < its; it++) {
      for (let q = 0; q < M; q++) {
        const i = q * st
        const a = ((q - 1 + M) % M) * st, b = ((q + 1) % M) * st, a2 = ((q - 2 + M) % M) * st, b2 = ((q + 2) % M) * st
        const o2 = st >= O2MIN
        const tx = o2 ? (x[a] + x[b]) * 0.5 : (-x[a2] + 4 * x[a] + 4 * x[b] - x[b2]) / 6, tz = o2 ? (z[a] + z[b]) * 0.5 : (-z[a2] + 4 * z[a] + 4 * z[b] - z[b2]) / 6
        let ne = e[i] + ((tx - x[i]) * rx[i] + (tz - z[i]) * rz[i]) * 0.9
        ne = Math.max(-L[i], Math.min(Rr[i], ne))
        e[i] = ne; x[i] = t.cx[i] + rx[i] * ne; z[i] = t.cz[i] + rz[i] * ne
      }
    }
    if (st > 1) { // interpolation linéaire des nœuds intermédiaires
      for (let q = 0; q < M; q++) {
        const i0 = q * st, i1 = q + 1 < M ? (q + 1) * st : N
        const e0 = e[i0], e1 = e[i1 % N]
        for (let i = i0 + 1; i < i1; i++) { const u = (i - i0) / (i1 - i0); e[i] = Math.max(-L[i], Math.min(Rr[i], e0 + (e1 - e0) * u)) }
      }
      upd()
    }
  }
  // courbure
  const k = new Float64Array(N), W = 4
  for (let i = 0; i < N; i++) {
    const a = (i - W + N) % N, b = (i + W) % N
    const ax = x[i] - x[a], az = z[i] - z[a], bx = x[b] - x[i], bz = z[b] - z[i]
    const cr = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(x[b] - x[a], z[b] - z[a])
    k[i] = 2 * cr / Math.max(1e-6, la * lb * lc)
  }
  const ks = new Float64Array(N)
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -3; j <= 3; j++) s += k[(i + j + N) % N]; ks[i] = s / 7 }
  // profil de vitesse
  const m = W11.massMin + W11.fuelQuali, g = 9.81, rho = W11.rho
  const ClA = W11.ClA, CdA = W11.CdA
  // adhérence longitudinale relative (profil calé à l'origine pour muX = 0,78) : freinage et traction suivent le pneu
  const kx = W11.tyre.muX / 0.78
  const vmax = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const kk = Math.abs(ks[i])
    // capacité latérale ajustée sur le skidpad du modèle (tests/_skid.ts) : muM mécanique + muA aéro, × marge mu
    const den = m * kk - mu * MU_A * 0.5 * rho * ClA
    vmax[i] = den <= 0 ? 100 : Math.min(100, Math.sqrt(mu * MU_M * g * m / den))
  }
  const ds = t.ds, v = Float64Array.from(vmax)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N * 1.2; i++) { // accélération
      const a = i % N, b = (i + 1) % N, va = v[a]
      const q = 0.5 * rho * va * va
      const p = profilePower(va)
      const fTrac = Math.min(p * W11.driveEff / Math.max(va, 5), kx * mu * (MU_M * m * g * 0.55 + MU_A * q * ClA * 0.6))
      // ellipse de friction : la part latérale consomme l'adhérence disponible
      const latA = va * va * Math.abs(ks[a]), latMax = mu * (MU_M * g + MU_A * q * ClA / m)
      const ell = Math.sqrt(Math.max(0.05, 1 - (latA / latMax) ** 2))
      const acc = (Math.min(fTrac, kx * mu * (MU_M * m * g * 0.55 + MU_A * q * ClA * 0.6) * ell) - q * CdA) / m
      v[b] = Math.min(v[b], Math.sqrt(Math.max(0, va * va + 2 * acc * ds)))
    }
    for (let i = Math.floor(N * 1.2); i > 0; i--) { // freinage
      const b = i % N, a = (i - 1) % N, vb = v[b]
      const q = 0.5 * rho * vb * vb
      const latB = vb * vb * Math.abs(ks[b]), latMaxB = mu * (MU_M * g + MU_A * q * ClA / m)
      const ellB = Math.sqrt(Math.max(0.03, 1 - (latB / latMaxB) ** 2))
      const dec = (kx * mu * 0.93 * (MU_M * m * g + MU_A * q * ClA) * ellB + q * CdA) / m
      v[a] = Math.min(v[a], Math.sqrt(vb * vb + 2 * dec * ds))
    }
  }
  return { x, z, e, k: ks, v, N, ds, venue }
}

/** Lot 8 C — profil de vitesse générique (même méthode que ci-dessus) pour une voiture quelconque : adversaires IA
 *  (paramètres 2020 de leur équipe), safety car (voiture de route). `drs` : indices où l'aileron est ouvert (traînée × drsCd). */
export interface ProfileCar { m: number; ClA: number; CdA: number; power: (v: number) => number; muM?: number; muA?: number; vCap?: number; tracFrac?: number; brakeK?: number }
export function speedProfile(t: TrackSurface, Ln: RacingLine, P: ProfileCar, mu = 1, drs?: Uint8Array, drsCd = 0.84): Float64Array {
  const N = Ln.N, g = 9.81, rho = W11.rho, m = P.m, ClA = P.ClA, muM = P.muM ?? W11.profileMuM, muA = P.muA ?? W11.profileMuA, kx = W11.tyre.muX / 0.78
  const tf = P.tracFrac ?? 0.55, bk = P.brakeK ?? 0.93, cap = P.vCap ?? 100, ks = Ln.k
  const cd = (i: number) => drs && drs[i] ? P.CdA * drsCd : P.CdA
  const v = new Float64Array(N)
  const road=Ln.road
  for (let i = 0; i < N; i++) {
    const kk = Math.abs(ks[i]), den = m * kk - mu * muA * 0.5 * rho * ClA
    const lateral = g*(mu*muM+(road?.roll[i]??0))
    v[i] = den <= 0 ? cap : Math.min(cap, Math.sqrt(Math.max(0,lateral) * m / den))
    // Measured corner envelope is a guardrail, not a prescribed lap time.
    // Never force qualifying speed through traffic or in the rain.
    if(road && road.pace[i]>0 && road.pedal[i]!==Pedal.flat && kk>.004)
      v[i]=Math.min(v[i],road.pace[i]*1.09+2)
  }
  const ds = t.ds
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N * 1.2; i++) {
      const a = i % N, b = (i + 1) % N, va = v[a], q = 0.5 * rho * va * va
      const grip = kx * mu * (muM * m * g * tf + muA * q * ClA * 0.6)
      const latA = va * va * Math.abs(ks[a]), latMax = mu * (muM * g + muA * q * ClA / m)
      const ell = Math.sqrt(Math.max(0.05, 1 - (latA / latMax) ** 2))
      const acc = (Math.min(P.power(va) / Math.max(va, 5), grip * ell) - q * cd(a)) / m - g*(road?.grade[a]??0)
      v[b] = Math.min(v[b], Math.sqrt(Math.max(0, va * va + 2 * acc * ds)))
    }
    for (let i = Math.floor(N * 1.2); i > 0; i--) {
      const b = i % N, a = (i - 1) % N, vb = v[b], q = 0.5 * rho * vb * vb
      const latB = vb * vb * Math.abs(ks[b]), latMaxB = mu * (muM * g + muA * q * ClA / m)
      const ellB = Math.sqrt(Math.max(0.03, 1 - (latB / latMaxB) ** 2))
      const dec=(kx * mu * bk * (muM * m * g + muA * q * ClA) * ellB + q * cd(b)) / m + g*(road?.grade[b]??0)
      v[a] = Math.min(v[a], Math.sqrt(Math.max(0,vb * vb + 2 * dec * ds)))
    }
  }
  return v
}
/** temps au tour d'un profil (s) */
export function profileLapTime(v: Float64Array | number[], ds: number) { let T = 0; for (let i = 0; i < v.length; i++) T += ds / Math.max(1, v[i]); return T }
