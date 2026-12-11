import { readFileSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { Barriers } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/barriers.ts'
const [d, s0, d0] = [process.argv[2], +process.argv[3], +process.argv[4]]
const G = '/workspace/f1-game/ghp/' + d + '/', O = '/workspace/f1-game/cf/overlay/' + d + '/'
const meta = JSON.parse(readFileSync(G + 'surface.json', 'utf8')), buf = readFileSync(G + 'surface.bin')
const t = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const bb = readFileSync(O + 'barriers.bin'), B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const c = t.centre(s0), x = c.x - c.tz * d0, z = c.z + c.tx * d0
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
const [a, b] = B.cell(x, z); const out: string[] = []
for (let q = a; q < b; q++) { const k = B.idx[q]; const mx = (B.S[k * 4] + B.S[k * 4 + 2]) / 2, mz = (B.S[k * 4 + 1] + B.S[k * 4 + 3]) / 2; if (Math.hypot(mx - x, mz - z) > 4) continue; t.sample(mx, mz, c.i, smp); out.push(`s${smp.s.toFixed(1)} d${smp.d.toFixed(2)} t${smp.type}`) }
console.log(out.sort().join('\n'))
