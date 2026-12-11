// où sont les bosses (s, d, amplitude, hauteurs autour) dans une fenêtre de s
import { readFileSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/wt_rbr/source/game/src/track/surface.ts'
const G = process.env.SITE ?? '/workspace/f1-game/rbr9/site/'
const [s0, s1] = process.argv.slice(2).map(Number), TH = +(process.env.TH ?? 0.015)
const meta = JSON.parse(readFileSync(G + 'track_redbull/surface.json', 'utf8')), bin = readFileSync(G + 'track_redbull/surface.bin')
const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
const DM = +(process.env.DM ?? 25)
for (let dd = -DM; dd <= DM; dd += 1) {
  let h0 = NaN, h1 = NaN; const out: string[] = []
  for (let s = s0; s < s1; s += 0.5) {
    const i = Math.floor(s / t.ds) % t.N, fr = s / t.ds - Math.floor(s / t.ds), i1 = (i + 1) % t.N
    const cx = t.cx[i] + (t.cx[i1] - t.cx[i]) * fr, cz = t.cz[i] + (t.cz[i1] - t.cz[i]) * fr
    t.sample(cx - t.tz[i] * dd, cz + t.tx[i] * dd, -1, smp)
    if (smp.type === 0) { h0 = h1 = NaN; continue }
    const a = Math.abs(smp.h - 2 * h1 + h0)
    if (a > TH) out.push(`${s}:${(a * 100).toFixed(0)}cm/t${smp.type}`)
    h0 = h1; h1 = smp.h
  }
  if (out.length) console.log('d', dd, out.slice(0, 14).join(' '))
}
