// Validation physique Yas Marina, sans rendu : trois tours chronométrés avec la grille, les barrières et les contrôles du jeu.
// Usage : node tests/yas_lap.ts [TRACK_DIR]; échec si un tour invalide, une sortie, un choc ou un dégât est observé.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { Barriers } from '../src/track/barriers.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { Session } from '../src/core/session.ts'
import { CIRCUITS } from '../src/core/circuit.ts'

const dir = (process.argv[2] ?? 'public/track_yas').replace(/\/?$/, '/')
const meta = JSON.parse(readFileSync(dir + 'surface.json', 'utf8'))
const bytes = readFileSync(dir + 'surface.bin')
assert.equal(meta.N, 5281, 'Yas doit avoir 5 281 stations de 1 m')
assert.equal(bytes.byteLength, meta.N * meta.ND * 2, 'surface.bin doit correspondre à N × ND')
assert.ok(Math.abs(meta.length - 5281) < 0.01, 'la longueur de la grille doit être 5 281 m')
const grid = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
const track = new TrackSurface(meta, grid)
const barrierBytes = readFileSync(dir + 'barriers.bin')
track.barriers = new Barriers(barrierBytes.buffer.slice(barrierBytes.byteOffset, barrierBytes.byteOffset + barrierBytes.byteLength))
assert.ok(track.barriers.n > 0, 'barriers.bin doit contenir les barrières réelles')

const line = buildRacingLine(track, 0, Number(process.env.MU ?? 1.0), 2.0)
const car = new Vehicle(track)
car.setup.steerAssist = 0
car.setup.stability = 0
car.placeAt(0, 0, Number(process.env.V0 ?? 60))
const autopilot = new Autopilot(line, Number(process.env.PACE ?? 1.06))
const session = new Session(track.length, 'timetrial', CIRCUITS.yas)
const dt = 1 / 240
let t = 0, offTrackSteps = 0, allWheelsOffSteps = 0, barrierContactSteps = 0, impactSteps = 0, damageSteps = 0, maxImpact = 0, maxSpeedKmh = 0
const lapRecords: { time: number; sectors: number[]; valid: boolean }[] = []
const maxTime = Number(process.env.TMAX ?? 500)
for (let i = 0; i < maxTime / dt && session.timing.laps.length < 3; i++) {
  car.step(dt, autopilot.control(car))
  t += dt
  session.update(car, t, dt)
  if (car.offTrack) offTrackSteps++
  if (car.wheels.every(w => w.type >= 4 || w.type === 0)) allWheelsOffSteps++
  if (car.hitKind !== 0) barrierContactSteps++
  if (car.impact > 0.01) impactSteps++
  if (car.damageEvent !== 0 || car.damage.total > 0) damageSteps++
  maxImpact = Math.max(maxImpact, car.impact)
  maxSpeedKmh = Math.max(maxSpeedKmh, Math.abs(car.forwardSpeed()) * 3.6)
  if (session.timing.events.includes('lap')) {
    const lap = session.timing.lastLap!
    lapRecords.push(lap)
    console.log(`tour ${lapRecords.length}: ${lap.time.toFixed(3)} s; secteurs ${lap.sectors.map(x => x.toFixed(3)).join(' / ')}; ${lap.valid ? 'valide' : 'INVALIDE'}`)
  }
  if (car.flipped > 0.1) break
}
const result = { trackLength: track.length, stations: meta.N, time: +t.toFixed(2), laps: lapRecords, offTrackSteps, allWheelsOffSteps, barrierContactSteps, impactSteps, damageSteps, maxImpact: +maxImpact.toFixed(3), maxSpeedKmh: +maxSpeedKmh.toFixed(1) }
console.log(JSON.stringify(result, null, 2))
assert.equal(lapRecords.length, 3, 'trois tours complets doivent être chronométrés')
assert.ok(lapRecords.every(l => l.valid && l.sectors.length === 3 && l.time > 0 && l.sectors.every(Number.isFinite)), 'les trois tours doivent être valides et comporter trois secteurs')
assert.equal(offTrackSteps, 0, 'aucune sortie de piste n’est admise')
assert.equal(allWheelsOffSteps, 0, 'aucune période avec les quatre roues hors surface n’est admise')
assert.equal(barrierContactSteps, 0, 'aucun contact avec les barrières réelles n’est admis')
assert.equal(impactSteps, 0, 'aucun impact physique n’est admis')
assert.equal(damageSteps, 0, 'aucun dégât ne doit être généré')
assert.ok(car.flipped <= 0.1, 'la voiture doit rester à l’endroit')
