import assert from 'node:assert/strict'
import { rollTransfer, relaxSlip, WHEEL_LOAD_LIMIT } from '../src/physics/contact.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { FlatSurface } from '../src/track/surface.ts'

for (const left of [0, 100, 4500, 26000]) for (const right of [0, 10, 8000, 26000]) {
  for (const force of [-30000, -800, 0, 800, 30000]) {
    const df = rollTransfer(left, right, force)
    assert.equal(left + df + (right - df), left + right)
    for (const load of [left + df, right - df]) assert.ok(load >= 0 && load <= WHEEL_LOAD_LIMIT)
    assert.ok(df === -rollTransfer(right, left, -force))
  }
}
for (const speed of [0, 20, 92]) {
  let angle = .2
  for (let i = 0; i < 4; i++) angle = relaxSlip(angle, -.07, speed, 1 / 240, .28)
  assert.ok(Math.abs(angle - relaxSlip(.2, -.07, speed, 1 / 60, .28)) < 1e-12)
}
const car = new Vehicle(new FlatSurface())
car.placeAt(0, 0, 45)
car.pos[1] += 1
for (const wheel of car.wheels) { wheel.alpha = .2; wheel.kappa = .4 }
car.step(1 / 240, {throttle:0, steer:0, brake:0})
for (const w of car.wheels) {
  assert.ok(!w.contact && w.fx === 0 && w.fy === 0 && w.kappa === 0)
  assert.ok(w.alpha > 0 && w.alpha < .2)
}
