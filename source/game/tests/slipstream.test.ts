import assert from 'node:assert/strict'
import { Slipstream, WakeTrail, WAKE_RANGE } from '../src/physics/slipstream.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { combinedForce, mf, relaxationLength } from '../src/physics/tyre.ts'
import { W11 } from '../src/physics/params.ts'
import { FlatSurface } from '../src/track/surface.ts'

const close = (x: number, y: number, eps = 1e-8) =>
  assert.ok(Math.abs(x-y) <= eps, `${x} ≠ ${y}`)

// Historique à cheval sur la ligne. Le sillage suit l'ancienne trajectoire.
const path = new WakeTrail()
for (let x = 0; x <= 220; x++) path.record((910+x)%1000, x*.02, 1000)
for (let g = .1; g < WAKE_RANGE; g += 1.3) close(path.at(g), (220-g)*.02, 1e-6)
path.record(131, 6, 1000)
close(path.at(20), 4.02, 1e-6)
path.record(750, -4, 1000)
close(path.at(20), -4)

function air(gap = 20, side = 0, speed = 75, wind = 0, drs = 0, hz = 60) {
  const a = new Slipstream()
  for (let k=0; k<hz; k++) {
    a.begin()
    a.add(gap, side, speed, speed, wind, drs)
    a.finish(1/hz)
  }
  return a
}
const direct = air(), exit = air()
assert.ok(direct.tow > air(60).tow && direct.wash > air(60).wash)
assert.ok(direct.tow > air(20,0,75,0,1).tow)
assert.ok(direct.tow > air(20,3).tow * 10)
assert.ok(air(40,-2,75,5).tow > air(40,2,75,5).tow)
for (const a of [air(0),air(-1),air(150),air(20,0,4)]) close(a.tow + a.wash, 0)
close(direct.tow, air(20,0,75,0,0,120).tow)
close(direct.wash, air(20,0,75,0,0,240).wash)
exit.begin(); exit.finish(1/60)
assert.ok(exit.tow > 0 && exit.tow < direct.tow)
exit.finish(1)
assert.ok(exit.tow < .00001)
const train = new Slipstream()
for (let i=0; i<19; i++) train.add(2+7*i,0,80,80,0,0)
train.finish(1)
assert.ok(train.tow > direct.tow && train.tow <= .275 && train.wash <= 1)

// À vitesse et assiette identiques, la turbulence retire plus d'appui
// en proportion à l'avant qu'à l'arrière.
function axleLoads(flow: Slipstream | null) {
  const car = new Vehicle(new FlatSurface())
  car.placeAt(0,0,75)
  car.lead = flow
  car.step(1/240, { throttle: 0, brake: 0, steer: 0 })
  return car.mechanics
}
const clean = axleLoads(null), dirty = axleLoads(direct)
const frontLoss = 1-dirty.frontLoad/clean.frontLoad
const rearLoss = 1-dirty.rearLoad/clean.rearLoad
assert.ok(frontLoss > rearLoss && rearLoss > 0 && frontLoss < .33)
console.log({ frontLoss, rearLoss })

// Deux voitures identiques et libres d'accélérer, sans DRS ni vent.
function pair(side: number) {
  const road = new FlatSurface(), front = new Vehicle(road), back = new Vehicle(road)
  const flow = new Slipstream(), input = { throttle: 1, brake: 0, steer: 0 }
  front.placeAt(25.6,side,240/3.6)
  back.placeAt(0,0,240/3.6)
  const start = back.pos[2]
  back.lead = flow
  for (let i=0; i<5*240; i++) {
    const gap = back.pos[2]-front.pos[2]-5.6
    assert.ok(gap > 0)
    flow.begin()
    flow.add(gap, front.pos[0]-back.pos[0],back.forwardSpeed(),front.forwardSpeed(),0,0)
    flow.finish(1/240)
    back.step(1/240,input)
    front.step(1/240,input)
  }
  return { v: back.forwardSpeed()*3.6, front: front.forwardSpeed()*3.6,
    distance: start-back.pos[2], brake: back.wheels[0].brakeT, water: back.waterT }
}
const centre = pair(0), outside = pair(4)
assert.ok(centre.v > centre.front + 2 && centre.distance > outside.distance)
assert.ok(centre.brake > outside.brake && centre.water > outside.water)
close(outside.v,outside.front,.25)
console.log({centre, outside, tow: direct.tow, wash: direct.wash})

// Dérivée analytique contre la loi de référence aux deux signes de glissement.
const out = new Float64Array(3), radius = .335, limit = 6400, t = W11.tyre
for (const vx of [0,5,72]) for (const sy of [0,.5,-1.2]) for (const sx of [-2,-1,-.002,0,.4,1,1.9]) {
  const v0 = Math.max(3, vx), om = (vx+sx*v0*t.kPeak)/radius
  const fx = (o: number) => {
    const x=(o*radius-vx)/v0/t.kPeak, s=Math.hypot(x,sy)
    return s ? limit*mf(s)*t.muX*x/s : 0
  }
  const slope = combinedForce(out,om,radius,vx,v0,sy,limit,true)
  close(out[0],fx(om))
  const h=1e-5
  close(slope,(fx(om+h)-fx(om-h))/(2*h),.0002)
}
assert.ok(relaxationLength(5500,25,true) > relaxationLength(1800,25,true))
assert.ok(relaxationLength(3300,28,true) < relaxationLength(3300,25,true))
const diff = new Vehicle(new FlatSurface())
diff.setup.diffOn=.8; diff.setup.diffOff=.2
diff.mechanics.differential(diff,1/240,0,0)
diff.mechanics.differential(diff,1/240,1,600)
assert.ok(diff.mechanics.diffLock > .2 && diff.mechanics.diffLock < .8)
for(let i=0;i<120;i++) diff.mechanics.differential(diff,1/240,1,600)
close(diff.mechanics.diffLock,.8,.001)
