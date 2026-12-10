// Essai de conduite sur un tour complet : pilote automatique sur la ligne de course (et ligne élargie vers les vibreurs, WIDE=1),
// barrières d'origine puis nettoyées (drivableBlockers ; Barcelone + nettoyage signalé) — chocs (s, d, type) et temps au tour.
import { existsSync, readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers, drivableBlockers, cleanTrackBarriers } from '../src/track/barriers.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
const c = process.env.C!, dir = '/workspace/w11-site/' + c + '/', meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8')), buf = readFileSync(dir + 'surface.bin')
const pit = existsSync(dir + 'pitlane.json') ? JSON.parse(readFileSync(dir + 'pitlane.json', 'utf8')) : null
const SH = (process.env.SHIFTS ?? '').split(',').filter(Boolean).map(Number)
for (const clean of [false, true]) for (const wide of (SH.length ? SH : [0, 1])) {
  const track = new TrackSurface(meta, new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)))
  const bb = readFileSync(dir + 'barriers.bin'), B = track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  let nb = 0; if (clean) { const blk = drivableBlockers(B, track, pit); for (const k of blk) { B.S[k * 4] = B.S[k * 4 + 2] = 1e7; B.S[k * 4 + 1] = B.S[k * 4 + 3] = 1e7 } nb = blk.size; if (c === 'track_barcelona') nb += cleanTrackBarriers(B, track) }
  const line = buildRacingLine(track, 0, 1.35)
  if (SH.length) { for (let i = 0; i < line.e.length; i++) { const e = line.e[i], lim = (wide > 0 ? track.wr[i] : track.wl[i]) - 0.9; line.e[i] = wide > 0 ? Math.min(lim, Math.max(e, e + wide)) : Math.max(-lim, Math.min(e, e + wide)) } }
  else if (wide) for (let i = 0; i < line.e.length; i++) { const e = line.e[i], lim = e < 0 ? track.wl[i] : track.wr[i]; line.e[i] = Math.sign(e) * Math.min(lim + 0.6, Math.abs(e) * 1.25 + 0.5) }
  const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
  const ap = new Autopilot(line, 1); car.placeAt(100, line.e[Math.round(100 / track.ds)] ?? 0, 60)
  let t = 0, lastS = car.s, armed = false, lap = -1; const hits: string[] = []; let lastHit = -99
  for (let i = 0; i < 400 * 240; i++) { car.step(1 / 240, ap.control(car)); t += 1 / 240
    if (car.hitKind && Math.abs(car.s - lastHit) > 15) { lastHit = car.s; hits.push(`${car.s.toFixed(0)}/${car.d.toFixed(1)}/k${car.hitKind}`) }
    if (car.s > 200) armed = true
    if (armed && lastS > track.length - 200 && car.s < 200) { lap = t; break }
    if (process.env.TRACE && car.s > +process.env.TRACE.split(',')[0] && car.s < +process.env.TRACE.split(',')[1] && i % 24 === 0) console.log('  s', car.s.toFixed(1), 'd', car.d.toFixed(2), 'v', Math.hypot(car.vel[0], car.vel[2]).toFixed(1), 'h', car.pos[1].toFixed(2), 'type', (car as any).wheels?.map((w: any) => w.surf ?? '').join('') )
    lastS = car.s; if (car.flipped > 0.1) { hits.push('RETOURNÉE ' + car.s.toFixed(0)); break } }
  console.log(`${c} ${clean ? 'nettoyé(' + nb + ')' : 'origine'} ${wide ? 'ligne large' : 'ligne de course'} : tour ${lap > 0 ? lap.toFixed(1) + ' s' : 'NON BOUCLÉ'} · chocs ${hits.length} ${hits.slice(0, 12).join(' ')}`)
}
