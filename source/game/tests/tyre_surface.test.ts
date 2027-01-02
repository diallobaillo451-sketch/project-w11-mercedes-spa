import assert from 'node:assert/strict'
import * as T from 'three'
import sharp from 'sharp'
import { collectRubber, newTyre, muPeak, tyreDeflection, relaxationLength, tyreThermal } from '../src/physics/tyre.ts'
import { applyWearState, newWearUniforms, setTyreFiltering, surfaceHeat, tyreSamplers } from '../src/render/tyreWearAi.ts'

// Lower pressure, warmer rubber and vertical loading are independent.
const fresh=newTyre(false,'C4',95)
const deflection=(fz:number)=>tyreDeflection(fz,.335,false,fresh,'C4')
assert.equal(deflection(0),0)
assert.ok(deflection(2000)<deflection(6200))
assert.equal(deflection(30000),.085)
const initial=deflection(3000)
fresh.pressure+=3
assert.ok(deflection(3000)<initial)
const flexible=relaxationLength(4000,24,false,fresh,'C4')
assert.ok(flexible>relaxationLength(4000,24,false,fresh,'C2'))
fresh.wear=.92
assert.ok(relaxationLength(4000,24,false,fresh,'C4')<flexible)

function lap(hz:number,temp:number,water:number,density:number){
  const t=newTyre(true,'C4',temp)
  for(let n=0;n<2*hz;n++)collectRubber(t,'C4',density,water,42,1/hz)
  return t
}
const loaded=lap(240,105,0,.7)
assert.equal(lap(120,105,0,0).pickup,0)
assert.ok(Math.abs(loaded.pickup-lap(120,105,0,.7).pickup)<1e-10)
assert.ok(loaded.pickup>lap(240,50,0,.7).pickup && loaded.pickup>lap(240,105,1,.7).pickup)
assert.ok(muPeak(3200,loaded,'C4',true)<muPeak(3200,newTyre(true,'C4',105),'C4',true))
const dirty=loaded.pickup
tyreThermal(loaded,0,0,20,30,.01,'C4',true,0)
assert.equal(loaded.pickup,dirty)
tyreThermal(loaded,20000,52,20,30,.01,'C4',true,100)
assert.ok(loaded.pickup<dirty)

const wheel=newWearUniforms(.16,1,1)
assert.notEqual(wheel.uPhase.value,newWearUniforms(.16,1,2).uPhase.value)
assert.equal(surfaceHeat(-10),0)
assert.equal(surfaceHeat(220),1)
applyWearState(wheel,{...loaded,wear:1.08,temp:170,blister:.43,graining:.58,dirt:.23},15)
assert.deepEqual([wheel.uTemperature.value,wheel.uWear.value,wheel.uBlister.value,wheel.uGrain.value,wheel.uDirt.value],[1,1,.43,.58,.23])
applyWearState(wheel,newTyre(false,'C4',80),1/120)
assert.equal(wheel.uWear.value+wheel.uGrain.value+wheel.uBlister.value+wheel.uPickup.value+wheel.uDirt.value,0)
assert.ok(Math.abs(wheel.uTemperature.value-surfaceHeat(80))<1e-8)

const m=new T.MeshStandardMaterial({map:new T.Texture(),normalMap:new T.Texture(),roughnessMap:new T.Texture()})
for(const t of [m.map!,m.normalMap!,m.roughnessMap!])t.colorSpace=T.SRGBColorSpace
for(const limit of [4,16,32]){
  setTyreFiltering(limit)
  tyreSamplers(m)
  for(const t of [m.map!,m.normalMap!,m.roughnessMap!]){
    assert.equal(t.colorSpace,t===m.map?T.SRGBColorSpace:T.NoColorSpace)
    assert.equal(t.anisotropy,Math.min(16,limit))
    assert.equal(t.minFilter,T.LinearMipmapLinearFilter)
  }
}
const atlas=sharp('public/fx/tyre-relief87.png')
const meta=await atlas.metadata()
assert.deepEqual([meta.width,meta.height,meta.channels],[1024,256,4])
const {channels}=await atlas.stats()
for(const c of channels.slice(0,2))assert.ok(Math.abs(c.mean-128)<1 && c.stdev>5)
assert.ok(channels[2].min===0 && channels[2].max>220)
assert.ok(channels[3].min===64 && channels[3].max>220)
console.log('Rubber transfer, load, heat, pit reset, sampler caps and normal atlas OK')
