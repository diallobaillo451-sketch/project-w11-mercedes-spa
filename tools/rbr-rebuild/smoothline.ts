// profil du sol physique le long de lignes MONDE lisses (normale interpolée entre stations) : dérivée seconde par pas de 0,5 m
// SURF=new → projection continue (surface_newproj.ts) ; sinon surface.ts du jeu
import { readFileSync } from 'node:fs'
const R = '/workspace/f1-game/wt_rbr/source/game/src/'
const { TrackSurface } = await import(process.env.SURF === 'old' ? './surface_old.ts' : R + 'track/surface.ts')
const G = process.env.SITE ?? '/workspace/f1-game/rbr9/site/'
const [s0, s1, da, db] = process.argv.slice(2).map(Number), TH = +(process.env.TH ?? 0.015)
const meta = JSON.parse(readFileSync(G + 'track_redbull/surface.json', 'utf8')), bin = readFileSync(G + 'track_redbull/surface.bin')
const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
let n = 0, tot = 0, worst = 0; const hot = new Map<number, number>()
for (let dd = da; dd <= db; dd += 1) {
  let h0 = NaN, h1 = NaN, hint = -1, mx = 0, ms = 0
  for (let s = s0; s < s1; s += 0.5) {
    const u = s / t.ds, i = Math.floor(u) % t.N, f = u - Math.floor(u), i1 = (i + 1) % t.N
    const cx = t.cx[i] + (t.cx[i1] - t.cx[i]) * f, cz = t.cz[i] + (t.cz[i1] - t.cz[i]) * f
    let tx = t.tx[i] + (t.tx[i1] - t.tx[i]) * f, tz = t.tz[i] + (t.tz[i1] - t.tz[i]) * f; const tn = Math.hypot(tx, tz); tx /= tn; tz /= tn
    t.sample(cx - tz * dd, cz + tx * dd, hint, smp); hint = smp.i
    if (smp.type === 0 || smp.type >= 4) { h0 = h1 = NaN; continue }
    if (!isNaN(h0)) { const a = Math.abs(smp.h - 2 * h1 + h0); tot++; if (a > mx) { mx = a; ms = s } if (a > TH) { n++; worst = Math.max(worst, a); const k = Math.round(s / 50) * 50; hot.set(k, (hot.get(k) ?? 0) + 1) } }
    h0 = h1; h1 = smp.h
  }
  if (process.env.V) console.log('d', dd, 'max', (mx * 100).toFixed(1), 'cm @', ms)
}
const top = [...hot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}:${v}`).join(' ')
console.log(process.env.SURF ?? 'jeu', `bosses ${n} / ${tot} (${(n / tot * 1000).toFixed(2)}‰) pire ${(worst * 100).toFixed(1)} cm · zones ${top}`)
