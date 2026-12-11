import { readFileSync } from 'node:fs'
const R = '/workspace/f1-game/wt_rbr/source/game/src/'
const { TrackSurface } = await import(R + 'track/surface.ts')
const G = '/workspace/f1-game/rbr9/site/track_redbull/'
const meta = JSON.parse(readFileSync(G + 'surface.json', 'utf8')), buf = readFileSync(G + 'surface.bin')
const t = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const [sA, dA, sB, dB] = process.argv.slice(2).map(Number)
const W = (s: number, d: number) => { const u = s / t.ds, i = Math.floor(u), f = u - i, i1 = i + 1
  const cx = t.cx[i] + (t.cx[i1] - t.cx[i]) * f, cz = t.cz[i] + (t.cz[i1] - t.cz[i]) * f
  let tx = t.tx[i] + (t.tx[i1] - t.tx[i]) * f, tz = t.tz[i] + (t.tz[i1] - t.tz[i]) * f; const n = Math.hypot(tx, tz); tx /= n; tz /= n
  return [cx - tz * d, cz + tx * d] }
const [ax, az] = W(sA, dA), [bx, bz] = W(sB, dB); const smp: any = { i: -1 }
const NS = +(process.env.NS ?? 80), EV = +(process.env.EV ?? 2); for (let k = 0; k <= NS; k++) { t.sample(ax + (bx - ax) * k / NS, az + (bz - az) * k / NS, -1, smp); if (k % EV == 0) console.log(k, 's', smp.s.toFixed(1), 'd', smp.d.toFixed(1), 'h', smp.h.toFixed(3), 't', smp.type, 'ny', smp.ny.toFixed(3)) }
