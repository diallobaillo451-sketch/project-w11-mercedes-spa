// Test the shipped GLBs without a DOM. W11_ASSETS enables the driver clip
// from the published W11 and position checks against each team seat.
import { strict as assert } from 'node:assert'
import { readFileSync as read } from 'node:fs'
import { resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { AnimationMixer, Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { attachSteering, layouts } from '../src/render/steering.ts'
import { DriverGrip, steeringArm } from '../src/render/driverGrip.ts'

await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
async function decode(path:string){
  const doc=await io.read(path)
  for(const t of doc.getRoot().listTextures())t.dispose()
  for(const ext of doc.getRoot().listExtensionsUsed())ext.dispose()
  const file=await io.writeBinary(doc)
  return new GLTFLoader().parseAsync(file.slice().buffer,'')
}
const base=process.env.W11_ASSETS
const driver=base ? await decode(resolve(base,'assets/w11_lh2020_high.glb')) : null
const sources=new Set<string>()
let worst=0,poses=0
for(const [id,layout] of Object.entries(layouts)){
  const {scene}=await decode('public/cars/steering77/'+id+'.glb')
  const wheel=scene.getObjectByName('STEERING_WHEEL')!
  assert(wheel && wheel.userData.team===id && wheel.userData.author)
  assert.match(wheel.userData.license,/CC-BY-NC-SA-4.0/)
  sources.add(wheel.userData.source)
  const bounds=new Box3().setFromObject(wheel,true).getSize(new Vector3())
  assert(Math.abs(bounds.x*500-layout.half)<2,id+' grip spacing')
  assert(bounds.y<.2 && bounds.z<.15,id+' outside cockpit')
  assert.throws(()=>attachSteering(new Group(),'w11',scene,[0,0,0]))
  if(!driver || !base)continue
  const seat=JSON.parse(read(resolve(base,'cars/'+id+'.json'),'utf8')).seat_gltf
  const car=new Group()
  car.rotation.set(.05,1.3,-.08)
  car.position.set(-720,53,400)
  attachSteering(car,id,scene,seat)
  const mount=new Group()
  mount.position.fromArray(seat)
  mount.add(driver.scene.getObjectByName('DRV_rig')!)
  car.add(mount)
  const clip=driver.animations.find(c=>c.name==='steer')!
  const mixer=new AnimationMixer(car),action=mixer.clipAction(clip)
  action.play();action.paused=true;action.time=clip.duration/2;mixer.update(0)
  car.updateMatrixWorld(true)
  const arms=(['L','R'] as const).map(s=>steeringArm(car,wheel,s)!)
  assert(arms.every(Boolean))
  const solver=new DriverGrip(),origin=wheel.position.z
  for(const pull of [0,.035])for(let deg=-90;deg<=90;deg+=3){
    wheel.rotation.z=-deg*Math.PI/180
    wheel.position.z=origin+pull
    action.time=Math.min(clip.duration-.0001,(deg+90)*clip.duration/180)
    mixer.update(0)
    for(const a of arms){
      solver.solve(a,wheel)
      const wrist=wheel.worldToLocal(a.h.getWorldPosition(new Vector3()))
      const elbow=car.worldToLocal(a.lower.getWorldPosition(new Vector3()))
      worst=Math.max(worst,wrist.distanceTo(a.wrist))
      assert(Math.abs(elbow.x)<.275,id+' elbow')
      assert(a.h.quaternion.toArray().every(Number.isFinite))
      poses++
    }
  }
  mixer.stopAllAction()
  driver.scene.add(mount.children[0])
}
assert.equal(sources.size,9)
assert(worst<.001,'wrist drift '+worst)
console.log({originals:sources.size,poses,worst})
