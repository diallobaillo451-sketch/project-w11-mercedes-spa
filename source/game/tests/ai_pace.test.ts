/** Rythme IA Spa : 1D et physique hybride, difficultés 40 / 85 / 110.
 *  usage : npx tsx tests/ai_pace.test.ts */
import { readFileSync, writeFileSync } from 'node:fs'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Pitlane } from '../src/track/pitlane.ts'
import { RaceSim } from '../src/race/sim.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { Barriers } from '../src/track/barriers.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { Session } from '../src/core/session.ts'

const meta = JSON.parse(readFileSync(new URL('../public/track/surface.json', import.meta.url), 'utf8'))
const buf = readFileSync(new URL('../public/track/surface.bin', import.meta.url))
const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const bb = readFileSync(new URL('../public/track/barriers.bin', import.meta.url))
track.barriers = new Barriers(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength))
const pit = new Pitlane(JSON.parse(readFileSync(new URL('../public/track/pitlane.json', import.meta.url), 'utf8')), { limitFromS: 6790, limitToS: 200 })
const line = buildRacingLine(track, 1600, 1.0)

function autopilotBest() {
  const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
  const ap = new Autopilot(line, 1.06)
  const session = new Session(track.length, 'timetrial')
  car.placeAt(track.length - 200, 0, 55)
  let t = 0, laps = 0
  while (t < 240 && laps < 2) {
    car.step(1 / 240, ap.control(car)); t += 1 / 240; session.update(car, t, 1 / 240)
    if (session.timing.events.includes('lap')) laps++
  }
  return session.timing.best?.time ?? Infinity
}

function raceBest(difficulty: number, hybrid: boolean, seconds: number) {
  const sim = new RaceSim({ track, line, pit, kind: 'race', laps: 4, player: 'ham', seed: 7, playerAi: true })
  sim.difficulty = difficulty
  sim.planRace(); sim.ctrl.startFormation(); sim.ctrl.skipFormation()
  if (hybrid) { sim.hybridOn = true; sim.vehicle = new Vehicle(track) }
  let T = 0
  while (T < seconds && sim.ctrl.phase !== 'done') {
    if (hybrid && sim.vehicle) sim.vehicle.placeAt(sim.player.s, sim.player.d, Math.max(5, sim.player.v))
    sim.update(1 / 30); T += 1 / 30
  }
  const laps = sim.cars.filter(r => !r.player).flatMap(r => r.lapTimes.filter(x => x > 70 && x < 160))
  laps.sort((a, b) => a - b)
  const bests = sim.cars.filter(r => !r.player && r.best > 70).map(r => r.best).sort((a, b) => a - b)
  return { best: bests[0] ?? Infinity, median: bests[Math.floor(bests.length / 2)] ?? Infinity, lapBest: laps[0] ?? Infinity, n: laps.length, outs: sim.cars.filter(r => r.out).length }
}

const ap = autopilotBest()
const d40 = raceBest(40, false, 280)
const d85 = raceBest(85, false, 260)
const d110 = raceBest(110, false, 280)
const h110 = raceBest(110, true, 300)
const report = { autopilot_pace_1_06: ap, d40, d85, d110, hybrid110: h110 }
console.log(JSON.stringify(report, null, 2))
writeFileSync(new URL('../../reports/ai_pace.json', import.meta.url), JSON.stringify(report, null, 2))

const fail: string[] = []
if (!(d110.best < d85.best && d85.best < d40.best)) fail.push('la difficulté ne ralentit pas le plateau 1D')
if (!(d110.best < 103.5)) fail.push(`1D max trop lent: ${d110.best.toFixed(2)}`)
if (!(h110.lapBest < 106.5)) fail.push(`hybride max trop lent: ${h110.lapBest.toFixed(2)}`)
if (h110.outs > 3) fail.push(`trop d'abandons hybrides: ${h110.outs}`)
if (fail.length) { console.error(fail.join('\n')); process.exitCode = 1 }
else console.log('OK rythme IA')
