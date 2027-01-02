import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import * as T from 'three'
import { CIRCUITS } from '../src/core/circuit.ts'
import type { TrackSurface } from '../src/track/surface.ts'
import { CompactReflections, routeLayout, RouteLighting } from '../src/render/routeLighting.ts'

const assets = process.env.W11_ASSETS
const file = (id:string) => join('public/lighting',id+'.webp')
const shared = await sharp(file('pavement')).metadata()
assert.deepEqual([shared.width,shared.height],[512,768])
let panoramas=0
for(const c of Object.values(CIRCUITS)){
  const {data,info} = await sharp(file(c.id)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const vis = await sharp(file(c.id+'-vis')).raw().toBuffer({resolveWithObject:true})
  assert.deepEqual([vis.info.width,vis.info.height,vis.info.channels],[64,4096,3])
  let dark=255, bright=0
  for(let i=0;i<vis.data.length;i+=3) {
    dark = Math.min(dark,vis.data[i])
    bright = Math.max(bright,vis.data[i])
    if(c.night) assert.equal(vis.data[i+1],255)
  }
  assert.ok(dark<200 && bright>=245,c.id+' has both open and occluded sky')
  if(!assets) continue
  const {length}=JSON.parse(readFileSync(join(assets,c.trackDir,'surface.json'),'utf8'))
  const {width,height,count}=routeLayout(length)
  assert.deepEqual([info.width,info.height],[width,height],c.id)
  assert.ok(width<=4096 && height<=4096)
  panoramas+=count
  for(let i=0;i<count;i++){
    const offset=Math.floor(i/16)*76*width+(i%16)*98
    // Transparent groove, tyre and shadow overlays must not hide the solid road.
    const bottom=data[(offset+width*2+49)*4+3]
    assert.ok(bottom>200,c.id+' missing track beneath probe '+i+' ('+bottom+')')
  }
}
console.log(Object.keys(CIRCUITS).length,'circuits,',assets?panoramas+' local captures':'set W11_ASSETS for geometry checks')

const fake={length:48} as TrackSurface
const field=new RouteLighting(fake,false,new T.Texture(),new T.Texture(),new T.Texture(),'spa')
const untouched=new T.MeshPhysicalMaterial({name:'asph_new',transparent:true})
untouched.userData.mobileGround='track'
field.patch(untouched,true)
assert.equal(untouched.userData.route57,undefined)
for(const name of ['merc1','decal','carbon','tyre','glass','hub']){
  const m=new T.MeshPhysicalMaterial({name})
  field.patch(m)
  const key=m.customProgramCacheKey()
  field.patch(m)
  assert.equal(key,m.customProgramCacheKey())
  assert.equal(m.userData.route57,name==='merc1'?'paint':name==='decal'?undefined:name)
}
field.dispose()

// An incomplete or stale atlas must release every other decoded image.
const {fetch,createImageBitmap}=globalThis
try {
  let closed=0
  globalThis.fetch=async input=>String(input).endsWith('-vis.webp')?new Response(null,{status:404}):new Response('tile')
  globalThis.createImageBitmap=async ()=>({width:1,height:1,close(){ closed++ }}) as ImageBitmap
  await assert.rejects(RouteLighting.load('spa',fake,false,new AbortController().signal),/atlas/)
  assert.equal(closed,2)
  globalThis.fetch=async ()=>new Response('tile')
  await assert.rejects(RouteLighting.load('spa',fake,false,new AbortController().signal),/atlas/)
  assert.equal(closed,5)

  // The wet atlas is optional. Decode it once, even across many updates.
  const route=()=>new RouteLighting(fake,false,new T.Texture(),new T.Texture(),new T.Texture(),'spa')
  const requests:string[]=[]
  globalThis.fetch=async input=>{ requests.push(String(input)); return new Response('sides') }
  globalThis.createImageBitmap=async ()=>({width:128,height:4096,close(){ closed++ }}) as ImageBitmap
  const wet=route(), bytes=wet.bytes
  wet.prepareWet(0,0)
  wet.prepareWet(1,2)
  assert.equal(requests.length,0)
  wet.prepareWet(.8,0)
  wet.prepareWet(1,1)
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.deepEqual(requests,['./lighting/spa-sides.webp'])
  assert.ok(wet.uniforms.uSides58.value && wet.bytes>bytes)
  wet.dispose()
  assert.equal(wet.bytes,bytes)
  assert.equal(closed,6)

  // A track switch can race createImageBitmap, which ignores AbortSignal.
  const switched=route()
  globalThis.createImageBitmap=async ()=>{
    switched.dispose()
    return {width:128,height:4096,close(){ closed++ }} as ImageBitmap
  }
  switched.prepareWet(1,0)
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(switched.uniforms.uSides58.value,null)
  assert.equal(closed,7)

  // On recovery, one half-resolution panorama. No extra occlusion or
  // pavement textures, even after reusing a material on another mesh.
  requests.length=0
  const {width,height}=routeLayout(fake.length)
  const signal=new AbortController().signal
  globalThis.createImageBitmap=async (_blob,options:ImageBitmapOptions)=>{
    assert.equal(options.resizeWidth,width/2)
    assert.equal(options.resizeHeight,height/2)
    assert.equal(options.colorSpaceConversion,'none')
    return {width:width/2,height:height/2,close(){closed++}} as ImageBitmap
  }
  const compact=await CompactReflections.load('spa',fake,false,signal)
  assert.ok(compact)
  assert.equal(compact.bytes,width*height)
  assert.deepEqual(requests,['./lighting/spa.webp'])
  const paint=new T.MeshPhysicalMaterial({name:'merc1'})
  compact.patch(paint)
  const key=paint.customProgramCacheKey()
  compact.patch(paint)
  assert.equal(paint.customProgramCacheKey(),key)
  const shader={...T.ShaderLib.physical,uniforms:{}}
  paint.onBeforeCompile(shader as never,null as never)
  assert.equal(shader.fragmentShader.match(/#define COMPACT_RIVAL60/g)?.length,1)
  compact.setStudio(true)
  assert.equal(compact.uniforms.uRoute57.value.w,0)
  compact.setStudio(false)
  assert.equal(compact.uniforms.uRoute57.value.w,1)
  compact.dispose()
  assert.equal(closed,8)
  // Safari versions ignoring bitmap resize must fall back to sky only.
  globalThis.createImageBitmap=async ()=>({width,height,close(){closed++}}) as ImageBitmap
  assert.equal(await CompactReflections.load('spa',fake,false,signal),null)
  assert.equal(closed,9)
}finally{
  globalThis.fetch=fetch
  globalThis.createImageBitmap=createImageBitmap
}
