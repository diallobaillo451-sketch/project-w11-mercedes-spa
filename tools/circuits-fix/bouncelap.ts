// circuits-fix : tour au pilote automatique (physique du jeu, 240 Hz) par circuit — rebonds et murs invisibles mesurés :
// accélération verticale de caisse (σ, pires zones), vitesse de débattement des suspensions, roues décollées,
// contacts barrière (s, d, type) alors que la voiture suit la ligne de course.
import { existsSync, readFileSync } from 'node:fs'
const R = '/workspace/f1-game/repo/wt_cf/source/game/src/'
const { Vehicle } = await import(R + 'physics/vehicle.ts')
const { TrackSurface } = await import(R + 'track/surface.ts')
const { Barriers } = await import(R + 'track/barriers.ts')
const { buildRacingLine } = await import(R + 'track/racingLine.ts')
const { Autopilot } = await import(R + 'physics/autopilot.ts')
import { DIRS } from './pitaudit_dirs.ts'
const G = '/workspace/f1-game/ghp/', O = process.env.NOOV ? '/nonexistent/' : '/workspace/f1-game/cf/overlay/'
const f = (d: string, n: string) => existsSync(O + d + '/' + n) ? O + d + '/' + n : G + d + '/' + n
const only = process.argv[2]?.split(',')
for (const [c, d] of Object.entries(DIRS)) {
  if (only && !only.includes(c)) continue
  const meta = JSON.parse(readFileSync(f(d, 'surface.json'), 'utf8')), buf = readFileSync(process.env.NOSURF ? G + d + '/surface.bin' : f(d, 'surface.bin'))
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
  if (existsSync(f(d, 'barriers.bin'))) { const bb = readFileSync(f(d, 'barriers.bin')); track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength)) }
  const line = buildRacingLine(track, 0, 1.35)
  const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
  const ap = new Autopilot(line, +(process.env.PACE ?? 0.92))
  car.placeAt(100, 0, 50)
  const DT = 1 / 240; let t = 0, lastS = car.s, armed = false, done = false
  let pvy = car.vel[1], n = 0, sa = 0, sc = 0, air = 0, hits: string[] = [], lastHit = -100
  const zone = new Map<number, number>(); let worst = 0, wS = 0
  for (let i = 0; i < 300 * 240 && !done; i++) {
    const ctl = ap.control(car); car.step(DT, ctl); t += DT
    const ay = (car.vel[1] - pvy) / DT; pvy = car.vel[1]
    if (t > 2) { n++; sa += ay * ay; for (const w of car.wheels) { sc += w.cdot * w.cdot; if (!w.contact) air++ }
      const a = Math.abs(ay); if (process.env.DBG && a > +(process.env.DBG)) console.log('  ev', car.s.toFixed(1), 'd', car.d.toFixed(2), 'a', a.toFixed(0), 'types', car.wheels.map((w: { type: number; contact: boolean }) => w.type + (w.contact ? '' : '*')).join(''), 'v', (Math.hypot(car.vel[0], car.vel[2]) * 3.6).toFixed(0), 'hit', car.hitKind, 'y', car.pos?.[1]?.toFixed(3), 'comp', car.wheels.map((w: { comp?: number; susp?: number }) => (w.comp ?? w.susp ?? 0).toFixed?.(3)).join('/')); if (a > 25) { const k = Math.round(car.s / 50) * 50; zone.set(k, (zone.get(k) ?? 0) + 1) } if (a > worst) { worst = a; wS = car.s } }
    if (car.hitKind && car.hitKind < 5 && car.s - lastHit > 5) { lastHit = car.s; hits.push(`${car.s.toFixed(0)}/${car.d.toFixed(1)}/k${car.hitKind}`) }
    if (car.s > 300) armed = true
    if (armed && lastS > track.length - 200 && car.s < 200) done = true
    lastS = car.s
    if (car.flipped > 0.1) { hits.push('RETOURNÉE@' + car.s.toFixed(0)); break }
  }
  const top = [...zone.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(' ')
  console.log(c.padEnd(12), done ? `tour ${t.toFixed(1)} s` : `INCOMPLET s=${car.s.toFixed(0)}`, `· a_vert σ ${Math.sqrt(sa / n).toFixed(1)} m/s² pire ${worst.toFixed(0)} @${wS.toFixed(0)} · débatt σ ${Math.sqrt(sc / n / 4).toFixed(3)} m/s · roues en l'air ${(air / n / 4 * 100).toFixed(2)} % · >25 m/s² : ${top} · murs ${hits.length} ${hits.slice(0, 8).join(' ')}`)
}
