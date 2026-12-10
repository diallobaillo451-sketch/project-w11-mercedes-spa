// carte d'une zone d'un circuit : types de surface (grille) + TOUS les segments de barrière actifs (s,d), pour repérer les murs invisibles
// usage : C=track_barcelona S0=0 S1=1800 npx tsx tests/_bar_map.ts → /workspace/w11-work/barzones2/<c>_<s0>_<s1>.json
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers, cleanTrackBarriers } from '../src/track/barriers.ts'
const c = process.env.C!, s0 = Number(process.env.S0 ?? 0), s1 = Number(process.env.S1 ?? 1500), dir = '/workspace/w11-site/' + c + '/'
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
const S = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
const bb = readFileSync(dir + 'barriers.bin'), B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
if (process.env.CLEAN) cleanTrackBarriers(B, S)
const smp = newSample(), sm2 = newSample(), grid: number[][] = [], segs: number[][] = [], ed: number[][] = []
for (let s = s0; s <= s1; s += 2) { const i = Math.round(s / S.ds) % S.N, row: number[] = []; for (let j = 0; j < S.ND; j += 4) row.push(S.T[i * S.ND + j]); grid.push(row); ed.push([s, -S.wl[i], S.wr[i]]) }
for (let k = 0; k < B.n; k++) { if (B.S[k * 4] > 1e6) continue; S.sample(B.S[k * 4], B.S[k * 4 + 1], -1, smp); if (smp.s < s0 - 20 || smp.s > s1 + 20) continue
  S.sample(B.S[k * 4 + 2], B.S[k * 4 + 3], smp.i, sm2); if (Math.abs(smp.d) > 45) continue; segs.push([smp.s, smp.d, sm2.s, sm2.d, B.K[k]]) }
writeFileSync(`/workspace/w11-work/barzones2/${c}_${s0}_${s1}.json`, JSON.stringify({ D0: S.D0, DS: S.DS * 4, s0, grid, segs, ed }))
console.log(c, 'segments', segs.length)
