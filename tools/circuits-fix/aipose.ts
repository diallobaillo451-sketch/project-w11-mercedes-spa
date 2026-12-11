// circuits-fix : rebonds des voitures IA (pose cinématique) — voiture fictive sur la ligne centrale décalée (d = −3, 0, +3)
// à 60 m/s, image à 60 Hz : variation d'assiette (° par image, σ) et accélération verticale apparente (σ, m/s²).
// MODE=1 : point unique (v34) · MODE=4 : plan des 4 roues (correctif)
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { DIRS } from './pitaudit_dirs.ts'
const G = '/workspace/f1-game/ghp/', O = '/workspace/f1-game/cf/overlay/'
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]?.split(','), MODE = +(process.env.MODE ?? 1), V = +(process.env.V ?? 60)
for (const [c, d] of Object.entries(DIRS)) {
  if (only && !only.includes(c)) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), buf = readFileSync(f(d, 'surface.bin'))
  const t = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  const sm = [0, 1, 2, 3, 4].map(() => ({ h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }))
  let sa = 0, sy = 0, n = 0
  for (const dd of [-3, 0, 3]) {
    let pn: number[] | null = null, y0 = NaN, y1 = NaN
    for (let s = 0; s < t.length; s += V / 60) {
      const cc = t.centre(s), rx = -cc.tz, rz = cc.tx, x = cc.x + rx * dd, z = cc.z + rz * dd, hx = cc.tx, hz = cc.tz
      let y: number, N: number[]
      if (MODE === 1) { const g = t.sample(x, z, cc.i, sm[0]); y = g.h; N = [g.nx, g.ny, g.nz] }
      else { const g0 = t.sample(x, z, cc.i, sm[0]).h
        const q = (k: number, px: number, pz: number) => { const g = t.sample(px, pz, cc.i, sm[k]); return (g.type === 0 || g.type === 7 || Math.abs(g.h - g0) > 0.35) ? g0 : g.h }
        const F = q(1, x + hx * 1.8, z + hz * 1.8), B = q(2, x - hx * 1.8, z - hz * 1.8), L = q(3, x - rx * 0.8, z - rz * 0.8), R = q(4, x + rx * 0.8, z + rz * 0.8)
        y = (F + B + L + R) / 4; const ax = hx * 3.6, ay = F - B, az = hz * 3.6, bx = rx * 1.6, by = R - L, bz = rz * 1.6
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz } const l = Math.hypot(nx, ny, nz); N = [nx / l, ny / l, nz / l] }
      if (pn) { const dot = Math.min(1, pn[0] * N[0] + pn[1] * N[1] + pn[2] * N[2]), a = Math.acos(dot) * 180 / Math.PI; sa += a * a }
      if (!isNaN(y0)) { const acc = (y - 2 * y1 + y0) * 3600; sy += acc * acc; n++; if (process.env.DBG && Math.abs(acc) > 300) console.log(" pic", dd, s.toFixed(0), acc.toFixed(0), y.toFixed(2), y1.toFixed(2), y0.toFixed(2)) }
      pn = N; y0 = y1; y1 = y
    }
  }
  console.log(c.padEnd(12), `MODE ${MODE} · assiette σ ${Math.sqrt(sa / n).toFixed(3)} °/image · a_vert σ ${Math.sqrt(sy / n).toFixed(1)} m/s²`)
}
