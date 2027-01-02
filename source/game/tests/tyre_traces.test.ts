import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CIRCUITS } from '../src/core/circuit.ts'
import * as T from 'three'
import { rubberTransfer,SkidMarks } from '../src/render/tyreTraces.ts'
import { finishGround } from '../src/render/circuitFinish.ts'
import { preparePavement } from '../src/render/pavement.ts'
import { applyAsphalt,brakeZones,packGroove } from '../src/render/asphalt.ts'
import { applyWet,wetU } from '../src/render/weatherfx.ts'
import { finishArchitecture } from '../src/render/architecture.ts'
import { CarSpray } from '../src/render/carSpray.ts'
import { TRACK_GRID,TrackEnv } from '../src/physics/env.ts'
import type { Wheel } from '../src/physics/vehicle.ts'
import type { RaceSim } from '../src/race/sim.ts'
import { newSample,TrackSurface,type Surface,type SurfaceSample } from '../src/track/surface.ts'

const bank=new T.Vector3(-.12,1,-.05).normalize()
const road={sample(x:number,z:number,_hint:number,out:SurfaceSample){
  return Object.assign(out,{s:z,d:x,h:x*.12+z*.05,type:1,nx:bank.x,ny:bank.y,nz:bank.z})
}} as Surface
const weather={water:[0],idx:()=>0,wetness:0,rainRate:0} as unknown as TrackEnv
const wheels=Array.from({length:4},(_,i)=>({
  px:0,pz:0,r:.34,front:i<2,contact:i===0,type:1,fz:5100,kappa:.09,
  alpha:0,omega:150,slipVel:4,sample:newSample()
} as Wheel))
const w=wheels[0]
assert.equal(rubberTransfer(w,50,0),0)
w.kappa=-.98;w.slipVel=48;w.omega=0
const lock=rubberTransfer(w,50,0)
assert.ok(lock>.98)
assert.ok(rubberTransfer({...w,fz:1600},50,0)<lock)
assert.ok(rubberTransfer(w,50,1)<.05)
assert.ok(rubberTransfer({...w,kappa:0,alpha:.4},50,0)>.55)
assert.ok(rubberTransfer({...w,kappa:.7,omega:150},1,0)>.5)
assert.equal(rubberTransfer({...w,contact:false},50,0),0)

// Two independently locking cars must not draw a line between them. The
// physics pool can assign the same vehicle to a different driver mid-frame.
{
  const marks=new SkidMarks(64),geo=marks.mesh.geometry
  const cars=[0,1,2,3].map(i=>({i,wx:4*i,wz:0}))
  const slots=cars.map(r=>({wheels:wheels.map(a=>({...a,px:r.wx,sample:newSample()})),speed:50}))
  const field={cars,hybridOn:true,drives:()=>true,vehicleOf:(r:{i:number})=>slots[r.i]} as unknown as RaceSim
  const idle=wheels.map(a=>({...a,contact:false}))
  const frame=(z:number,dt=.02,eyeX=0)=>{
    for(const slot of slots)for(const w of slot.wheels){
      w.pz=z;road.sample(w.px,z,0,w.sample)
    }
    marks.update(idle,50,weather,road,dt,field,new T.Vector3(eyeX,0,0),true)
  }
  frame(0);frame(1)
  assert.equal(geo.instanceCount,3)
  assert.equal(marks.mesh.material.uniforms.uAge.value,.04)
  for(let i=0;i<3;i++){
    assert.equal(geo.attributes.start80.getX(i),4*i)
    assert.equal(geo.attributes.end80.getX(i),4*i)
  }
  frame(2,0)
  assert.equal(geo.instanceCount,3)
  frame(2,.02,150)
  frame(3)
  assert.equal(geo.instanceCount,3)
  slots[0]={...slots[0]}
  frame(4)
  assert.equal(geo.instanceCount,5)
  assert.equal(marks.rivalSegments,5)
  assert.equal(marks.playerSegments,0)
  field.hybridOn=false
  frame(5)
  assert.equal(geo.instanceCount,5)
  marks.clear()
  assert.equal(marks.rivalSegments,0)
  assert.equal(geo.instanceCount,0)
  marks.dispose()
}

const marks=new SkidMarks(8),geo=marks.mesh.geometry
const start=geo.getAttribute('start80') as T.InterleavedBufferAttribute
const end=geo.getAttribute('end80')
const left=geo.getAttribute('acrossA80'),right=geo.getAttribute('acrossB80')
function step(z:number,dt=.08){
  w.pz=z;w.px=.001*z*z
  road.sample(w.px,z,0,w.sample)
  marks.update(wheels,50,weather,road,dt)
}
step(0);step(4);step(8)
assert.equal(geo.instanceCount,6)
assert.equal(start.getW(0),0)
assert.ok(end.getW(5)>.96)
for(let i=0;i<6;i++){
  const side=new T.Vector3().fromBufferAttribute(right,i)
  assert.ok(Math.abs(side.dot(bank))<.00001)
  assert.ok(side.length()>.14 && side.length()<=.153)
  if(i)for(let k=0;k<4;k++){
    assert.equal(start.getComponent(i,k),end.getComponent(i-1,k))
    assert.equal(left.getComponent(i,k),right.getComponent(i-1,k))
  }
}
start.data.clearUpdateRanges()
step(12)
assert.equal(geo.instanceCount,8)
assert.deepEqual(start.data.updateRanges,[{start:108,count:36},{start:0,count:18}])
marks.clear()
step(0);step(4,0)
assert.equal(geo.instanceCount,0,'paused')
step(101)
assert.equal(geo.instanceCount,0,'teleport')
step(102)
w.kappa=0
step(103)
assert.ok(end.getW(1)<end.getW(0),'pressure releases over distance')
w.contact=false
step(104)
w.contact=true;w.kappa=-.98
step(105)
assert.equal(geo.instanceCount,2,'airborne gap')
w.contact=false
weather.rainRate=25
step(105,52)
assert.equal(marks.mesh.visible,false,'rain washes old deposits away')
w.contact=true;weather.rainRate=0
step(0)
const mixed={sample(x:number,z:number,hint:number,out:SurfaceSample){
  const hit=road.sample(x,z,hint,out)
  hit.type=z<2?3:2
  return hit
}} as Surface
w.pz=4;road.sample(w.px,4,0,w.sample)
marks.update(wheels,50,weather,mixed,.08)
assert.equal(geo.instanceCount,3,'cross a painted stripe and kerb in one frame')
w.pz=5;w.type=4;road.sample(w.px,5,0,w.sample);w.sample.type=4
marks.update(wheels,50,weather,road,.02)
assert.equal(geo.instanceCount,5)
assert.equal(end.getW(3),0)
assert.equal(start.getZ(4),end.getZ(3))
assert.equal(geo.getAttribute('surface80').getX(4),2)
marks.dispose()

// The same brake field and lateral variation survive live rubber updates.
const brake=brakeZones(128,4,s=>({x:Math.cos(s/81),z:Math.sin(s/81)}))
const data=brake.image.data as Uint8Array
const wander=data.filter((_,i)=>i%4===3)
packGroove(data,new Float32Array(128*TRACK_GRID.NB))
assert.deepEqual(data.filter((_,i)=>i%4===3),wander)
assert.ok(new Set(wander).size>30)
brake.dispose()
for(const [id,name] of [['interlagos','groove.002'],['montreal','groove_01'],['silverstone','groove2.001'],['sepang','Sepang691Mtl_85']]){
  const m=new T.MeshPhysicalMaterial({name,transparent:true})
  finishGround(m,id)
  const opacity=m.opacity
  preparePavement(m,id);applyWet(m);applyWet(m)
  assert.ok(opacity>0 && opacity<1 && !m.depthWrite)
  assert.equal(m.opacity,opacity)
  assert.equal(applyAsphalt(m,id),null)
  const shader={...T.ShaderLib.physical,uniforms:{} as Record<string,unknown>}
  m.onBeforeCompile(shader as never,null as never)
  assert.equal(shader.uniforms.uRubberWet80,wetU.uWet)
  assert.equal(shader.fragmentShader.split('uniform float uRubberWet80').length,2)
}
const base=new T.MeshStandardMaterial({name:'groove.001'})
finishGround(base,'interlagos')
assert.equal(base.opacity,1)
assert.ok(base.depthWrite)
for(const [src,finish] of [['M11','suite'],['M76','suite'],['M37','concrete']]){
  const m=new T.MeshPhysicalMaterial()
  m.userData={w11_src:'rmbla.004 '+src,w11_class:'building'}
  finishArchitecture(m,'interlagos')
  assert.equal(m.userData.finish52,finish)
}

const spray=new CarSpray(800,road)
const pools=spray.group.getObjectByName('rain_light_pools') as T.InstancedMesh
const matrix=new T.Matrix4(),pose=new T.Matrix4()
pose.elements[4]=-.12;pose.elements[6]=-.05
function reflect(water:number,brake:number){
  spray.begin()
  spray.push(1,0,0,0,0,-1,50,water,pose.elements,brake)
  spray.update(.016,new T.Vector3(3,2,12),{rainRate:15,wetness:1,wind:[0,0,0]})
  return pools.geometry.getAttribute('aI').getX(1)
}
assert.equal(reflect(0,0),0)
assert.ok(!pools.visible)
const wet=reflect(2,0)
assert.ok(wet>0 && pools.visible)
assert.ok(reflect(2,1)>wet)
pools.getMatrixAt(1,matrix)
for(const z of [-.5,.5])for(const x of [-.5,.5]){
  const p=new T.Vector3(x,0,z).applyMatrix4(matrix)
  assert.ok(Math.abs(p.y-.12*p.x-.05*p.z-.018)<1e-5)
}
spray.clear()
assert.ok(!pools.visible)
spray.dispose()
console.log('OK: slip, bank, joins, wrap, pause, teleport, rain, authored decals, pit glass and reflection plane')

// Optional full-track continuity check. Stress both sides of the lap seam
// and 4 m updates at 20 Hz using the original track grids, without WebGL.
if(process.env.W11_ASSETS){
  let frames=0
  for(const circuit of Object.values(CIRCUITS)){
    const dir=join(process.env.W11_ASSETS,circuit.trackDir)
    const grid=Uint8Array.from(readFileSync(join(dir,'surface.bin')))
    const surface=new TrackSurface(JSON.parse(readFileSync(join(dir,'surface.json'),'utf8')),
      new Uint16Array(grid.buffer),true,circuit.id)
    const env=new TrackEnv(surface.length,()=>0)
    const ribbon=new SkidMarks(4096)
    const buffer=(ribbon.mesh.geometry.getAttribute('start80') as T.InterleavedBufferAttribute).data
    for(const [i,wheel] of wheels.entries()){
      wheel.contact=i<2;wheel.kappa=-.93;wheel.slipVel=70
    }
    for(const interval of [1.33,4]){
      for(let s=0;s<surface.length;s+=interval){
        const p=surface.centre(s)
        for(let i=0;i<2;i++){
          const d=(i?-.82:.82)+Math.sin(s*.015),a=wheels[i]
          a.px=p.x-p.tz*d;a.pz=p.z+p.tx*d
          a.type=surface.sample(a.px,a.pz,p.i,a.sample).type
        }
        const version=buffer.version
        ribbon.update(wheels,80,env,surface,interval/80)
        if(s || interval===4)assert.ok(buffer.version>version,circuit.id+' at '+s)
        frames++
      }
      assert.equal(ribbon.mesh.geometry.instanceCount,4096)
      assert.ok(buffer.array.every(Number.isFinite))
    }
    ribbon.dispose()
  }
  console.log(Object.keys(CIRCUITS).length,'tracks,',frames,'updates')
}
