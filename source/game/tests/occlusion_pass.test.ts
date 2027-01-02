import assert from 'node:assert/strict'
import * as T from 'three'
import { CircuitAO } from '../src/render/circuitAO.ts'
import { Crowd } from '../src/render/crowd.ts'

// Inject a driver failure after the normal override. The next camera must
// still see the correct crowd, cutouts, transforms and shadow refresh flags.
const scene=new T.Scene(), camera=new T.PerspectiveCamera()
const ao=new CircuitAO(scene,camera,16,16)
const data=new ArrayBuffer(20)
new Uint32Array(data)[0]=1
const people=new Crowd(data)
const stand=new T.Mesh(), fence=new T.Mesh(), hidden=new T.Mesh()
fence.material.alphaTest=.5
hidden.visible=false
scene.add(people.group,stand,fence,hidden)
const previous=new T.MeshBasicMaterial()
scene.overrideMaterial=previous
const shadowMap={autoUpdate:true,needsUpdate:false}
const renderer={shadowMap,getClearColor(){},getClearAlpha(){return 1},
  setRenderTarget(){},setClearColor(){},setClearAlpha(){},clear(){},
  render(){
    assert.equal(scene.matrixWorldAutoUpdate,false)
    assert.deepEqual(shadowMap,{autoUpdate:false,needsUpdate:false})
    assert.equal(people.group.visible,false)
    assert.ok(stand.visible && !fence.visible && !hidden.visible)
    throw new Error('test interruption')
  }}
const rt=new T.WebGLRenderTarget(16,16)
for(const enabled of [true,false]){
  shadowMap.autoUpdate=enabled
  shadowMap.needsUpdate=!enabled
  scene.matrixWorldAutoUpdate=enabled
  people.group.visible=enabled
  assert.throws(()=>ao.render(renderer as unknown as T.WebGLRenderer,rt,rt,0,false),/test interruption/)
  assert.equal(people.group.visible,enabled)
  assert.ok(stand.visible && fence.visible && !hidden.visible)
  assert.equal(scene.overrideMaterial,previous)
  assert.equal(scene.matrixWorldAutoUpdate,enabled)
  assert.deepEqual(shadowMap,{autoUpdate:enabled,needsUpdate:!enabled})
}
ao.dispose()
rt.dispose()
console.log('Occlusion state, shadow refresh and crowd isolation OK')
