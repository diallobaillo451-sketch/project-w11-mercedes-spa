import assert from 'node:assert/strict'
import * as THREE from 'three'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { CIRCUITS } from '../src/core/circuit.ts'
import { resolveLook } from '../src/render/circuitFinish.ts'
import { finishArchitecture } from '../src/render/architecture.ts'
import { patchChunk, OutputGrade, WeatherGrade } from '../src/render/grade.ts'
import { TrackState, applyAsphalt } from '../src/render/asphalt.ts'
import { TRACK_GRID } from '../src/physics/env.ts'
import { applyMobileGround, mobileGrain } from '../src/render/mobileGround.ts'
import { applyWet, applyWetGeneric } from '../src/render/weatherfx.ts'
import { probeGain } from '../src/render/livery.ts'
import { AdaptiveResolution, hybridBudget, renderRatio, resolveProfile, RES_PX } from '../src/quality/quality.ts'
import { FramePacer } from '../src/quality/pacer.ts'
import { PlanarWet } from '../src/render/planarWet.ts'
import { ReflectionProbe } from '../src/render/probe.ts'

const query = new URLSearchParams()
const looks = Object.values(CIRCUITS).map(circuit => resolveLook(circuit,query))
for (const [i,circuit] of Object.values(CIRCUITS).entries()) {
  const params = new URLSearchParams('exp=0.76&con=nan&envH=.37')
  const override = resolveLook(circuit,params)
  assert.equal(override.exp,.76)
  assert.equal(override.envH,.37)
  assert.equal(override.con,looks[i].con)
  assert.deepEqual(resolveLook(circuit,query),looks[i])
  assert.equal(query.toString(),'')
}
assert.notDeepEqual(resolveLook(CIRCUITS.yas,query),resolveLook(CIRCUITS.marina,query))
assert.ok(probeGain('merc1') > probeGain('mercedes_carbon4'))
assert.ok(probeGain('mercedes_carbon4') > probeGain('Tyre'))
for (const [name,role] of [['box-door.001','garage'],['main-gstand.001','cladding'],['walls.001','concrete'],['grails.003','steel']]) {
  const m = new THREE.MeshStandardMaterial({name})
  finishArchitecture(m,'spa')
  const key = m.customProgramCacheKey()
  finishArchitecture(m,'spa')
  assert.equal(m.userData.finish52,role)
  assert.equal(key,m.customProgramCacheKey())
  m.dispose()
}
const field = () => new Float32Array(2*TRACK_GRID.NB)
const env = {NS:2, water:field(), rubber:field(), marbles:field(), dirt:field()}
env.water.set([0,.1,.25,.5,1,2,3,4,5])
const before = structuredClone(env)
const state = new TrackState(env as never)
assert.deepEqual(Array.from({length:9},(_,i)=>state.tex.image.data[i*4+2]),[0,6,15,31,63,127,191,255,255])
assert.deepEqual(env,before)
const grain = mobileGrain()
for (const [circuit,name] of [['spa','asph_new'],['monza','asph'],['sepang','Sepang691Mtl_22'],['nurburgring','asph']]) {
  for (const mobile of [true,false]) {
    const m = new THREE.MeshPhysicalMaterial({name})
    if (mobile) applyMobileGround(m,circuit,grain)
    else applyAsphalt(m,circuit)
    applyWet(m)
    applyWetGeneric(m)
    const shader = {...THREE.ShaderLib.physical, uniforms:{}}
    m.onBeforeCompile(shader as never, null as never)
    assert.equal(shader.fragmentShader.match(/texture2D\(uATrk,/g)?.length,1)
    assert.equal(shader.fragmentShader.match(/roadWaterRoughness\(/g)?.length,2)
    assert.match(shader.fragmentShader,mobile ? /4\. \* surface52.b/ : /T.b \* 4.0/)
    assert.equal(m.userData.wet,undefined)
    assert.equal(m.userData.wetg,undefined)
    m.dispose()
  }
}
state.dispose()
grain.dispose()
for (const [name,fps,budget] of [['low',60,1e6],['medium',30,1.3e6],['high',60,2073600],['ultra',30,3e6]] as const) {
  const q = resolveProfile(name,{mobile:true})
  assert.equal(q.fps,fps)
  assert.equal(q.pxBudget,budget)
  for (const [w,h,dpr] of [[844,390,3],[390,844,3],[1920,1080,2],[5120,2880,1]]) {
    const ratio = renderRatio(q,w,h,dpr,4096)
    assert.ok(ratio <= dpr && ratio*w <= 4096 && Math.floor(w*ratio)*Math.floor(h*ratio)<=budget)
  }
  assert.equal(resolveProfile(name,{res:'720'}).pxBudget,RES_PX['720'])
  assert.equal(resolveProfile(name,{safe:true,res:'1440'}).fps,30)
  assert.equal(resolveProfile(name,{direct:true}).gtao,false)
}
assert.equal(resolveProfile('ultra',{mobile:true,light:true}).pxBudget,1500000)
for (const hz of [60,90,120,144]) {
  const pacer = new FramePacer()
  const safety = new AdaptiveResolution(), visual = new AdaptiveResolution()
  visual.configureEffects(true,false)
  safety.setNoPost(false)
  const legacy = new AdaptiveResolution()
  let now = 0
  for (let frame=0;frame<1800;frame++) {
    pacer.tick(now += 1000/hz + .12*Math.sin(frame*.2))
    const ms = frame<480 ? 26 : 16.67
    for (const governor of [safety,visual,legacy]) { governor.cadence(60,hz); governor.sample(ms) }
    const limited = legacy.lock30 || legacy.fx>=3
    assert.equal(hybridBudget(true,safety),limited ? 6 : 10)
    assert.equal(hybridBudget(false,safety),limited ? 10 : 19)
    if (hz !== 120) assert.ok(!visual.lock40)
  }
  assert.equal(pacer.refreshHz,hz)
  pacer.reset()
  assert.ok(pacer.tick(now+10000))
  assert.ok(pacer.dtMs<20)
}
const missing: string[] = []
for (const [source,anchor] of [
  [THREE.ShaderChunk.tonemapping_fragment,'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );'],
  [THREE.ShaderChunk.tonemapping_pars_fragment,'vec3 ACESFilmicToneMapping( vec3 color ) {'],
  [THREE.ShaderChunk.lights_physical_fragment,'material.roughness = min( material.roughness, 1.0 );'],
  [THREE.ShaderChunk.lights_physical_fragment,'material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );'],
]) {
  const install = (text:string) => patchChunk(text,anchor,'// test',e=>missing.push(e))
  assert.equal(install(source),source.replace(anchor,'// test'))
  assert.equal(install(source+source),source+source)
  assert.equal(install('changed'),'changed')
}
assert.equal(missing.length,8)
const output = new OutputPass()
const grade = new OutputGrade(output.material,false)
grade.update(WeatherGrade.mood({rainRate:4,cloud:.92},false))
assert.equal(output.material.fragmentShader.match(/gl_FragColor = sRGBTransferOETF/g)?.length,1)
assert.ok(output.material.uniforms.uLevels56.value.x < 1)
output.dispose()
const plane = new PlanarWet(1920,1080)
plane.setSize(1280,720)
assert.equal(plane.bytes,640*360*12)
plane.dispose()
const probe = new ReflectionProbe(32)
const car = new THREE.Group(), hidden = new THREE.Group()
hidden.visible = false
const shadowMap = {autoUpdate:true,needsUpdate:true}
const target = new THREE.WebGLRenderTarget()
let restored = false
const renderer = {
  coordinateSystem:THREE.WebGLCoordinateSystem, shadowMap,
  getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  setRenderTarget:(rt: unknown)=>{restored = rt === target},
  render:()=>{throw new Error('test interrupted capture')},
}
probe.update(renderer as never,new THREE.Scene(),new THREE.Vector3(),[car,hidden])
assert.equal(probe.ok,false)
assert.equal(probe.texture,null)
assert.ok(car.visible && !hidden.visible && restored && shadowMap.autoUpdate && shadowMap.needsUpdate)
probe.dispose()
target.dispose()
console.log('OK · 17 looks, two road paths, projection data, profiles, cadence, field, grade, reflection recovery')

// A finished cube becomes visible only after a non-black read, even at the
// start-line wrap. Cancelled or failed captures must keep the sky bound.
const { TrackProbes } = await import('../src/render/trackProbes.ts')
const circuitStub = {
  length:1200,
  centre:(s:number) => ({x:s,y:0,z:0}),
  sample:(x:number,_z:number,_i:number,out:{s:number;i:number}) => {out.i=0;out.s=x},
}
for (const brightness of [0,127]) {
  const local = new TrackProbes(circuitStub as never)
  let reads = 0
  const gl = {...renderer,
    render:()=>{},
    readRenderTargetPixelsAsync:async (_rt:unknown,_x:number,_y:number,_w:number,_h:number,data:Uint8Array) => {
      reads++
      data.fill(brightness)
    },
  }
  const pos = new THREE.Vector3(1198,0,0), scene = new THREE.Scene()
  for (let i=0;i<30;i++) {
    if (i===15) pos.x=2
    if (i===23) pos.x=1197
    local.update(gl as never,scene,pos,[car,hidden])
    await new Promise(resolve=>setTimeout(resolve,0))
    if (i<6 || !brightness) assert.equal(local.u.uPW.value,0)
    assert.ok(local.state.length<=4)
    assert.ok(shadowMap.autoUpdate && shadowMap.needsUpdate && car.visible && !hidden.visible)
  }
  assert.ok(reads>=12)
  if (brightness) assert.ok(local.u.uPW.value>.8 && local.envLum>0)
  else assert.equal(local.err,'Sonde noire')
  local.setStudio(true)
  assert.equal(local.u.uPW.value,0)
  local.dispose()
}
