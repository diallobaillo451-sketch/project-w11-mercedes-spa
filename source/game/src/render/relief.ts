import * as T from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { fieldTeams } from './fieldOcclusion.ts'

const stride = 96*224*4
interface Bake { values:Uint8Array; triangles:number }
type Tile = Map<number,Bake>
export type Relief = Map<number,Tile>

// Optional lighting, requested alongside the panoramas. Safari before 16.4
// keeps the original materials and analytical contact mask.
export async function readRelief(file:string, signal:AbortSignal) {
  try {
    if(typeof DecompressionStream==='undefined')return null
    const response=await fetch('./lighting/relief71/'+file+'.bin',{signal})
    if(!response.ok||!response.body)return null
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }catch{return null}
}

export function parseRelief(data:Uint8Array|null):Relief|null {
  if(!data || data.length<8 || data.length>16*1024*1024)return null
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
  if(view.getUint32(0,true)!==0x71314f41)return null
  const count=view.getUint32(4,true), tiles:Relief=new Map()
  let offset=8
  for(let i=0;i<count;i++){
    if(offset+14>data.length)return null
    const id=view.getUint16(offset,true), mesh=view.getUint16(offset+2,true)
    const primitive=view.getUint16(offset+4,true), n=view.getUint32(offset+6,true)
    const triangles=view.getUint32(offset+10,true)
    offset+=14
    if(!n||!triangles||offset+n>data.length)return null
    const tile=tiles.get(id)??new Map(), key=mesh*65536+primitive
    if(tile.has(key))return null
    tile.set(key,{triangles,values:data.subarray(offset,offset+n)})
    tiles.set(id,tile)
    offset+=n
  }
  return offset===data.length ? tiles : null
}

export function bindRelief(gltf:GLTF,id:string,data:Relief) {
  const tile=data.get(id==='base'?0:Number(id.slice(1))+1)
  if(!tile)return 0
  let vertices=0
  gltf.scene.traverse(o=>{
    const mesh=o as T.Mesh
    if(!mesh.isMesh||Array.isArray(mesh.material))return
    const m=mesh.material as T.MeshStandardMaterial
    if(!m.isMeshStandardMaterial||m.transparent||m.userData.tree||m.userData.treeOrig||
       m.userData.asph||m.userData.mobileGround||m.userData.w11_class==='lamp')return
    const ref=gltf.parser.associations.get(o)
    if(ref?.meshes===undefined || ref.primitives===undefined)return
    const block=tile.get(ref.meshes*65536+ref.primitives),geo=mesh.geometry
    if(!block || geo.attributes.position.count!==block.values.length ||
      (geo.index?.count??geo.attributes.position.count)!==3*block.triangles)return
    // Raw byte 0 (also WebGL's missing attribute default) means fully open.
    geo.setAttribute('relief71',new T.BufferAttribute(block.values,1))
    vertices+=block.values.length
    if(m.userData.relief71)return
    m.userData.relief71=true
    const prior=m.onBeforeCompile,key=m.customProgramCacheKey()
    // Existing Cycles maps already contain broad skylight. Keep only a
    // local crevice term there, and leave direct lights and emission intact.
    const mapped=!!(m.userData.bakedAOInstalled||geo.hasAttribute('uv1'))
    m.onBeforeCompile=(sh,r)=>{
      prior.call(m,sh,r)
      sh.vertexShader=sh.vertexShader.replace('#include <common>',`#include <common>
        attribute float relief71;
        varying vec2 vRelief71;`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          vRelief71=vec2(mod(relief71,16.),floor(relief71/16.))/15.;`)
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        varying vec2 vRelief71;`)
        .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        {
          float cavity71=vRelief71.x;
          float roof71=vRelief71.y;
          float occlusion71=(1.-${mapped?'.29':'.53'}*cavity71)*(1.-${mapped?'.10':'.35'}*roof71);
          reflectedLight.indirectDiffuse*=occlusion71;
          reflectedLight.indirectSpecular*=mix(occlusion71,1.,.52*(1.-material.roughness));
        }`)
    }
    m.customProgramCacheKey=()=>key+'|relief71:'+Number(mapped)
    m.needsUpdate=true
  })
  return vertices
}

export function footprint(data:Uint8Array|null,id:string) {
  const index=fieldTeams.indexOf(id==='w11'?'mercedes':id)
  if(!data||index<0||data.byteLength!==stride*fieldTeams.length)return null
  const tex=new T.DataTexture(data.subarray(index*stride,(index+1)*stride),96,224)
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.needsUpdate=true
  return tex
}
