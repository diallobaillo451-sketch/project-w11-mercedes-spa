import assert from 'node:assert/strict'
import { FlatSurface } from '../src/track/surface.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { applyCarPhysics, CARS2020 } from '../src/physics/cars2020.ts'
import { W11 } from '../src/physics/params.ts'
import { ERS, fuelFlowMax } from '../src/physics/powertrain.ts'
import { TrackEnv } from '../src/physics/env.ts'
import { newTyre, tyreThermal } from '../src/physics/tyre.ts'
import { raceFuel } from '../src/race/sim.ts'
import { Autopilot } from '../src/physics/autopilot.ts'

const dt = 1 / 240
const go = { throttle: 1, brake: 0, steer: 0 }
const lift = { ...go, throttle: 0 }
const close = (x: number, y: number, tol = 1e-6) => assert.ok(Math.abs(x - y) <= tol, `${x} ≠ ${y}`)
function make(kmh: number) {
  const v = new Vehicle(new FlatSurface())
  v.placeAt(0, 0, kmh / 3.6)
  return v
}

for (const id of Object.keys(CARS2020)) {
  applyCarPhysics(id)
  const v = make(335)
  v.step(dt, { ...lift, das: true })
  assert.equal(v.dasPulled, id === 'w11')
  assert.equal(Math.abs(v.wheels[0].steer) < Math.abs(W11.toeF), id === 'w11')
  v.placeAt(0, 0, 335 / 3.6)
  assert.equal(v.gear, 8)
  assert.ok(v.rpm > 12000 && v.rpm < W11.rpmMax)
  v.gear = 1
  v.setup.autoGear = false
  v.step(dt, go)
  assert.ok(v.limiter)
  assert.equal(v.mechanics.iceW + v.ers.kPower, 0)
  assert.equal(v.ers.deployedLap, 0)
  v.placeAtXZ(0, 0, 0, -1, 90)
  assert.equal(v.gear, 8)
  assert.ok(!v.limiter)
  v.gear = 0
  v.step(dt, go)
  assert.equal(v.wheels[2].driveTq, 0)
  assert.equal(v.ers.deployedLap, 0)
  v.placeAt(0)
  v.setup.autoGear = true
  v.fuel = 0
  for (let i = 0; i < 240; i++) v.step(dt, go)
  close(v.forwardSpeed(), 0, .001)
  assert.equal(v.ers.deployedLap, 0)
  v.fuel = 12
  const boost = v.mechanics.boost
  let shifts = 0
  for (let i = 0; i < 1200; i++) {
    const fuel = v.fuel
    v.step(dt, go)
    if (v.shiftEvent === 1) {
      shifts++
      assert.ok(v.ers.kPower <= W11.mgukPower * .35)
    }
    assert.ok(v.ers.kPower <= Math.min(W11.mgukPower, W11.mgukTorque * v.rpm * Math.PI / 30) + .001)
    assert.ok((fuel - v.fuel) / dt <= fuelFlowMax(v.rpm) / 3600 + 1e-8)
    close(fuel - v.fuel, dt * v.mechanics.fuelKgS)
  }
  assert.ok(v.forwardSpeed() > 52 && shifts >= 4, id)
  assert.ok(v.mechanics.clutchT > 85 && v.mechanics.boost > boost)
  v.resetSessionState()
  assert.equal(v.mechanics.clutchT, 85)
  assert.equal(v.ers.temperature, 36)
}
applyCarPhysics('w11')

// Le troisième élément reprend la compression commune sans modifier la
// raideur initiale des ressorts. Pas d'amortissement au point de mesure.
{
  const loadAt = (depth: number) => {
    const v = make(0)
    v.pos[1] -= depth
    for (const w of v.wheels) w.c = depth
    v.step(dt, lift)
    const [l, r] = v.wheels
    close(l.fz, r.fz)
    return l
  }
  const rest = loadAt(0), light = loadAt(.005), deep = loadAt(.015)
  close(light.fz - rest.fz, .005 * W11.springF)
  assert.ok(deep.fz - rest.fz > .015 * W11.springF)
  assert.ok(deep.camber < light.camber && light.camber < rest.camber)
}

// Pression et charge latérale déplacent la température de l'empreinte.
{
  const tread = (p: number, flank: number) => {
    const t = newTyre(true)
    t.pOff = p
    for (let i = 0; i < 240; i++) tyreThermal(t, 6000, 60, 25, 30, dt, 'C4', true, 500, flank, 0)
    const [inside, centre, outside] = t.zones
    return { crown: centre - (inside + outside) / 2, gradient: outside - inside }
  }
  assert.ok(tread(1, 0).crown > tread(-1, 0).crown)
  assert.ok(tread(0, 4500).gradient > 0 && tread(0, -4500).gradient < 0)
}

// Même distance (formation comprise), même carburant, plafond FIA.
close(raceFuel(4, 6000), raceFuel(5, 5000))
close(raceFuel(44, 7004), 110)

// Le pilote de démonstration garde de la marge si l'aileron est cassé.
// En mode dégâts visuels seulement, il conserve son rythme.
{
  const N = 64
  const line = { N, ds: 1, x: new Float64Array(N), z: Float64Array.from({ length: N }, (_, i) => -i),
    e: new Float64Array(N), k: new Float64Array(N).fill(.01), v: new Float64Array(N).fill(52) }
  const v = make(180), pilot = new Autopilot(line)
  v.damage.frontWing = .6
  assert.ok(pilot.control(v).brake > 0)
  v.damageMode = 'visual'
  assert.ok(pilot.control(v).throttle > .9)
  v.damageMode = 'real'
  line.k.fill(0)
  assert.ok(pilot.control(v).throttle > .9)
}

// Aux feux, le moteur peut prendre ses tours sans pousser la grille ni vider l'ERS.
{
  const v = make(0)
  for (let i = 0; i < 480; i++) v.step(dt, { ...go, brake: 1, noReverse: true })
  assert.ok(v.rpm > 10000 && v.fuel < 12)
  close(v.forwardSpeed(), 0, .001)
  close(v.wheels[2].driveTq, 0)
  close(v.ers.deployedLap, 0)
  const temp = v.mechanics.clutchT
  for (let i = 0; i < 240; i++) v.step(dt, go)
  assert.ok(v.mechanics.clutchT > temp && v.forwardSpeed() > 7)
}

// Une fraction de pas de carburant ne peut pas produire un pas entier de couple.
{
  const a = make(220), b = make(220)
  a.step(dt, go)
  b.fuel = .25 * a.mechanics.fuelKgS * dt
  b.step(dt, go)
  close(b.mechanics.iceW, .25 * a.mechanics.iceW)
  close(b.fuel, 0)
  b.step(dt, go)
  close(b.mechanics.iceW + b.ers.kPower, 0)
}

// Dans le bac, le patin peut comprimer le lit de gravier sans annuler la
// direction. Une roue arrière délestée ne commande pas la boîte automatique.
for (const hz of [120, 240]) {
  const v = new Vehicle(new FlatSurface(5))
  v.placeAt(0)
  let loaded = 0
  for (let i = 0; i < 4 * hz; i++) {
    v.step(1 / hz, { ...go, steer: .5 })
    if (v.speed < 12) assert.equal(v.gear, 1)
    if (v.wheels[0].fz + v.wheels[1].fz > 500) loaded++
  }
  assert.ok(loaded > .8 * 4 * hz && v.forwardSpeed() > 3 && Math.abs(v.pos[0]) > .5)
  assert.ok(v.wheels.every(w => (w.sink ?? 0) <= .04))
  const spin = make(8)
  spin.rpm = 13400
  spin.wheels[2].omega = spin.wheels[3].omega = 105
  spin.step(1 / hz, go)
  assert.equal(spin.gear, 1)
  spin.step(1 / hz, { ...go, shiftUp: true })
  assert.equal(spin.gear, 2)
}

// Réglementation et protections thermiques, y compris au dernier pas d'un tour.
{
  const b = new ERS()
  const low = b.deploy(1, 4000, 10, dt)
  close(low, W11.mgukTorque * 4000 * Math.PI / 30)
  close(b.deploy(.6, 10500, 50, dt), 0)
  b.mode = 'overtake'
  assert.ok(b.deploy(.6, 10500, 50, dt) > 40000)
  b.mode = 'charge'
  close(b.deploy(1, 10500, 50, dt), 0)
  b.mode = 'hotlap'
  b.temperature = 80
  assert.ok(b.deploy(1, 12000, 70, dt) < low)
  b.temperature = 36
  b.soc = W11.esCapacity - 10
  close(b.harvest(120000, dt) * dt * .92, 10)
  close(b.soc, W11.esCapacity)
  b.soc = 0
  b.harvestedLap = W11.esHarvestLap - 1
  close(b.harvest(120000, dt) * dt, 1)
  b.newLap()
  close(b.last.harvested, W11.esHarvestLap)
  close(b.soc, .92)
}

function stop(hz: number, soc: number, brake: number, rain = false) {
  const v = make(300), start = v.pos[2]
  if (rain) {
    v.env = new TrackEnv(5000, () => 0)
    v.env.setWeather('rain')
    v.fitTyres('W')
  }
  v.ers.soc = soc
  for (let i = 0; i < hz * 8 && v.forwardSpeed() > 80 / 3.6; i++) {
    v.step(1 / hz, { ...lift, brake })
    const m = v.mechanics, [,, l, r] = v.wheels
    for (const w of [l, r]) close(w.brakeTq, m.regenTorque + w.discTq)
    const motion = .5 * (l.omegaStart + r.omegaStart + Math.max(0, l.omega) + Math.max(0, r.omega))
    assert.ok(-v.ers.kPower <= m.regenTorque * motion * W11.driveEff + .001)
  }
  close(v.ers.soc - soc, v.ers.harvestedLap * .92)
  assert.ok(v.forwardSpeed() <= 80 / 3.6)
  return { m: Math.abs(v.pos[2] - start), rear: v.wheels[2].brakeT, kJ: v.ers.harvestedLap / 1000 }
}
for (const pedal of [.38, 1]) {
  const far = stop(120, 2e6, pedal), near = stop(240, 2e6, pedal), full = stop(240, 4e6, pedal)
  close(far.m, near.m, 2)
  close(near.m, full.m, .5)
  assert.ok(near.kJ > 50 && !full.kJ && full.rear > near.rear + 5)
  console.log({ pedal, far, near, full })
}
const wet = stop(240, 2e6, 1, true)
assert.ok(wet.m > stop(240, 2e6, 1).m)
console.log({ wet })
for (const test of ['locked', 'neutral', 'abs', 'overlap', 'lifted']) {
  const v = make(180)
  if (test === 'locked') v.wheels[2].omega = 0
  if (test === 'neutral') v.gear = 0
  if (test === 'abs') v.wheels[2].absF = 0
  if (test === 'lifted') v.wheels[2].contact = false
  v.step(dt, { ...lift, brake: .6, throttle: test === 'overlap' ? .85 : 0 })
  assert.equal(v.ers.harvestedLap, 0, test)
  assert.equal(v.ers.deployedLap, 0, test)
}

// Impulsion de blocage conservative, sans inversion de la vitesse relative.
{
  const v = make(110), [,, l, r] = v.wheels
  l.omega += 12
  const momentum = l.omega * l.I + r.omega * r.I
  v.mechanics.differential(v, dt, .5, 1200)
  close(l.omega * l.I + r.omega * r.I, momentum)
  assert.ok(l.omega >= r.omega && l.omega - r.omega < 12)
}

function aero(open: boolean, gap = 0, lat = 0) {
  const v = make(260)
  v.drsAvailable = true
  v.drsPos = open ? 1 : 0
  v.lead = gap ? { gap, lat } : null
  v.step(dt, { ...go, drs: open })
  return v
}
const closed = aero(false), drs = aero(true), wake = aero(false, 10), offset = aero(false, 10, 4)
close(drs.mechanics.frontLoad, closed.mechanics.frontLoad)
assert.ok(drs.mechanics.rearLoad < closed.mechanics.rearLoad && drs.drag < closed.drag)
assert.ok(wake.drag < offset.drag && wake.downforce < offset.downforce)
assert.ok(wake.mechanics.frontLoad / wake.downforce < closed.mechanics.frontLoad / closed.downforce)
drs.step(dt, { ...lift, brake: .4, drs: true })
assert.ok(!drs.drsOpen && drs.drsPos < 1)
console.log('PASS · mécanique F1')
