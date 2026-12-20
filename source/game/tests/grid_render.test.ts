import { strict as assert } from 'node:assert'
import { Group, PerspectiveCamera, Scene } from 'three'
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
