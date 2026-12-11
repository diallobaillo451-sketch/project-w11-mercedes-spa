// rebonds (2) : ondulations 1–20 m (résonance des suspensions) — h(s) le long de lignes parallèles, pas 0,25 m ;
// résidu = h − moyenne glissante 24 m ; on rapporte l'écart-type et les pires zones (piste : asphalte seul)
import { readFileSync, existsSync } from 'node:fs'
import { TrackSurface } from '/workspace/f1-game/repo/wt_cf/source/game/src/track/surface.ts'
import { DIRS } from './pitaudit_dirs.ts'
const G = '/workspace/f1-game/ghp/', O = '/workspace/f1-game/cf/overlay/'
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]
for (const [c, d] of Object.entries(DIRS)) {
  if (only && only !== c) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), bin = readFileSync(f(d, 'surface.bin'))
  const t = new TrackSurface(meta, new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2))
  const smp = { h: 0, nx: 0, ny: 1, nz: 0, type: 0, s: 0, d: 0, i: -1 }
  const st = 0.25, M = Math.floor(t.length / st), W = 48
  let sum = 0, cnt = 0; const zone = new Map<number, number>(); let worst = 0, ws = 0
  // latéral : marche entre lignes voisines (roulis)
  for (const dd of [-4, -2, 0, 2, 4]) {
    const h = new Float64Array(M), ok = new Uint8Array(M); let hint = -1
    for (let m = 0; m < M; m++) {
      const s = m * st, i = Math.floor(s / t.ds) % t.N, fr = s / t.ds - Math.floor(s / t.ds), i1 = (i + 1) % t.N
      if (Math.abs(dd) > (dd < 0 ? t.wl[i] : t.wr[i]) - 1) continue
      const x = t.cx[i] + (t.cx[i1] - t.cx[i]) * fr - t.tz[i] * dd, z = t.cz[i] + (t.cz[i1] - t.cz[i]) * fr + t.tx[i] * dd
      t.sample(x, z, hint, smp); hint = smp.i; if (smp.type === 1) { h[m] = smp.h; ok[m] = 1 }
    }
    // moyenne glissante (fenêtre ±W) sur les points valides
    const P = new Float64Array(M + 1), Q = new Float64Array(M + 1)
    for (let m = 0; m < M; m++) { P[m + 1] = P[m] + (ok[m] ? h[m] : 0); Q[m + 1] = Q[m] + ok[m] }
    for (let m = W; m < M - W; m++) { if (!ok[m] || Q[m + W + 1] - Q[m - W] < W * 1.6) continue
      const mean = (P[m + W + 1] - P[m - W]) / (Q[m + W + 1] - Q[m - W]), r = h[m] - mean
      sum += r * r; cnt++; const a = Math.abs(r); if (a > 0.03) { const k = Math.round(m * st / 50) * 50; zone.set(k, (zone.get(k) ?? 0) + 1) }
      if (a > worst) { worst = a; ws = m * st } }
  }
  const top = [...zone.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(' ')
  console.log(c.padEnd(12), `σ ${(Math.sqrt(sum / cnt) * 1000).toFixed(1)} mm · pire ${(worst * 100).toFixed(1)} cm @${Math.round(ws)} · >3 cm : ${top}`)
}
