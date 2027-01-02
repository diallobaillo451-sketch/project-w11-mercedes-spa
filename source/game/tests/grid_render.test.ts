import { strict as assert } from 'node:assert'
import { Group, PerspectiveCamera, Scene, MeshPhysicalMaterial, ShaderLib } from 'three'
import { GridReflections, appleDevice } from '../src/render/gridReflections.ts'
import { adaptExposure } from '../src/render/grade.ts'

assert.ok(appleDevice('iPhone','',0,''))
assert.ok(appleDevice('Macintosh','MacIntel',5,''))
assert.ok(appleDevice('Macintosh','MacIntel',0,'ANGLE (Apple, Apple M3, Metal)'))
assert.ok(!appleDevice('Macintosh','MacIntel',0,'Intel'))
assert.ok(!appleDevice('Android','',5,'Adreno'))
function sample(fps:number){
  let ev=0
  for(let i=0;i<fps;i++)ev=adaptExposure(ev,-.4,1/fps,1.3,.38)
  return ev
}
assert.ok(Math.abs(sample(30)-sample(120))<1e-7)
assert.ok(Math.abs(sample(60))>.35)
const s=new Scene(),field=new Group(),player=new Group(),cam=new PerspectiveCamera()
s.add(player,field)
field.name='field'
const grid=new GridReflections()
grid.limit=2
for(const x of [3,0,51,2.4]) {
  const car=new Group()
  car.userData.team60='ferrari'
  car.position.x=x
  car.visible=x!==0
  field.add(car)
}
s.updateMatrixWorld()
grid.update(s,player,'w11',cam,0)
const u=grid.uniforms
assert.equal(u.uCount60.value,2)
assert.equal(u.uPose60.value[1].x,2.4)
assert.ok(u.uTint60.value[1].x>u.uTint60.value[1].z)
grid.update(s,player,'w11',cam,2)
assert.equal(u.uCount60.value,0)
field.visible=false
grid.update(s,player,'w11',cam,0)
assert.equal(u.uCount60.value,0)

// The simulation writes local transforms before scene traversal. Pick up
// these changes immediately, including bank, and never reuse a stale slot.
field.visible=true
const rival=field.children[3]
rival.rotation.z=.21
rival.position.x=1.96
grid.update(s,player,'w11',cam,0)
assert.equal(u.uRight63.value[0].w,0)
assert.equal(u.uRight63.value[1].w,1)
assert.ok(Math.abs(u.uRight63.value[1].y-Math.sin(.21))<1e-6)
assert.equal(u.uPose60.value[1].x,1.96)
rival.visible=false
grid.update(s,player,'w11',cam,0)
assert.equal(u.uPose60.value[1].x,3)

// A single car is visible in the road and glass, never in its own paint.
field.visible=false
player.userData.rain75=1
for(const kind of ['compact','road','window'] as const){
  const receiver=new MeshPhysicalMaterial()
  grid.patchReceiver(receiver,kind)
  grid.patchReceiver(receiver,kind)
  const sh={...ShaderLib.physical,uniforms:{} as Record<string,unknown>}
  receiver.onBeforeCompile(sh as never,null as never)
  assert.equal(sh.uniforms.uReceivers75,u.uReceivers75)
  assert.equal(sh.fragmentShader.split('float film75=').length,2)
  assert.match(sh.fragmentShader,/uAtlasReady63 && film75/)
  assert.match(sh.fragmentShader,kind==='compact'?/waterMm/:kind==='road'?/aWmm/:/\.24,material.roughness/)
  assert.ok(sh.fragmentShader.indexOf('float film75=')<sh.fragmentShader.indexOf('#include <lights_fragment_end>'))
}
grid.update(s,player,'ferrari',cam,0)
assert.equal(u.uReceivers75.value,1)
assert.equal(u.uCount60.value,0)
assert.equal(u.uBack63.value[0].w,1)
assert.equal(u.uRight63.value[0].w,1)
grid.update(s,player,'ferrari',cam,2)
assert.equal(u.uReceivers75.value,0)
grid.dispose()
assert.equal(u.uAtlasReady63.value,false)

// Two mobile receiver slots, three candidates plus the camera car. Keep
// the nearby sidepod in paint and the two cars ahead in the wet road.
field.visible=true
const [behind,first,farther,second]=field.children
behind.position.set(0,0,9)
first.visible=second.visible=true
first.position.set(0,0,-10)
second.position.set(0,0,-15)
farther.position.set(0,0,-15.1)
first.userData.rear91={cx:.02,cy:.47,cz:2.55,ex:.49,ey:.89}
grid.update(s,player,'w11',cam,0)
assert.equal(u.uPose60.value[0].z,0)
assert.equal(u.uPose60.value[1].z,-10)
assert.deepEqual(grid.road.uPose60.value.map(p=>p.z),[-10,-15])
assert.deepEqual(grid.road.uRear91.value[0].toArray(),[.02,.47,.49,.89])
first.userData.noWing91=true
grid.update(s,player,'w11',cam,0)
assert.equal(grid.road.uRear91.value[0].z,-1)
cam.rotation.y=Math.PI
grid.update(s,player,'w11',cam,1)
assert.equal(grid.road.uPose60.value[0].z,9)
cam.position.z=-4
grid.update(s,player,'w11',cam,1)
assert.deepEqual(grid.road.uPose60.value.map(p=>p.z),u.uPose60.value.map(p=>p.z))
