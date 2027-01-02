import assert from 'node:assert/strict'
import { GridLaunch, bitePedal } from '../src/race/launch.ts'
import { dryKerb, slipWeight } from '../src/physics/kerb.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { FlatSurface } from '../src/track/surface.ts'

const start = new GridLaunch()
const gas = Object.freeze({ steer: -.12, throttle: 1, brake: 0 })
const both = Object.freeze({ ...gas, brake: .15 }) // bottom of the touch pedal
const idle = Object.freeze({ ...gas, throttle: 0 })
const dt = 1/240
for (const hz of [30, 60, 120]) {
  for (const film of [0, .85]) {
    start.reset()
    const v = new Vehicle(new FlatSurface())
    v.placeAt(0)
    const hold = (phase: 'lights'|'racing', frames: number) => {
      for (let i=0; i<frames*(240/hz); i++) v.step(dt, start.apply(both,phase,0,film,dt))
    }
    hold('lights',hz)
    assert.equal(start.prompt,'staged')
    assert.ok(v.rpm > 7000)
    hold('racing',hz/5)
    assert.ok(Math.abs(v.forwardSpeed()) < .03 && v.gear === 1)
    assert.equal(start.prompt,'release')
    const drive = start.apply(gas,'racing',0,film,dt)
    assert.equal(start.reactionMs,200)
    assert.equal(drive.steer, gas.steer)
    assert.equal(drive.throttle, bitePedal(0,film))
    assert.equal(drive.brake,0)
    for (let i=0; i<240; i++) v.step(dt,start.apply(gas,'racing',v.forwardSpeed(),film,dt))
    assert.ok(v.forwardSpeed() > 5)
    assert.equal(start.apply(both,'racing',12,film,dt).brake,both.brake)
    assert.equal(start.prompt,'off')
  }
}
assert.ok(bitePedal(0,.8) < bitePedal(0,0))
assert.equal(bitePedal(29,.8),1)

// Holding gas alone or dropping the clutch one tick early requires a new input.
for (const staged of [false,true]) {
  if (staged) start.apply(both,'lights',0,0,dt)
  assert.equal(start.apply(gas,'lights',0,0,dt).throttle,0)
  assert.equal(start.prompt,'early')
  for (let i=0; i<120; i++) {
    const hold = start.apply(gas,'racing',0,0,dt)
    assert.equal(hold.throttle,0)
    assert.equal(hold.brake,1)
    assert.equal(start.prompt,'lift')
  }
  start.apply(idle,'racing',0,0,dt)
  assert.equal(start.prompt,'go')
  assert.equal(start.apply(gas,'racing',0,0,dt).throttle,1)
  assert.equal(start.reactionMs,504)
}
start.apply(idle,'lights',0,0,dt)
assert.equal(start.apply(gas,'racing',0,0,dt).throttle,1)
assert.equal(start.apply(gas,'red',0,0,dt),gas)
assert.equal(start.prompt,'off')

const wheels = new Vehicle(new FlatSurface()).wheels
wheels[0].type = wheels[2].type = 2
assert.ok(dryKerb(wheels,2,0))
assert.ok(!dryKerb(wheels,3,0))
assert.ok(!dryKerb(wheels,2,.1))
for (const other of [0,3,4,5,6,7]) {
  wheels[3].type = other
  assert.ok(!dryKerb(wheels,2,0))
}
assert.equal(slipWeight(2000,2000),1)
assert.equal(slipWeight(3000,100),1)
assert.ok(slipWeight(100,3000) < .5 && slipWeight(0,3000) > 0)
console.log('Grid release, false starts, wet metering and kerb support OK')
