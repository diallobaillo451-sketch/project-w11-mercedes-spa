// circuits-fix : rebonds — surface physique (hauteurs lissées comme dans le jeu), lignes parallèles tous les 1 m sur la
// largeur roulable, pas 0,5 m : dérivée seconde |h(s+½)−2h(s)+h(s−½)| > seuil → « bosse » (excite les amortisseurs)
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { DIRS } from './pitaudit_dirs.ts'
const G = '/workspace/f1-game/ghp/', O = '/workspace/f1-game/cf/overlay/'
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2], TH = +(process.env.TH ?? 0.015)
for (const [c, d] of Object.entries(DIRS)) {
  if (only && only !== c) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), bin = readFileSync(f(d, 'surface.bin'))
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
  let n = 0, tot = 0; const hot = new Map<number, number>(); let worst = 0
  for (let dd = -12; dd <= 12; dd += 1) {
    let hint = -1, h0 = NaN, h1 = NaN
    for (let s = 0; s < t.length; s += 0.5) {
      const i = Math.floor(s / t.ds) % t.N, fr = s / t.ds - Math.floor(s / t.ds), i1 = (i + 1) % t.N
      const lim = dd < 0 ? t.wl[i] - 0.3 : t.wr[i] - 0.3
      if (Math.abs(dd) > lim) { h0 = h1 = NaN; continue }
      const cx = t.cx[i] + (t.cx[i1] - t.cx[i]) * fr, cz = t.cz[i] + (t.cz[i1] - t.cz[i]) * fr
      const x = cx - t.tz[i] * dd, z = cz + t.tx[i] * dd
      t.sample(x, z, hint, smp); hint = smp.i
      if (smp.type !== 1 && smp.type !== 2 && smp.type !== 3) { h0 = h1 = NaN; continue }
      const h = smp.h
      if (!isNaN(h0)) { const a = Math.abs(h - 2 * h1 + h0); tot++; if (a > TH) { n++; worst = Math.max(worst, a); const k = Math.round(s / 50) * 50; hot.set(k, (hot.get(k) ?? 0) + 1) } }
      h0 = h1; h1 = h
    }
  }
  const top = [...hot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}:${v}`).join(' ')
  console.log(c.padEnd(12), `bosses ${n} / ${tot} (${(n / tot * 1000).toFixed(2)}‰) pire ${(worst * 100).toFixed(1)} cm · zones ${top}`)
}
