import assert from 'node:assert/strict'
import { FlatSurface } from '../src/track/surface.ts'
import { defaultSetup, Vehicle, type Setup } from '../src/physics/vehicle.ts'
import { adjustments, adjust, displayValue, applyCockpitSettings, applyPreset, recallMechanical } from '../src/physics/setupBook.ts'
import { Platform } from '../src/physics/chassis.ts'
import { applyCarPhysics, CARS2020 } from '../src/physics/cars2020.ts'
import { preparationMinutes, WORK_MIN, Weekend, defaultPlan } from '../src/core/weekend.ts'
import { testSetup } from '../src/physics/setupTest.ts'

const zero = {throttle:0,brake:0,steer:0}
const dt = 1/240
const near = (a:number,b:number,err=1e-6)=>assert.ok(Math.abs(a-b)<err, a+' vs '+b)
function car(speed:number, s:Partial<Setup>={}) {
  const v=new Vehicle(new FlatSurface())
  Object.assign(v.setup,s)
  v.fitTyres()
  v.placeAt(0,0,speed)
  return v
}
const keys=new Set(adjustments.map(a=>a.key))
for(const key of keys) {
  assert.ok(preparationMinutes([key])>0)
  assert.equal(preparationMinutes([key]),WORK_MIN[key])
}
assert.equal(preparationMinutes([]),0)
assert.equal(preparationMinutes(['springF','springR','bumpF','reboundF','fuel']),12)
const weekend=Weekend.create(defaultPlan('ham'))
weekend.st.idx=6
const qualifying={id:'Q2' as const,pos:10,q2tyre:'C4',laps:1,best:102,sectors:null,bestSectors:[],valid:1,vmax:310,lapTimes:[102],penalties:0}
weekend.st.results.push(qualifying)
assert.equal(weekend.startCompound('dry'),'C4')
assert.equal(weekend.startCompound('rain'),undefined)
qualifying.pos=11
assert.equal(weekend.startCompound('dry'),undefined)
qualifying.pos=5;qualifying.q2tyre='I'
assert.equal(weekend.startCompound('dry'),undefined)
assert.equal(keys.size,29)
for(const a of adjustments){
  const s=defaultSetup()
  adjust(s,a,displayValue(s,a))
  near(s[a.key],defaultSetup()[a.key])
  adjust(s,a,1e3);near(displayValue(s,a),a.max)
  adjust(s,a,-1e3);near(displayValue(s,a),a.min)
}
const source=defaultSetup(), copy=defaultSetup()
applyPreset(source,'wet')
source.compound='W'
assert.ok(recallMechanical(copy,JSON.parse(JSON.stringify(source))))
for(const k of keys)near(source[k],copy[k])
assert.equal(copy.compound,'C4')
assert.ok(!recallMechanical(copy,{arbF:NaN,wingF:'2',compound:'I'}))
const current=car(52)
current.fitTyres('I');const tyre=current.wheels[0].tyre
tyre.wear=.4
source.brakeBias=.55
applyCockpitSettings(current.setup,source)
assert.equal(current.setup.compound,'I')
assert.equal(current.wheels[0].tyre,tyre)
assert.equal(tyre.wear,.4)
assert.equal(current.setup.brakeBias,.55)
assert.equal(current.setup.springF,100)
assert.equal(current.setup.wingR,5)

function bench(s:Partial<Setup>,travel=.016,prev=travel) {
  const v=car(0,s)
  v.pos[1]-=travel
  for(const w of v.wheels)w.c=prev
  v.step(dt,zero)
  return v.wheels
}
const normal=bench({})
for(const [key,idx] of [['springF',0],['springR',2],['heaveF',0],['heaveR',2]] as const) {
  const stiffer=bench({[key]:120})
  assert.ok(stiffer[idx].fz>normal[idx].fz,key)
  near(stiffer[2-idx].fz,normal[2-idx].fz)
}
assert.ok(bench({bumpF:135},.012,.011)[0].fz>bench({},.012,.011)[0].fz)
assert.ok(bench({reboundR:135},.012,.013)[2].fz<bench({},.012,.013)[2].fz)
const alignment=bench({camberF:-3.8,toeF:.36,toeR:.24})
assert.ok(alignment[0].camber<normal[0].camber && alignment[0].steer<normal[0].steer)
near(alignment[2].steer,-alignment[3].steer)
const high=car(0,{rideF:7,rideR:7,pressF:2})
near(high.pos[1]-car(0).pos[1],.007)
near(high.wheels[0].tyre.pressure-car(0).wheels[0].tyre.pressure,2)
const platform=new Platform()
platform.loads(1000,3000,3500,2500)
near(platform.transferF,1000);near(platform.transferR,-500);near(platform.frontShare,.4)
const low=platform.update(dt,72,.001,.04,0,true)
assert.ok(low>0 && low<1)
assert.ok(platform.update(dt,72,.03,.075,0,true)<low && platform.separation>0)
const history=(fps:number)=>{
  const p=new Platform()
  for(let i=0;i<fps;i++)p.update(1/fps,76,i<fps/2?.001:.025,.06,0,true)
  return p.separation
}
near(history(120),history(240))
const braking=(s:Partial<Setup>)=>{
  const v=car(61,s);v.step(dt,{...zero,brake:.5});return v
}
assert.ok(braking({brakePower:75}).wheels[0].brakeTq<braking({}).wheels[0].brakeTq)
assert.ok(braking({migration:3}).mechanics.bias<braking({migration:0}).mechanics.bias)
const thermal=(ductF:number)=>{
  const v=car(55,{ductF});v.step(dt,zero);return v
}
const open=thermal(140), closed=thermal(70)
assert.ok(open.drag>closed.drag && open.wheels[0].brakeT<closed.wheels[0].brakeT)
for (const id of Object.keys(CARS2020)){
  applyCarPhysics(id)
  const loads=[]
  for(const p of ['speed','grip','wet','base'] as const) {
    const v=car(0)
    applyPreset(v.setup,p)
    v.fitTyres(p==='wet'?'I':'C4')
    v.placeAt(0,0,70)
    for(let i=0;i<240;i++) v.step(dt,{throttle:.6,brake:0,steer:i>155?.08:0})
    assert.ok(v.pos.every(Number.isFinite) && v.wheels.every(w=>w.fz>=0 && w.fz<40000))
    assert.ok(v.platform.frontShare>0 && v.platform.frontShare<1)
    loads.push(v.downforce)
  }
  assert.ok(loads[1]>loads[0],id)
}
applyCarPhysics('w11')
function trial(preset:'speed'|'grip') {
  const s=defaultSetup();applyPreset(s,preset)
  const copy={...s}, test=testSetup(s,25,100,80)
  let t=test.next()
  while(!t.done)t=test.next()
  assert.deepEqual(s,copy)
  assert.ok(t.value.accel>1 && t.value.accel<5 && t.value.braking>25 && t.value.braking<120)
  return t.value
}
const speed=trial('speed'), grip=trial('grip')
assert.deepEqual(grip,trial('grip'))
assert.ok(grip.down>speed.down && grip.drag>speed.drag && grip.braking<speed.braking)
console.log('OK · réglages, mécanique, verrouillage et quatre profils sur les dix châssis')
