import assert from 'node:assert/strict'
import * as T from 'three'
import { AdaptiveResolution } from '../src/quality/quality.ts'
import { CameraRig } from '../src/render/cameras.ts'
import { TrackVisibility } from '../src/render/trackVisibility.ts'
import { gridPaint } from '../src/render/gridPaint.ts'
import { FlatSurface } from '../src/track/surface.ts'
const a=new AdaptiveResolution()
a.setNoPost(true)
const run=(ms:number,n:number)=>{for(let i=0;i<n;i++){a.cadence(60,120);a.sample(ms)}}
run(16.7,300)
assert.equal(a.step,0)
run(23,420)
assert.equal(a.cadence(60,120),40)
run(34,400)
assert.equal(a.cadence(60,120),30)
for(let i=0;i<3000;i++)a.sample(1000/a.cadence(60,120))
assert.equal(a.cadence(60,120),60)
assert.equal(a.cadence(30),30)
const phone = new AdaptiveResolution()
phone.setNoPost(true)
for (let frame=0; frame<900; frame++) {
  assert.notEqual(phone.cadence(60,60),40)
  phone.sample(23)
}
assert.equal(phone.cadence(60,60),30)
const t=new FlatSurface()
for (const gp of ['bra','emi'] as const) {
 const m=gridPaint(t as never,gp)
 assert.equal(m.geometry.index!.count,600)
 assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
}
const rig=new CameraRig(2,1200,{length:0} as never),car=new T.Group(),eye=new T.Vector3(0,1.2,.15)
rig.setMode('tcam')
rig.update(car,eye,eye,0,1/60,0,0)
assert.equal(rig.cam.fov,56)
for(let j=0;j<120;j++)rig.update(car,eye,eye,92,1/60,0,0)
assert.ok(Math.abs(rig.cam.fov-60.95)<.06)
rig.tcamFx=0
for(let j=0;j<120;j++)rig.update(car,eye,eye,92,1/60,0,0)
assert.ok(Math.abs(rig.cam.fov-56)<.06)
// At 270 km/h the old world-space smoothing added 4–5 m to the
// deliberate pullback. Hold the rear axle at the same size across cadences.
for(const hz of [30,60,120]){
  rig.setMode('chase')
  car.position.set(0,0,0)
  for(let n=0;n<3*hz;n++){
    car.position.z-=75/hz
    rig.update(car,eye,eye,75,1/hz,0,0)
  }
  rig.cam.updateMatrixWorld()
  assert(Math.abs(rig.cam.position.z-car.position.z-6.1567)<.01)
  const wheelX=new T.Vector3(1,.3,car.position.z+1.82).project(rig.cam).x
  assert(Math.abs(wheelX-.212)<.003)
  car.position.z=0
  rig.update(car,eye,eye,0,1/hz,0,0)
  assert(Math.abs(rig.cam.position.z-5.84)<.01)
}
const vis=new TrackVisibility(),track=new T.Group(),tile=new T.Group()
track.add(tile)
const wall=new T.Mesh(new T.BoxGeometry(150,2,1))
wall.position.z=30
wall.updateMatrix()
wall.matrixAutoUpdate=false
tile.add(wall)
vis.register(tile)
const camera=new T.PerspectiveCamera(60,2,.1,500)
vis.begin(track,camera)
assert.ok(!wall.visible)
vis.end()
assert.ok(wall.visible)
camera.rotation.y=Math.PI
vis.begin(track,camera)
assert.ok(wall.visible)
vis.end()
console.log('OK · cadence, T-cam, grid paint, reverse camera culling')
