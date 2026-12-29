import assert from 'node:assert/strict'
import * as T from 'three'
import {CarRig} from '../src/render/carRig.ts'

// Simulate the shared driver being reparented before a texture arrives.
function rig() {
  const scene=new T.Group()
  for(const name of ['FL','FR','RL','RR']) {
    const hub=new T.Group(),spin=new T.Group()
    hub.name='W_'+name
    spin.name=hub.name+'_spin'
    hub.add(spin)
    scene.add(hub)
  }
  return new CarRig({scene,animations:[]},1)
}
const first=rig(),second=rig()
const helmet=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({name:'Helmet_Base',map:new T.Texture()}))
first.root.add(helmet)
const old=new T.Texture(),current=new T.Texture()
let released=0
old.addEventListener('dispose',()=>released++)
let complete!:()=>void
const pending=first.setDriver('ham',async path=>{
  assert.equal(path,'./cars/helmets82/ham.ktx2')
  await new Promise<void>(resolve=>{complete=resolve})
  return old
},false)
second.root.add(helmet)
second.adoptDriver(first)
await second.setDriver('lec',async()=>current,false)
complete()
await pending
assert.equal(second.driverId,'lec')
assert.equal(helmet.material.map,current)
assert.equal(current.wrapT,T.RepeatWrapping)
assert.equal(released,1)
const change=second.setDriver('ham',async()=>old,false)
await second.setDriver('lec',async()=>current,false)
await change
assert.equal(second.driverId,'lec')
assert.equal(helmet.material.map,current)
assert.equal(released,2)
console.log('Helmet load, car swap and driver reselection passed')
