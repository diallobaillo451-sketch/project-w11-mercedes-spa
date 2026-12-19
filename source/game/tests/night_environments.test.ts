import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three'
import { CIRCUITS } from '../src/core/circuit.ts'
import { finishArchitecture, finishOf } from '../src/render/architecture.ts'
import { NightLamps } from '../src/render/night.ts'
import { applyNightTile } from '../src/render/nightlight.ts'
import { applyWetGeneric } from '../src/render/weatherfx.ts'

assert.equal(T.REVISION, '187', 'Check Three shader hooks before upgrading')
assert.deepEqual(Object.values(CIRCUITS).filter(c=>c.night).map(c=>c.id).sort(), ['marina','yas'])
assert.equal(finishOf('yas','tentrail_48','building'),'suite')
assert.equal(finishOf('yas','tentrail_88','lamp'),null)
assert.equal(finishOf('marina','11001Mtl_33','building'),'tower')
assert.notEqual(finishOf('marina','11001Mtl_75','building'),'tower')
assert.equal(finishOf('spa','11001Mtl_33','building'),'cladding')
const root = new T.Group()
const lm = {tex:new T.Texture(),box:new T.Vector4(0,0,1,1)}
for(const [id,name,cls,code] of [
  ['yas','tentrail_48','building','interior52'], ['yas','tentrail_6','stand','rim'],
  ['yas','tentrail_67','building','wash52'], ['marina','11001Mtl_23','building','offices52'],
  ['marina','11001Mtl_67','building','uplight52'], ['marina','11001Mtl_84','banner','vertical52'],
  ['marina','11001Mtl_14','road','original52']
]){
  root.clear()
  const m = new T.MeshStandardMaterial({name,map:new T.Texture()})
  m.userData={w11_src:name,w11_class:cls}
  root.add(new T.Mesh(new T.BoxGeometry(),m))
  finishArchitecture(m,id)
  applyWetGeneric(m)
  for(let i=0;i<2;i++) applyNightTile(root,lm,null,id==='yas')
  const shader={...T.ShaderLib.standard,uniforms:{}}
  m.onBeforeCompile(shader as never,null as never)
  assert.ok(shader.fragmentShader.includes(code),name)
  assert.equal(shader.fragmentShader.match(/uniform sampler2D uNL;/g)?.length,1)
  assert.ok(shader.fragmentShader.includes('gwet'))
}
const data={n:2,p:[-50,10,2,30,10,2]}
for(const id of ['marina','yas']){
  const cam=new T.PerspectiveCamera()
  const intensity=[]
  for(const fps of [30,60,120]){
    const lighting=new NightLamps(data,CIRCUITS[id].night,1)
    assert.equal(lighting.n,2)
    assert.equal(lighting.group.children.filter(o=>o instanceof T.Points).length,1)
    assert.equal(lighting.group.children.filter(o=>o instanceof T.Mesh).length,0)
    assert.equal(lighting.lights.length,1)
    const car=new T.Vector3(-49,1,0)
    for(let i=0;i<fps;i++) lighting.update(car,cam,360,1/fps)
    intensity.push(lighting.lights[0].intensity)
    assert.equal(lighting.lights[0].position.x,-50)
    for(let i=0;i<fps;i++) lighting.update(new T.Vector3(30,0,0),cam,360,1/fps)
    assert.equal(lighting.lights[0].position.x,30)
    lighting.dispose()
  }
  assert.ok(Math.max(...intensity)-Math.min(...intensity)<.01)
}
if (process.env.W11_ASSETS) {
  const base=process.env.W11_ASSETS
  for(const c of Object.values(CIRCUITS)){
    const dir=join(base,c.sceneDir), names=new Map()
    const files=readdirSync(dir).filter(f=>f.endsWith('.gltf'))
    assert.ok(files.length)
    for(const f of files){
      const gltf=JSON.parse(readFileSync(join(dir,f),'utf8'))
      for(const m of gltf.materials??[]) names.set(m.name,m)
    }
    const all=[...names.values()]
    const emission=all.filter(m=>m.emissiveTexture)
    if(c.night){
      const ld=JSON.parse(readFileSync(join(base,c.trackDir,'lamps.json'),'utf8'))
      assert.equal(ld.p.length,ld.n*3)
      assert.ok(ld.p.every(Number.isFinite))
      const png=readFileSync(join(base,c.trackDir,'lightmap.png'))
      const lm=JSON.parse(readFileSync(join(base,c.trackDir,'lightmap.json'),'utf8'))
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[lm.w,lm.h])
      assert.ok(emission.every(m=>m.emissiveTexture.index===m.pbrMetallicRoughness.baseColorTexture.index))
    }
    console.log(c.id,files.length,all.length,all.filter(m=>m.normalTexture).length,emission.length,
      all.filter(m=>m.pbrMetallicRoughness?.metallicRoughnessTexture).length)
  }
}
