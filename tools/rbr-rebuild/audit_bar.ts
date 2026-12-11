import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/wt_rbr/source/game/src/track/surface.ts'
import { Barriers, drivableBlockers } from '/workspace/f1-game/wt_rbr/source/game/src/track/barriers.ts'
const G = process.env.SITE ?? '/workspace/f1-game/rbr9/site/'
const dirs: Record<string, string> = { spa: 'track', monza: 'track_monza', barcelona: 'track_barcelona', sepang: 'track_sepang', silverstone: 'track_silverstone', marina: 'track_marina', redbull: 'track_redbull', bahrain: 'track_bahrain', hungaroring: 'track_hungaroring', interlagos: 'track_interlagos', imola: 'track_imola_2024', albertpark: 'track_albert_park_2018', nurburgring: 'track_nurburgring', shanghai: 'track_shanghai', yas: 'track_yas', magnycours: 'track_magnycours', montreal: 'track_montreal' }
for (const [c, d] of Object.entries(dirs)) { if (process.argv[2] && process.argv[2] !== c) continue
  const meta = JSON.parse(readFileSync(G + d + '/surface.json', 'utf8')), bin = readFileSync(G + d + '/surface.bin')
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  if (!existsSync(G + d + '/barriers.bin')) { console.log(c, 'pas de barriers.bin'); continue }
  const bb = readFileSync(G + d + '/barriers.bin'), ab = bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)
  const B = new Barriers(ab)
  const pit = existsSync(G + d + '/pitlane.json') ? JSON.parse(readFileSync(G + d + '/pitlane.json', 'utf8')) : null
  const blk = drivableBlockers(B, t, pit)
  // regroupe par abscisse
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
  const where: string[] = []
  const ss: number[] = []
  for (const k of blk) { t.sample((B.S[k * 4] + B.S[k * 4 + 2]) / 2, (B.S[k * 4 + 1] + B.S[k * 4 + 3]) / 2, -1, smp); ss.push(Math.round(smp.s)); where.push(Math.round(smp.s) + ':' + smp.d.toFixed(1) + ':' + B.K[k]) }
  ss.sort((a, b) => a - b); const groups: string[] = []; let g0 = -1e9, gl = -1e9, n = 0
  for (const s of ss) { if (s - gl > 15) { if (n) groups.push(`${g0}-${gl}(${n})`); g0 = s; n = 0 } gl = s; n++ } if (n) groups.push(`${g0}-${gl}(${n})`)
  console.log(c, 'segments', B.n, 'bloquants', blk.size, groups.join(' '))
}
