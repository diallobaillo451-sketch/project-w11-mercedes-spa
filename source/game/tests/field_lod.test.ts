import assert from 'node:assert/strict'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { readFileSync } from 'node:fs'
import { absent, deferHiddenLevel, fieldBudget, rejectBrokenParts } from '../src/render/fieldLod.ts'

{
  const car = new T.LOD(), level = new T.Group(), wheel = new T.Object3D()
  level.add(wheel)
  car.addLevel(level,0)
  level.updateMatrixWorld = deferHiddenLevel
  car.position.set(1,2,3)
  car.updateMatrixWorld(true)
  level.visible = false
  car.position.x = 14
  wheel.position.x = .8
  car.updateMatrixWorld(true)
  assert.equal(wheel.matrixWorld.elements[12],1)
  level.visible = true
  car.updateMatrixWorld()
  assert.equal(wheel.matrixWorld.elements[12],14.8)
  car.visible = false
  car.position.x = 20
  car.updateMatrixWorld(true)
  assert.equal(wheel.matrixWorld.elements[12],14.8)
  car.visible = true
  car.updateMatrixWorld()
  assert.equal(wheel.matrixWorld.elements[12],20.8)
}

const scene = new T.Group()
const body = new T.Mesh(new T.BoxGeometry(2,1.1,5.7))
const broken = new T.Mesh(new T.BoxGeometry(.2,.2,8))
const logo = new T.Mesh(new T.BoxGeometry(.1,.1,.1))
logo.position.z = 8
const scaled = new T.Mesh(new T.BoxGeometry(20,10,57))
scaled.scale.setScalar(.1)
scene.add(body, broken, scaled, logo)
scene.rotation.y = Math.PI / 2
rejectBrokenParts(scene)
assert.deepEqual(scene.children.map(o=>o.visible),[true,false,true,false])
assert.equal(absent({mode:'garage',v:0},0),true)
assert.equal(absent({mode:'dnf',v:0,out:'crash',_goneAt:5},4),false)
assert.equal(absent({mode:'dnf',v:0,out:'crash',_goneAt:5},6),true)
for (const tier of ['low','medium','high','ultra']) {
  for (const tv of [true,false]) {
    assert.equal(fieldBudget(tier,true,0,tv,true).mid,2)
    assert.equal(fieldBudget(tier,true,2,tv,true).mid,1)
    assert.equal(fieldBudget(tier,true,2,tv,true).high,0)
    assert.ok(fieldBudget(tier,true,0,tv,false).mid <= 4)
  }
}
console.log('OK · budgets, dimensions, retrait des voitures')
if (process.env.W11_ASSETS) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  // Geometry-only check. Browser coverage with textures lives in field-lab.html.
  loader.register(parser=>{ parser.assignTexture = async()=>null; return {name:'geometry-only'} })
  for (const team of ['mercedes','ferrari','redbull','mclaren','renault','alphatauri','racingpoint','alfaromeo','haas','williams']) {
    for (const level of [1,2]) {
      const file = team+'_lod'+level+'.glb'
      const data = readFileSync(process.env.W11_ASSETS+'/cars/'+file)
      const {scene} = await loader.parseAsync(Uint8Array.from(data).buffer,'')
      rejectBrokenParts(scene)
      let count = 0
      scene.traverse(o=>{
        if (!o.isMesh) return
        assert.ok(o.visible,file+' lost '+o.name)
        count++
      })
      assert.ok(count>0)
      console.log(file,count)
    }
  }
}
