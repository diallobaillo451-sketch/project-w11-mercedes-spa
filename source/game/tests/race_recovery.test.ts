import assert from 'node:assert/strict'
import * as T from 'three'
import { Pedals } from '../src/race/pedals.ts'
import { AdaptiveResolution } from '../src/quality/quality.ts'
import { TileCache, retainedGeometry } from '../src/render/tileCache.ts'
import { settleField } from '../src/race/settle.ts'
import type { RaceSim } from '../src/race/sim.ts'

for(const post of [true,false]){
  const adapt=new AdaptiveResolution()
  adapt.configureEffects(post,post)
  adapt.afterContextLoss()
  assert.equal(adapt.cadence(60),30)
  const start=adapt.scale
  for(let i=0;i<60;i++)adapt.sample(48)
  assert.ok(adapt.scale<=start && start<=.8)
  for(let i=0;i<600;i++)adapt.sample(33)
  assert.ok(adapt.scale>start)
}
const p=new Pedals()
for(const hz of [30,60,120,240]){
  p.reset()
  const dt=1/hz
  for(let i=0;i<2*hz;i++)assert.equal(p.demand(45,18,dt,.18,false),1)
  assert.ok(p.demand(45,-10,dt,.18,false)<-.9)
  const corner=p.cornerLimit(1.9,22,dt)
  assert.ok(corner<1 && corner>.9)
  for(let i=0;i<hz;i++)assert.equal(p.cornerLimit(.8,17,dt),corner)
  for(let i=0;i<hz;i++)p.cornerLimit(.5,0,dt)
  assert.equal(p.cornerLimit(.1,0,dt),1)
  p.reset()
  assert.equal(p.demand(0,.1,dt,.18,false),0)
  assert.ok(p.apply(1,dt,true,.8)<.2)
  assert.equal(p.apply(0,dt,true,0),0)
  assert.equal(p.apply(1,dt,false,0),1)
}
const geom=new T.BufferGeometry()
const attrs=new Float32Array(1024)
geom.setAttribute('position',new T.BufferAttribute(attrs.subarray(0,9),3))
geom.setAttribute('normal',new T.BufferAttribute(attrs.subarray(9,18),3))
const tile=new T.Mesh(geom,new T.MeshBasicMaterial())
assert.equal(retainedGeometry(tile),4096)
const cache=new TileCache(),tiles={bytes:0,loaded:new Set<string>()}
for(let i=0;i<200;i++){
  const id='t'+i
  tiles.loaded.add(id);tiles.bytes+=100
  cache.put(id,tile.clone(),100,8192,tiles)
  assert.ok(cache.bytes<=8192)
}
assert.equal(tiles.bytes,200)
assert.equal(cache.evictions,198)
assert.equal(cache.take('t0'),undefined)
assert.ok(cache.take('t199'))
cache.clear(()=>{})
assert.equal(cache.bytes,0)
const field={kind:'race',ctrl:{phase:'chequered'},t:0,step(dt:number){
  this.t+=dt
  if(this.t>=1.8)this.ctrl.phase='done'
}}
assert.ok(await settleField(field as unknown as RaceSim,()=>true))
assert.ok(Math.abs(field.t-2)<1e-8)
assert.equal(await settleField(field as unknown as RaceSim,()=>false),false)
let elapsed=0,steps=0,current=true
const qualifying={kind:'qualifying',sessionLen:300,t:0,step(dt:number){
  steps++;elapsed+=2;this.t+=dt
}}
const cancel=async()=>{current=false}
assert.equal(await settleField(qualifying as unknown as RaceSim,()=>current,cancel,()=>elapsed),false)
assert.equal(steps,4)
assert.equal(await settleField(qualifying as unknown as RaceSim,()=>current),false)
assert.equal(steps,4)
console.log('OK: pedals, corner recovery, parked tile budget, classification')
