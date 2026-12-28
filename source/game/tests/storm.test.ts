import assert from 'node:assert/strict'
import * as T from 'three'
import { RainStreaks } from '../src/render/rainVolume.ts'
import { CarSpray,SPRAY_PLAYER } from '../src/render/carSpray.ts'
import { applyWeathering } from '../src/render/weathering.ts'
import { installTyreWear,newWearUniforms } from '../src/render/tyreWearAi.ts'

const zero=new T.Vector3(),wind=[1.4,0,-1.7],velocity=[0,0,-61]
const rain=new RainStreaks(2850)
const seeds=rain.mesh.geometry.attributes.drop76 as T.InstancedBufferAttribute
const version=seeds.version
function fall(rate:number,fx=0){
  rain.update(zero,42,rate,wind,velocity,844,390,fx)
  return rain.mesh.visible?rain.mesh.geometry.instanceCount:0
}
assert.equal(fall(0),0)
assert.ok(fall(1)<fall(9) && fall(9)<fall(14) && fall(14)<fall(25))
assert.equal(fall(35),2850)
assert.ok(fall(25,2)<fall(25))
assert.equal(seeds.version,version)
assert.equal(rain.mesh.material.depthWrite,false)
rain.dispose()

const spray=new CarSpray(960)
const jets=spray.group.getObjectByName('tyre_jets') as T.Mesh<T.InstancedBufferGeometry>
function frame(sp:number,wa:number,rainRate:number,num:number,x=0,player=false){
  spray.begin()
  for(let i=0;i<num;i++)spray.push(player?SPRAY_PLAYER:i,x,0,-9-i*2.7,0,-1,sp,wa)
  spray.update(1/60,zero,{rainRate,wetness:wa,wind})
}
frame(0,3,25,20)
assert.equal(jets.visible,false)
frame(67,0,25,20)
assert.equal(spray.alive(),0)
assert.equal(jets.geometry.instanceCount,0)
frame(65,1.5,9,20)
const light=jets.geometry.getAttribute('flow76').getW(0)
assert.ok(light>0 && jets.visible)
for(let i=0;i<120;i++)frame(65,3,25,20)
assert.ok(jets.geometry.getAttribute('flow76').getW(0)>light)
assert.equal(jets.geometry.instanceCount,180)
assert.ok(spray.alive()>200 && spray.alive()<=960)
assert.ok(spray.wake>.9)
for(let i=0;i<120;i++)frame(65,3,25,1,7)
assert.ok(spray.wake<.03)
spray.fxLevel=2
frame(65,3,25,20)
assert.equal(jets.geometry.instanceCount,72)
spray.fxLevel=3
frame(65,3,25,20)
assert.equal(jets.visible,false)
spray.clear()
frame(65,3,25,1,0,true)
assert.equal(spray.wake,0)
spray.clear()
assert.equal(spray.alive(),0)
assert.equal(jets.geometry.instanceCount,0)
spray.dispose()

const wall=new T.MeshStandardMaterial({name:'concrete-barrie-raw.003'})
assert.equal(applyWeathering(wall),true)
const layered=new T.MeshStandardMaterial({name:wall.name,roughnessMap:new T.Texture()})
applyWeathering(layered)
const compile=(m:T.MeshStandardMaterial)=>{
  const sh={...T.ShaderLib.standard,uniforms:{}}
  m.onBeforeCompile(sh as never,null as never)
  return sh.fragmentShader
}
assert.match(compile(wall),/grain76/)
assert.doesNotMatch(compile(layered),/grain76/)
assert.notEqual(wall.customProgramCacheKey(),layered.customProgramCacheKey())
const tyre=new T.MeshPhysicalMaterial()
installTyreWear(tyre,newWearUniforms(.16,1))
assert.match(compile(tyre),/bead76/)
console.log('Rain density, tyre jets, wake exposure, fallback and wall material checks passed')
