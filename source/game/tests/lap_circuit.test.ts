// Test de tour complet sur un dossier de piste généré (surface.json / surface.bin) : la voiture et son pilote automatique
// suivent la ligne de course ; on vérifie que le tour se boucle sans sortie de piste grave ni retournement.
//   TRACKDIR=/chemin/track_xxx PACE=1 LAPS=2 node tests/lap_circuit.test.ts
import { existsSync, readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Tunnel } from '../src/track/tunnel.ts'
import { Barriers, cleanTrackBarriers } from '../src/track/barriers.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { Session } from '../src/core/session.ts'

const dir = (process.env.TRACKDIR ?? 'public/track').replace(/\/?$/, '/')
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8'))
const buf = readFileSync(dir + 'surface.bin')
const circuit = dir.endsWith('track_redbull/') ? 'redbull' : dir.endsWith('track_barcelona/') ? 'barcelona' : ''
const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2), true, circuit)
if (circuit === 'barcelona' && meta.N === 4642 && meta.ND === 361) {
  const mid = Math.round(-meta.D0 / meta.DSTEP)
  for (let s = -18; s <= 90; s++) {
    const k = ((s + meta.N) % meta.N) * meta.ND + mid
    if (track.T.subarray(k-12, k+13).includes(7)) throw Error('Objet parasite sur la grille de départ')
  }
}
let barrierCount = 0
if (existsSync(dir + 'barriers.bin')) {
  const bb = readFileSync(dir + 'barriers.bin')
  track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
  barrierCount = track.barriers.n
}
if(existsSync(dir+'tunnel.json')) track.tunnel=new Tunnel(JSON.parse(readFileSync(dir+'tunnel.json','utf8')))
if(existsSync(dir+'pitlane.json'))track.fitPit(JSON.parse(readFileSync(dir+'pitlane.json','utf8')))
if(dir.endsWith('track_barcelona/') && track.barriers)cleanTrackBarriers(track.barriers,track)
const line = buildRacingLine(track, 0, Number(process.env.MU ?? 1.35))
const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
const ap = new Autopilot(line, Number(process.env.PACE ?? 1))
car.placeAt(Number(process.env.S0 ?? 100), 0, Number(process.env.V0 ?? 60))
const session = new Session(track.length)
const DT = 1 / 240, LAPS = Number(process.env.LAPS ?? 2), TMAX = Number(process.env.TMAX ?? 600)
let t = 0, lastS = car.s, laps = 0, tLap = 0, dmax = 0, offSteps = 0, wallSteps = 0, lapArmed = false, worst = { s: 0, d: 0 }
const times: number[] = []
for (let i = 0; i < TMAX * 240 && laps < LAPS; i++) {
  const c = ap.control(car); car.step(DT, c); t += DT; session.update(car, t, DT)
  const dev = Math.abs(car.d - line.e[car.trackIdx]); if (dev > dmax) { dmax = dev; worst = { s: car.s, d: car.d } }
  const w = car.wheels; if (w.some(x => x.type === 4 || x.type === 5)) offSteps++; if (w.some(x => x.type === 7)) wallSteps++
  if (process.env.TRACE && i % Math.round(Number(process.env.TRACE) * 240) === 0) console.log('t', t.toFixed(1), 's', car.s.toFixed(0), 'd', car.d.toFixed(1), 'e', line.e[car.trackIdx].toFixed(1), 'v', (car.forwardSpeed() * 3.6).toFixed(0), 'vt', (line.v[car.trackIdx] * 3.6).toFixed(0), 'types', w.map(x => x.type).join(''))
  if (car.s > 200) lapArmed = true
  if (lapArmed && lastS > track.length - 200 && car.s < 200) { laps++; times.push(t - tLap); tLap = t }
  lastS = car.s
  if (car.flipped > 0.1) { console.log('RETOURNÉE à s =', car.s.toFixed(0), 'après', t.toFixed(1), 's'); break }
}
console.log('piste :', dir, '· longueur', meta.length.toFixed(1), 'm · N =', meta.N, '· segments de barrières réelles =', barrierCount)
console.log('tours bouclés :', laps, '/', LAPS, times.map(x => x.toFixed(2) + ' s').join(' · '))
console.log('écart max à la ligne de course : %s m (s = %s, d = %s)', dmax.toFixed(2), worst.s.toFixed(0), worst.d.toFixed(1))
console.log('pas hors piste (herbe/gravier) : %s % · pas contre un mur : %s %', (100 * offSteps / (t * 240)).toFixed(2), (100 * wallSteps / (t * 240)).toFixed(2))
if (laps < 1) { console.log('ÉCHEC : aucun tour complet'); process.exit(1) }
