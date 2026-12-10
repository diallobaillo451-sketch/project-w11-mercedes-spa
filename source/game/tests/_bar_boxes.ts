// petits objets de barrière isolés (composantes connexes ≤ 12 segments, emprise ≤ 12 m) près de la piste : « obstacles carrés »
import { readFileSync } from 'node:fs'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
const c = process.env.C!, dir = '/workspace/w11-site/' + c + '/', meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
const S = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
const bb = readFileSync(dir + 'barriers.bin'), B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const n = B.n, par = Array.from({ length: n }, (_, i) => i), find = (a: number): number => par[a] === a ? a : (par[a] = find(par[a]))
const m = new Map<string, number[]>(), key = (x: number, z: number) => Math.round(x / 0.15) + ',' + Math.round(z / 0.15)
for (let k = 0; k < n; k++) { if (B.S[k * 4] > 1e6) continue; for (const [x, z] of [[B.S[k * 4], B.S[k * 4 + 1]], [B.S[k * 4 + 2], B.S[k * 4 + 3]]]) { const q = key(x, z); const l = m.get(q); if (l) l.push(k); else m.set(q, [k]) } }
for (const l of m.values()) for (let i = 1; i < l.length; i++) par[find(l[i])] = find(l[0])
const comp = new Map<number, number[]>(); for (let k = 0; k < n; k++) { if (B.S[k * 4] > 1e6) continue; const r = find(k); const l = comp.get(r); if (l) l.push(k); else comp.set(r, [k]) }
const smp = newSample(); const out: string[] = []
for (const l of comp.values()) { if (l.length > 12) continue
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const k of l) for (const o of [0, 2]) { x0 = Math.min(x0, B.S[k * 4 + o]); x1 = Math.max(x1, B.S[k * 4 + o]); z0 = Math.min(z0, B.S[k * 4 + o + 1]); z1 = Math.max(z1, B.S[k * 4 + o + 1]) }
  if (x1 - x0 > 12 || z1 - z0 > 12) continue
  S.sample((x0 + x1) / 2, (z0 + z1) / 2, -1, smp); const e = smp.d < 0 ? S.wl[smp.i] : S.wr[smp.i]
  if (Math.abs(smp.d) < e + (+(process.env.MARG ?? 6))) out.push(`s ${smp.s.toFixed(0)} d ${smp.d.toFixed(1)} (bord ${e.toFixed(1)}) segs ${l.length} emprise ${(x1 - x0).toFixed(1)}x${(z1 - z0).toFixed(1)} kind ${B.K[l[0]]}`) }
out.sort((a, b) => Number(a.split(' ')[1]) - Number(b.split(' ')[1])); console.log(c, out.length); console.log(out.join('\n'))
