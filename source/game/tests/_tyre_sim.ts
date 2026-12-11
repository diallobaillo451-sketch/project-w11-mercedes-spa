import { readFileSync } from 'node:fs'
import { Vehicle } from '../src/physics/vehicle.ts'
import { TrackSurface } from '../src/track/surface.ts'
import { buildRacingLine } from '../src/track/racingLine.ts'
import { Autopilot } from '../src/physics/autopilot.ts'
import { newTyre, tempFactor, effTemp } from '../src/physics/tyre.ts'
const meta = JSON.parse(readFileSync('public/track/surface.json', 'utf8'))
const buf = readFileSync('public/track/surface.bin')
const track = new TrackSurface(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const line = buildRacingLine(track, 0, 1.35)
const car = new Vehicle(track); car.setup.steerAssist = 0; car.setup.stability = 0
const C = (process.env.C ?? 'C3') as any; car.setup.compound = C
const PACE = Number(process.env.PACE ?? 1)
const ap = new Autopilot(line, PACE)
car.placeAt(6750, 0, 60)
const T0 = Number(process.env.T0 ?? 30)
for (const w of car.wheels) { const n = process.env.BLANKET ? newTyre(w.front, C) : newTyre(w.front, C, T0); Object.assign(w.tyre, n) }
const DT = 1 / 240; let t = 0
const TT = Number(process.env.T ?? 300), SLOW = Number(process.env.SLOW ?? 1e9)
for (let i = 0; i < TT * 240; i++) {
  const c = ap.control(car)
  if (t > SLOW) { c.throttle = Math.min(c.throttle, 0.25); }
  car.step(DT, c); t += DT
  if (i % (240 * 5) === 0) { const w = car.wheels
    console.log(t.toFixed(0).padStart(4), 'v', (car.forwardSpeed() * 3.6).toFixed(0).padStart(3), 'surf', w.map(x => x.tyre.temp.toFixed(0)).join('/'), 'core', w.map(x => x.tyre.core.toFixed(0)).join('/'), 'eff', w.map(x => effTemp(x.tyre).toFixed(0)).join('/'), 'gripT', w.map(x => tempFactor(effTemp(x.tyre), C).toFixed(2)).join('/'), 'wear%', w.map(x => (x.tyre.wear * 100).toFixed(1)).join('/'), 'slipkW', w.map(x => (x.tyre.slipPower / 1000).toFixed(0)).join('/')) }
}
