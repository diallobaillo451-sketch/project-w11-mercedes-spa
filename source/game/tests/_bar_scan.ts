import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { TrackSurface, newSample } from '../src/track/surface.ts'
import { Barriers, cleanTrackBarriers, drivableBlockers } from '../src/track/barriers.ts'
const site = '/workspace/w11-site/', res: Record<string, unknown> = {}
for (const c of ['track', 'track_yas', 'track_monza', 'track_silverstone', 'track_shanghai', 'track_albert_park_2018', 'track_interlagos', 'track_sepang', 'track_bahrain', 'track_imola_2024', 'track_hungaroring', 'track_nurburgring', 'track_marina', 'track_barcelona', 'track_redbull']) {
  const dir = site + c + '/'; if (!existsSync(dir + 'barriers.bin')) { console.log(c, 'pas de barriers.bin'); continue }
  const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), raw = readFileSync(dir + 'surface.bin')
  const S = new TrackSurface(meta, new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2))
  const bb = readFileSync(dir + 'barriers.bin'), mk = () => new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  const B = mk(), pit = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null, blk = drivableBlockers(B, S, pit), old = cleanTrackBarriers(mk(), S)
  const smp = newSample(), list: number[][] = []
  for (const k of blk) { const x = (B.S[k * 4] + B.S[k * 4 + 2]) / 2, z = (B.S[k * 4 + 1] + B.S[k * 4 + 3]) / 2; S.sample(x, z, -1, smp); list.push([Math.round(smp.s), +smp.d.toFixed(1), B.K[k], +(Math.abs(smp.d) - (smp.d < 0 ? S.wl[smp.i] : S.wr[smp.i])).toFixed(1)]) }
  list.sort((a, b) => a[0] - b[0])
  const groups: string[] = []; let g0 = -99, gs = 0, n = 0
  for (const l of list) { if (l[0] - g0 > 15) { if (n) groups.push(`${gs}-${g0}(${n})`); gs = l[0]; n = 0 } g0 = l[0]; n++ } if (n) groups.push(`${gs}-${g0}(${n})`)
  console.log(c, 'segments', B.n, 'ancien critère', old, 'bloquants', blk.size, groups.join(' '))
  res[c] = list
}
writeFileSync('/workspace/w11-work/barscan.json', JSON.stringify(res))
