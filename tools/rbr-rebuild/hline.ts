// profil de hauteur du sol (TrackSurface du jeu) le long d'une ligne d = const
import { readFileSync, existsSync } from 'node:fs'
const R = '/workspace/f1-game/wt_rbr/source/game/src/'
const { TrackSurface, newSample } = await import(R + 'track/surface.ts')
const [dir, s0, s1, dd] = process.argv.slice(2)
const O = '/workspace/f1-game/rbr9/site/' + dir + '/', G = '/workspace/f1-game/rbr9/site/' + dir + '/'
const f = (n: string) => existsSync(O + n) ? O + n : G + n
const meta = JSON.parse(readFileSync(f('surface.json'), 'utf8')), buf = readFileSync(f('surface.bin'))
const tr = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const tmp = newSample(); let hint = -1, prev = NaN, pp = NaN
for (let s = +s0; s <= +s1; s += 0.25) { const c = tr.centre(s), x = c.x - c.tz * +dd, z = c.z + c.tx * +dd
  const sm = tr.sample(x, z, hint, tmp); hint = sm.i
  const d2 = sm.h - 2 * prev + pp; if (Math.abs(d2) > 0.004 || Math.round(s * 4) % 8 === 0) console.log(s.toFixed(2), 'h', sm.h.toFixed(3), 'i', sm.i, 'type', sm.type, 'd2', (d2 * 100).toFixed(2)); pp = prev; prev = sm.h }
