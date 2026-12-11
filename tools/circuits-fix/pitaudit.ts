// circuits-fix : accès aux stands, 17 circuits — le long de la voie rapide et de la voie de travail (pas 1 m) :
// sol hors piste (0 vide, 7 objet/mur), marches de hauteur > 0,12 m, segments de barrière à < 1,1 m (collision certaine)
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { Barriers } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/barriers.ts'
const G = '/workspace/f1-game/ghp/', O = '/workspace/f1-game/cf/overlay/'
export const DIRS: Record<string, string> = { spa: 'track', monza: 'track_monza', barcelona: 'track_barcelona', sepang: 'track_sepang', silverstone: 'track_silverstone', marina: 'track_marina', redbull: 'track_redbull', bahrain: 'track_bahrain', hungaroring: 'track_hungaroring', interlagos: 'track_interlagos', imola: 'track_imola_2024', albertpark: 'track_albert_park_2018', nurburgring: 'track_nurburgring', shanghai: 'track_shanghai', yas: 'track_yas', magnycours: 'track_magnycours', montreal: 'track_montreal' }
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]
for (const [c, d] of Object.entries(DIRS)) {
  if (only && only !== c) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), bin = readFileSync(f(d, 'surface.bin'))
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  if (!existsSync(f(d, 'pitlane.json'))) { console.log(c.padEnd(12), 'PAS DE VOIE DES STANDS'); continue }
  const P = JSON.parse(readFileSync(f(d, 'pitlane.json'), 'utf8')) as { x: number[]; z: number[]; s: number[]; d: number[] }
  let B: Barriers | null = null
  if (existsSync(f(d, 'barriers.bin'))) { const bb = readFileSync(f(d, 'barriers.bin')); B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)) }
  const n = P.x.length, mid = Math.floor(n / 2), ws = Math.sign(P.d[mid] || 1) || 1
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
  const segd = (px: number, pz: number) => { if (!B) return 1e9; const [a, b] = B.cell(px, pz); let m = 1e9
    for (let q = a; q < b; q++) { const k = B.idx[q], S = B.S, ax = S[k * 4], az = S[k * 4 + 1], bx = S[k * 4 + 2], bz = S[k * 4 + 3]; if (ax > 1e6) continue
      const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1e-9, u = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / L)), dx = ax + vx * u - px, dz = az + vz * u - pz; m = Math.min(m, Math.hypot(dx, dz)) }
    return m }
  const rep: string[] = []
  for (const lane of ['fast', 'work'] as const) {
    let bad = 0, jump = 0, hit = 0, hint = -1, ph = NaN, pdh = NaN; const where: number[] = []
    let cum = 0, carry = 0
    for (let i = 0; i < n - 1; i++) {
      const L = Math.hypot(P.x[i + 1] - P.x[i], P.z[i + 1] - P.z[i]), tx = (P.x[i + 1] - P.x[i]) / L, tz = (P.z[i + 1] - P.z[i]) / L
      // la voie de travail n'existe que dans la zone centrale (entre 20 % et 80 % du chemin)
      if (lane === 'work' && (i < n * 0.2 || i > n * 0.8)) { cum += L; carry = 0; ph = NaN; pdh = NaN; continue }
      let u = carry
      for (; u < L; u += 1) {
        let x = P.x[i] + tx * u, z = P.z[i] + tz * u
        if (lane === 'work') { x += ws * 2.7 * -tz; z += ws * 2.7 * tx }
        t.sample(x, z, hint, smp); hint = smp.i
        const bd = smp.type === 0 || smp.type === 7, dh = isNaN(ph) ? NaN : smp.h - ph, jd = !isNaN(pdh) && !isNaN(dh) && Math.abs(dh - pdh) > 0.07, hd = segd(x, z) < 1.1
        if (process.env.DBG && jd) console.log(lane, Math.round(cum + u), (dh - pdh).toFixed(2), smp.type, smp.d.toFixed(1))
        if (bd) bad++; if (jd) jump++; if (hd) hit++
        if ((bd || jd || hd) && (where.length === 0 || cum + u - where[where.length - 1] > 15)) where.push(Math.round(cum + u))
        ph = smp.h; pdh = dh
      }
      carry = u - L; cum += L
    }
    rep.push(`${lane}: sol✗ ${bad} marches ${jump} barrières ${hit}` + (where.length ? ` @${where.slice(0, 8).join(',')}` : ''))
  }
  console.log(c.padEnd(12), `${n} pts`, rep.join(' | '))
}
