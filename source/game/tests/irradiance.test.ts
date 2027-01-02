import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import * as T from 'three'
import { CIRCUITS } from '../src/core/circuit.ts'
import { Irradiance } from '../src/render/irradiance.ts'
import { bindBodyVisibility } from '../src/render/bodyVisibility.ts'
import { PlanarWet } from '../src/render/planarWet.ts'
import { asphaltU } from '../src/render/asphalt.ts'
import { NightLamps } from '../src/render/night.ts'

let total=0,samples=0
for(const c of Object.values(CIRCUITS)){
  const file='public/lighting/'+c.id
  const {data,info}=await sharp(file+'-light.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const sides=await sharp(file+'-sides.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  assert.deepEqual([sides.info.width,sides.info.height],[128,4096])
  assert.equal(info.width,1024)
  assert.equal((info.height-64)%49,0)
  assert.ok(info.height<=2048)
  const ids=new Set<number>()
  for(let i=0;i<65536;i++){
    const [col,row,,flag]=data.subarray(4*i,4*i+4)
    if(!flag)continue
    assert.equal(flag,255)
    assert.ok(col<146 && 64+(row+1)*49<=info.height)
    assert.ok(!ids.has(row*146+col))
    ids.add(row*146+col)
    const p0=4*((64+row*49)*1024+col*7)
    for(let k=0;k<49;k++){
      const p=p0+k*4096
      for(let j=0;j<7;j++)assert.ok(data[p+j*4+3]>0)
    }
    const next=(i&65280)+((i+1)&255)
    if(data[next*4+3] && data[next*4+2]===data[i*4+2]){
      const q=4*((64+data[4*next+1]*49)*1024+7*data[4*next])
      for(let k=0;k<49;k++)assert.equal(data.readUInt32LE(p0+k*4096+24),data.readUInt32LE(q+k*4096),c.id+' shared boundary')
    }
  }
  total+=ids.size*343
  if(process.env.W11_ASSETS){
    const surf=JSON.parse(readFileSync(join(process.env.W11_ASSETS,c.trackDir,'surface.json'),'utf8'))
    for(let i=0;i<surf.N;i++){
      const key=(Math.floor(surf.cx[i]/16)&255)+256*(Math.floor(surf.cz[i]/16)&255)
      assert.equal(data[4*key+3],255,c.id+' missing segment '+i)
      const level=(surf.cy[i]+.5-.75)/3+128-data[key*4+2]
      assert.ok(level>=-1 && level<=7,c.id+' height '+i)
      samples++
    }
  }
}
const texture=new T.DataTexture(new Uint8Array(4),1,1)
const field=new Irradiance(texture,true)
const m=new T.MeshPhysicalMaterial({name:'merc1'})
field.patch(m,true)
const key=m.customProgramCacheKey()
field.patch(m,true)
assert.equal(key,m.customProgramCacheKey())
field.update(2,1,true)
assert.deepEqual(field.uniforms.uState58.value.toArray(),[0,1,1])
field.dispose()
m.dispose()

const payload=readFileSync('public/lighting/body.bin')
const table=new Uint32Array(payload.buffer,payload.byteOffset,payload.length/4)
const root=new T.Group(),associations=new Map()
for(let i=0;i<table[1];i++){
  const j=2+4*i
  const mesh=new T.Mesh()
  associations.set(mesh,{meshes:table[j],primitives:table[j+1]})
  mesh.geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(3*table[j+3]),3))
  root.add(mesh)
}
const gltf={scene:root,parser:{associations}} as never
const body=Uint8Array.from(payload).buffer
assert.equal(bindBodyVisibility(gltf,body.slice(0,-4)),0)
assert.equal(bindBodyVisibility(gltf,body),92372)
const lamps=new NightLamps({n:6,p:[10,8,2,2,8,2,12,8,2,7,8,2,16,8,2,35,8,2]},CIRCUITS.marina.night!,1)
const banks=Array.from({length:4},()=>new T.Vector4())
const camera=new T.PerspectiveCamera()
lamps.update(new T.Vector3(),camera,450,1/60,banks)
assert.deepEqual(banks.map(p=>p.x),[2,7,10,12])
assert.equal(lamps.lights.length,1)
assert.equal(lamps.lights[0].position.x,2)
lamps.dispose()

const mirror=new PlanarWet(480,240),object=new T.Group(),hidden=new T.Group()
hidden.visible=false
camera.position.y=1
const r={shadowMap:{autoUpdate:true,needsUpdate:true},xr:{enabled:true},
  getRenderTarget:()=>null,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  setRenderTarget:()=>{},render:()=>{throw Error('interrupted')},
  state:{buffers:{depth:{setMask(){}}}},autoClear:true}
const track={sample:()=>({nx:0,ny:.995,nz:.09987,h:.1})}
const args=[r,new T.Scene(),camera,new T.Vector3(),track,1,[object,hidden],.1] as unknown as Parameters<PlanarWet['update']>
assert.throws(()=>mirror.update(...args),/interrupted/)
assert.ok(object.visible && !hidden.visible && r.shadowMap.autoUpdate && r.xr.enabled)
assert.equal(asphaltU.uPlW.value,0)
assert.equal(asphaltU.uPlR.value,null)
assert.ok(asphaltU.uRoadPlane.value.z>.09)
mirror.dispose()
console.log('17 circuits,',total,'irradiance probes,',samples,'verified stations, W11 shell and reflection recovery')
