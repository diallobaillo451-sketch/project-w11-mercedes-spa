import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FlatSurface, TrackSurface } from '../src/track/surface.ts'
import { Vehicle } from '../src/physics/vehicle.ts'
import { effTemp, newTyre, muPeak, tyreThermal, kindOf } from '../src/physics/tyre.ts'
import { filmGrip } from '../src/physics/tread.ts'
import { TrackEnv } from '../src/physics/env.ts'
import { applyCarPhysics, CARS2020, currentCar } from '../src/physics/cars2020.ts'
import { Game } from '../src/core/game.ts'
import { HybridBank } from '../src/race/hybrid.ts'
import { wetGrip } from '../src/race/sim.ts'
import type { Compound } from '../src/physics/params.ts'

const rubber = ['C4','C3','C2','I','W'] as const
const env = new TrackEnv(5000,()=>0)
const sample = {mu:1,water:0,aqua:0,rubber:0,dirt:0,marbles:0}
function cycle(c:Compound,water:number,hz=120) {
  const ty = newTyre(false,c)
  // 6 s of loaded cornering, 9 s on a straight. Fixed slip work per condition.
  for(let i=0;i<180*hz;i++){
    const corner=i%(15*hz)<6*hz
    tyreThermal(ty,(corner?60000:2000)/(1+water),corner?45:80,22,32,1/hz,c,false,corner?630:1200,0,0,false,water)
  }
  env.water.fill(water)
  const grip=muPeak(4000,ty,c,false)*env.grip(10,0,65,kindOf(c),.405,sample).mu
  return {temp:effTemp(ty),wear:ty.wear,grip,psi:ty.pressure}
}
const [dry,damp,rain] = [0,.5,1.5].map(water=>{
  const results=rubber.map(c=>cycle(c,water))
  rubber.forEach((c,i)=>{
    const a=results[i], b=cycle(c,water,240)
    assert.ok(Math.abs(a.temp-b.temp)<.1 && Math.abs(a.wear-b.wear)<.001)
    assert.equal(filmGrip(kindOf(c),water),wetGrip(c==='I'||c==='W'?c:'S',water))
    console.log(water,c,...Object.values(a).map(v=>+v.toFixed(3)))
  })
  return results
})
assert.ok(dry[0].grip>dry[1].grip && dry[1].grip>dry[2].grip)
assert.ok(dry[0].wear>dry[1].wear && dry[1].wear>dry[2].wear)
assert.ok(dry[4].temp>dry[3].temp && dry[3].temp>dry[0].temp)
assert.ok(dry[4].wear>2*rain[4].wear && dry[4].psi>rain[4].psi)
assert.ok(damp[3].grip>damp[4].grip && damp[3].grip>damp[0].grip)
assert.ok(rain[4].grip>rain[3].grip && rain[3].grip>rain[0].grip)
const coast={throttle:0,brake:0,steer:0}
function aero(speed:number,side=false){
  const v=new Vehicle(new FlatSurface())
  v.placeAt(0,0,speed)
  if(side){ v.vel[0]=speed;v.vel[2]=0 }
  v.step(1/240,coast)
  return v.downforce
}
assert.ok(Math.abs(aero(50)/aero(25)-4)<.001) // below wing flex onset
assert.ok(aero(80)/aero(40)>3.9 && aero(80)/aero(40)<4)
assert.ok(aero(80,true)<aero(80)*.01)
for(const id of Object.keys(CARS2020)){
  applyCarPhysics(id)
  const v=new Vehicle(new FlatSurface())
  v.placeAt(0,0,60)
  assert.equal(new Set(v.wheels.map(w=>w.tyre)).size,4)
  for(let i=0;i<72;i++)v.step(1/240,{throttle:0,brake:.8,steer:.12})
  const z=v.wheels.map(w=>w.fz)
  assert.ok(z.every(f=>Number.isFinite(f)&&f>=0))
  assert.ok(z[0]+z[1]>z[2]+z[3] && Math.abs(z[0]-z[1])>25,id)
  console.log(id,'combined braking',v.forwardSpeed().toFixed(2),z.map(Math.round))
}
applyCarPhysics('w11')
for(const surface of [1,2,4,5]){
  const v=new Vehicle(new FlatSurface(surface))
  v.placeAt(0,0,45)
  for(let i=0;i<240;i++)v.step(1/240,{throttle:0,brake:.6,steer:.08})
  assert.ok(Number.isFinite(v.forwardSpeed())&&v.wheels.every(w=>w.type===surface))
  console.log('surface',surface,v.forwardSpeed().toFixed(2),v.wheels.map(w=>Math.round(w.fz)))
}
const dir=(process.env.W11_ASSETS??'public')+'/track/'
const bin=readFileSync(dir+'surface.bin')
const game=new Game(new TrackSurface(JSON.parse(readFileSync(dir+'surface.json','utf8')),new Uint16Array(bin.buffer,bin.byteOffset,bin.byteLength/2)),'race')
game.start('race')
const sim=game.startField({kind:'race',player:'ham',seed:7,laps:10})
sim.planRace()
assert.equal(sim.profs.size,10)
assert.ok([...sim.profs.values()].every(p=>p.mu<=1))
assert.ok(sim.cars.every(r=>r.kq<=1))
assert.ok(sim.profs.get('mercedes')!.T<sim.profs.get('haas')!.T)
const bank=new HybridBank(sim),slot=bank['slots'][0],r=sim.cars.find(c=>!c.player)!
bank['assign'](sim,slot,r)
slot.v.wheels[1].tyre.wear=.41
slot.v.wheels[2].tyre.temp=123
slot.v.wheels[2].tyre.blister=.31
slot.v.mechanics.clutchT=315
slot.v.mechanics.diffT=129
slot.v.ers.temperature=58
slot.v.waterT=131
slot.v.wheels[2].brakeT=810
bank['readTyres'](sim,slot.v,r)
bank['release'](sim,slot)
const other=sim.cars.find(c=>!c.player&&c!==r)!
bank['assign'](sim,slot,other)
assert.equal(slot.v.mechanics.clutchT,85)
assert.equal(slot.v.mechanics.diffT,85)
assert.equal(slot.v.ers.temperature,36)
assert.equal(slot.v.waterT,95)
assert.equal(slot.v.wheels[2].brakeT,380)
bank['release'](sim,slot)
bank['assign'](sim,slot,r)
assert.equal(slot.v.mechanics.clutchT,315)
assert.equal(slot.v.mechanics.diffT,129)
assert.equal(slot.v.ers.temperature,58)
assert.equal(slot.v.waterT,131)
assert.equal(slot.v.wheels[2].brakeT,810)
assert.equal(slot.v.wheels[1].tyre.wear,.41)
assert.equal(slot.v.wheels[0].tyre.wear,0)
assert.equal(slot.v.wheels[2].tyre.blister,.31)
assert.equal(slot.v.wheels[2].tyre.temp,123)
bank['release'](sim,slot)
r.tyre={...r.tyre,age:0}
bank['assign'](sim,slot,r)
assert.ok(slot.v.wheels.every(w=>!w.tyre.wear&&!w.tyre.blister))
assert.equal(currentCar(),'w11')
game.car.fuel=1.3
sim.syncPlayer(game.car)
assert.equal(sim.player.fuel,1.3)
game.car.ers.temperature=84
game.car.mechanics.clutchT=415
game.start('timetrial')
assert.equal(game.car.consumeFuel,false)
assert.equal(game.car.ers.temperature,36)
assert.equal(game.car.mechanics.clutchT,85)
game.car.step(1/240,{throttle:1,brake:0,steer:0})
assert.equal(game.car.fuel,12)
game.start('race')
assert.equal(game.car.consumeFuel,true)
console.log('PASS')
