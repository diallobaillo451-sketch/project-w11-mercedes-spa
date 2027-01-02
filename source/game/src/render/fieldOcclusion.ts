import * as THREE from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'

// These stable IDs are also used by tools/lighting/field.mjs.
export const fieldTeams=['mercedes','ferrari','redbull','mclaren','renault','alphatauri','racingpoint','alfaromeo','haas','williams']

/** One shared view per original GLB primitive. Invalid or absent entries leave
 * the ordinary PBR material in use. No copies per driver or per wheel. */
export function bindFieldOcclusion(gltf:GLTF,team:string,lod:0|1,data:ArrayBuffer) {
  if(data.byteLength<12)return 0
  const [signature,length,total]=new Uint32Array(data,0,3)
  const offset=12+28*length
  if(signature!==0x39314c46 || offset+total!==data.byteLength || length>2048)return 0
  const id=fieldTeams.indexOf(team)
  if(id<0)return 0
  const records=new Uint32Array(data,12,length*7)
  const meshes=new Map<string,THREE.BufferGeometry>()
  gltf.scene.traverse(o=>{
    const mesh=o as THREE.Mesh
    if(!mesh.isMesh)return
    const a=gltf.parser.associations.get(o)
    if(a?.meshes!==undefined)meshes.set(a.meshes+'/'+a.primitives,mesh.geometry)
  })
  const bindings=new Map<THREE.BufferGeometry,THREE.BufferAttribute>()
  for(let i=0;i<records.length;i+=7){
    if(records[i]!==id||records[i+1]!==lod)continue
    const geo=meshes.get(records[i+2]+'/'+records[i+3]),n=records[i+4],start=records[i+6]
    if(!geo || !n || geo.attributes.position.count!==n || geo.index?.count!==records[i+5] || start+n>total)return 0
    bindings.set(geo,new THREE.BufferAttribute(new Uint8Array(data,offset+start,n),1,true))
  }
  for(const [g,a] of bindings)g.setAttribute('cavity59',a)
  return bindings.size
}

export async function loadFieldOcclusion(signal:AbortSignal){
  try{
    const res=await fetch('./lighting/field.bin',{signal})
    return res.ok ? await res.arrayBuffer() : null
  }catch{return null}
}

/** An unbound float attribute reads zero on the merged far LOD. Restore open
 * sky progressively before that transition. Direct sunlight stays separate. */
export function shadeFieldOcclusion(m:THREE.MeshStandardMaterial) {
  if(m.userData.cavity59 || m.transparent)return
  const previous=m.onBeforeCompile,key=m.customProgramCacheKey()
  m.onBeforeCompile=(sh,r)=>{
    previous.call(m,sh,r)
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float cavity59; varying float vBlock59;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBlock59=cavity59;')
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying float vBlock59;')
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        {
          float block59=vBlock59*(1.-smoothstep(42.,88.,length(vViewPosition)));
          float access59=1.-block59*(.83+.14*block59);
          reflectedLight.indirectDiffuse*=access59;
          reflectedLight.indirectSpecular*=mix(access59,1.,.24*material.roughness);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect*=access59;
          #endif
        }`)
  }
  m.customProgramCacheKey=()=>key+'|field-occlusion59'
  m.userData.cavity59=true
  m.needsUpdate=true
}

export function shadeShell(root:THREE.Object3D) {
  root.traverse(o=>{
    const mesh=o as THREE.Mesh
    if(!mesh.isMesh || !mesh.geometry.hasAttribute('cavity59'))return
    for(const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) if(m.isMeshStandardMaterial)shadeFieldOcclusion(m)
  })
}
