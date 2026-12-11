import { readFileSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
const O = '/workspace/f1-game/cf/overlay/track_interlagos/', G = '/workspace/f1-game/ghp/track_interlagos/'
const meta = JSON.parse(readFileSync(G + 'surface.json', 'utf8')), buf = readFileSync(O + 'surface.bin')
const t = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const P = JSON.parse(readFileSync(O + 'pitlane.json', 'utf8'))
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
let cum = 0, hint = -1
for (let i = 0; i < P.x.length - 1; i++) { const L = Math.hypot(P.x[i + 1] - P.x[i], P.z[i + 1] - P.z[i])
  for (let u = 0; u < L; u += 0.5) { const s = cum + u; if (s < 776 && s > 772 || (s > 779 && s < 784)) { const x = P.x[i] + (P.x[i + 1] - P.x[i]) * u / L, z = P.z[i] + (P.z[i + 1] - P.z[i]) * u / L
      t.sample(x, z, hint, smp); hint = smp.i; console.log(s.toFixed(1), smp.h.toFixed(3), smp.i, smp.d.toFixed(2), smp.s.toFixed(2)) } }
  cum += L }
