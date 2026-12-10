// exporte, pour les zones neutralisées, la grille de surface (types) et les segments de barrière proches (en coordonnées s, d)
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers, drivableBlockers } from '../src/track/barriers.ts'
const site = '/workspace/w11-site/', out: Record<string, unknown> = {}
for (const c of (process.env.C || 'track,track_yas,track_monza,track_shanghai,track_albert_park_2018,track_interlagos,track_barcelona').split(',')) {
  const dir = site + c + '/', meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
  const S = new TrackSurface(meta, new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
  const bb = readFileSync(dir + 'barriers.bin'), B = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const pit = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null
  const blk = drivableBlockers(B, S, pit), smp = newSample(), sm2 = newSample()
  const zones: number[] = []; for (const k of blk) { S.sample(B.S[k * 4], B.S[k * 4 + 1], -1, smp); if (!zones.some(z => Math.abs(z - smp.s) < 40)) zones.push(smp.s) }
  const Z = zones.sort((a, b) => a - b).map(s0 => { const i0 = Math.round(s0 / S.ds), grid: number[][] = []
    for (let i = i0 - 40; i <= i0 + 40; i++) { const ii = (i + S.N) % S.N, row: number[] = []; for (let j = 0; j < S.ND; j += 2) row.push(S.T[ii * S.ND + j]); grid.push(row) }
    const segs: number[][] = []
    for (let k = 0; k < B.n; k++) { const x1 = B.S[k * 4], z1 = B.S[k * 4 + 1]; S.sample(x1, z1, -1, smp); if (Math.abs(smp.s - s0) > 40 && Math.abs(Math.abs(smp.s - s0) - S.length) > 40) continue
      S.sample(B.S[k * 4 + 2], B.S[k * 4 + 3], smp.i, sm2); if (Math.abs(smp.d) > 30) continue; segs.push([smp.s, smp.d, sm2.s, sm2.d, B.K[k], blk.has(k) ? 1 : 0]) }
    const pp: number[][] = []; if (pit) for (let q = 0; q < pit.s.length; q++) if (Math.abs(pit.s[q] - s0) < 40) pp.push([pit.s[q], pit.d[q]])
    const ed: number[][] = []; for (let i = i0 - 40; i <= i0 + 40; i++) { const ii = (i + S.N) % S.N; ed.push([i * S.ds, -S.wl[ii], S.wr[ii]]) }
    return { s0, D0: S.D0, DS: S.DS * 2, ds: S.ds, i0, grid, segs, pit: pp, ed } })
  out[c] = Z; console.log(c, zones.map(Math.round).join(' '))
}
writeFileSync('/workspace/w11-work/bardump.json', JSON.stringify(out))
