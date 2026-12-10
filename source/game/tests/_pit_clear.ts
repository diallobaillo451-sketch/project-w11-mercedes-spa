// Dégagement aux barrières le long d'un chemin des stands de Yas : node tests/_pit_clear.ts [pitlane.json|pitlane_tunnel.json] → indice:s/d/dégagement (m)
import { readFileSync } from 'node:fs'
import { Barriers } from '../src/track/barriers.ts'
const dir = 'public/track_yas/'
const bb = readFileSync(dir + 'barriers.bin'); const B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const P = JSON.parse(readFileSync(dir + (process.argv[2] || 'pitlane.json'), 'utf8'))
const out: string[] = []
for (let i = 0; i < P.x.length; i += +(process.env.STEP || 4)) { const x = P.x[i], z = P.z[i]; let m = 99; const [a, b] = B.cell(x, z)
  for (let j = a; j < b; j++) { const k = B.idx[j] * 4, ax = B.S[k], az = B.S[k + 1], dx = B.S[k + 2] - ax, dz = B.S[k + 3] - az; const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-12, dx * dx + dz * dz))); m = Math.min(m, Math.hypot(x - ax - u * dx, z - az - u * dz)) }
  out.push(`${i}:${P.s[i]}/${P.d[i]}/${m.toFixed(1)}`) }
console.log(out.join(' '))
