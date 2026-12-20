import * as THREE from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'

export async function loadBodyVisibility() {
  const request=new AbortController()
  const timer=setTimeout(()=>request.abort(),6000)
  try {
    const res=await fetch('./lighting/body.bin',{signal:request.signal})
    return res.ok ? await res.arrayBuffer() : null
  } catch { return null }
  finally {clearTimeout(timer)}
}

// Bind the static shell before CarRig separates the detachable aero parts.
// A different model, vertex order layout or truncated payload is a safe no-op.
export function bindBodyVisibility(gltf:GLTF,data:ArrayBuffer) {
  if(data.byteLength<8 || data.byteLength%4)return 0
  const ints=new Uint32Array(data),count=ints[1],offset=8+16*count
  if(ints[0]!==0x38314257 || offset>=data.byteLength || count>512)return 0
  const geometries=new Map<string,THREE.BufferGeometry>()
  gltf.scene.traverse(obj=>{
    const mesh=obj as THREE.Mesh
    if(!mesh.isMesh)return
    const ref=gltf.parser.associations.get(mesh)
    if(ref?.meshes!==undefined)geometries.set(ref.meshes+'/'+ref.primitives,mesh.geometry)
  })
  let first=0
  const bindings=new Map<THREE.BufferGeometry,THREE.BufferAttribute>()
  for(let i=0;i<count;i++){
    const j=2+4*i,n=ints[j+3]
    const g=geometries.get(ints[j]+'/'+ints[j+1])
    if(!g || g.getAttribute('position')?.count!==n || first!==ints[j+2] || offset+4*(first+n)>data.byteLength)return 0
    bindings.set(g,new THREE.BufferAttribute(new Uint8Array(data,offset+4*first,4*n),4,true))
    first+=n
  }
  if(offset+4*first!==data.byteLength)return 0
  for(const [g,a] of bindings)g.setAttribute('bodyCone58',a)
  return first
}

export function shadeBodyVisibility(m:THREE.MeshStandardMaterial) {
  if(!m.isMeshStandardMaterial || m.userData.shell58 || m.transparent)return
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey()
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r)
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 bodyCone58; varying vec4 vCone58;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vCone58=vec4(normalMatrix*(bodyCone58.xyz*2.-1.),bodyCone58.w);`)
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec4 vCone58;')
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        {
          float open58=clamp(vCone58.w,0.,1.);
          vec3 bent58=vCone58.xyz*inversesqrt(max(dot(vCone58.xyz,vCone58.xyz),1e-10));
          float access58=dot(reflect(-geometryViewDir,geometryNormal),bent58);
          float blocked58=(1.-open58)*(1.-.58*smoothstep(-.4,.74,access58));
          reflectedLight.indirectDiffuse*=.29+.71*open58;
          reflectedLight.indirectSpecular*=1.-.86*blocked58;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect*=1.-.93*blocked58;
          #endif
        }`)
  }
  m.customProgramCacheKey=()=>key+'|shell58'
  m.userData.shell58=true
  m.needsUpdate=true
}
