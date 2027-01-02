import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {fieldTeams} from '../src/render/fieldOcclusion.ts'
import {Grove} from '../src/render/flora/grove.ts'

Object.defineProperty(globalThis,'location',{value:{search:'?tyre2=0',href:'http://localhost/'}})
const {FieldView}=await import('../src/render/fieldView.ts')
const root=process.env.W11_ASSETS??'public'
const file=read(root+'/lighting/relief71/formation.bin')
const data=file[0]===31?gunzipSync(file):file
const cam=new T.PerspectiveCamera(54,2,.1,2200)
const wet={wind:[5,0,6],wetness:.71,cloud:.1},sun=new T.Vector3(.3,.4,.5)
const track=JSON.parse(read(root+'/track/surface.json','utf8'))
const triangles:number[]=[]
for (const mobile of [false,true]) {
  const grid=new FieldView({scene:new T.Scene(),mobile,footprintData:data,sun:new T.DirectionalLight(),
    sunDir:sun,circuit:{night:false},q:{name:'medium'}})
  const cars=Array.from({length:19},(_,i)=>({id:''+i,team:fieldTeams[i%10],tyre:{c:'M'}}))
  for(const t of fieldTeams) grid.protos.set(t,{l1:new T.Group(),l2:new T.Group()})
  grid.buildViews({cars})
  const meshes=grid.root.children.filter(c=>c.isMesh)
  // Every rival needs a ground contact, including the compact mobile grid.
  assert.equal(meshes.length,19)
  const maps=new Set(meshes.map(m=>m.material.map))
  assert.equal(maps.size,10)
  assert.equal(new Set(meshes.map(m=>m.geometry)).size,1)
  let releases=0
  for(const map of maps)map.addEventListener('dispose',()=>releases++)
  grid.resetCircuit()
  assert.equal(releases,maps.size)
  assert.ok(meshes.every(m=>!m.parent))
  const f=new Grove(Uint8Array.from(read(root+'/assets/flora66/spa72.bin')).buffer,
    'spa','medium',new T.Texture(),undefined,false,false)
  // Both the crown and its shadow must follow the same gusts.
  for(const mat of [f.materials.near,f.materials.depth]){
    const shader={...T.ShaderLib[mat.isMeshDepthMaterial?'depth':'standard'],uniforms:{}}
    mat.onBeforeCompile(shader)
    assert.ok(shader.vertexShader.includes('pulse66'))
    assert.equal(shader.uniforms.uGust66.value,f.wind)
  }
  for(let i=0;i<track.N;i+=21){
    const j=(i+24)%track.N
    cam.position.set(track.cx[i],track.cy[i]+1.6,track.cz[i])
    cam.lookAt(track.cx[j],track.cy[j]+1.6,track.cz[j])
    cam.updateMatrixWorld()
    f.update(cam,780,.24,wet,sun,0)
    if(!mobile) triangles.push(f.stats.triangles)
    else assert.equal(f.stats.triangles,triangles[i/21])
  }
  assert.equal(f.wind.z,wet.wetness)
  assert.ok(f.wind.x>0 && f.wind.y>0 && f.wind.w>0)
  f.dispose()
}
console.log('Mobile and desktop scenery checked at',triangles.length,'camera positions')
