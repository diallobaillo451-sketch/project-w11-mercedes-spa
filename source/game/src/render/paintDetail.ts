import * as THREE from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { fieldTeams } from './fieldOcclusion.ts'

export function paintedBody(root: THREE.Object3D) {
  let body: THREE.Mesh | undefined
  root.updateMatrixWorld(true)
  root.traverse(o=>{
    const mesh=o as THREE.Mesh
    if(!mesh.isMesh || Array.isArray(mesh.material) || !/_paint$/i.test(mesh.material.name) || !mesh.geometry.index)return
    if(!body || body.geometry.index!.count<mesh.geometry.index.count)body=mesh
  })
  return body
}

export async function loadPaintDetail() {
  try {
    const response=await fetch('./lighting/paint.bin')
    if(!response.ok)return null
    const [data]=await Promise.all([response.arrayBuffer(),MeshoptDecoder.ready])
    return data
  } catch {return null}
}

/** Rebuild the intermediate shell from selected HD vertices. This keeps UV
 * islands separate at livery seams. Copy only referenced vertices, so phones
 * can discard the source model, including its high-resolution vertex buffers. */
export function restorePaintDetail(hi:THREE.Object3D,mid:THREE.Object3D,team:string,data:ArrayBuffer) {
  const id=fieldTeams.indexOf(team), stride=6
  if(id<=0 || data.byteLength<4*(1+fieldTeams.length*stride))return false
  const head=new Uint32Array(data,0,1+fieldTeams.length*stride)
  const [size,faces,oldCount,count,start,len]=head.subarray(1+stride*id)
  if(head[0]!==0x39544e50 || !count || count%3 || count>oldCount || start+len>data.byteLength)return false
  const src=paintedBody(hi),dst=paintedBody(mid)
  if(!src || !dst || !src.matrixWorld.equals(dst.matrixWorld) || dst.geometry.index?.count!==oldCount ||
    src.geometry.index?.count!==faces || src.geometry.attributes.position.count!==size || size>65535)return false
  const g=src.geometry, idx=new Uint16Array(count)
  try {
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(idx.buffer),count,2,new Uint8Array(data,start,len))
  } catch {return false}
  const map=new Int32Array(size).fill(-1), vertices:number[]=[]
  for(let i=0;i<idx.length;i++){
    const v=idx[i]
    if(v>=size)return false
    if(map[v]<0)map[v]=vertices.push(v)-1
    idx[i]=map[v]
  }
  if(vertices.length>dst.geometry.attributes.position.count)return false
  const result=new THREE.BufferGeometry()
  result.setIndex(new THREE.BufferAttribute(idx,1))
  for(const name of ['position','normal','uv','cavity59']){
    const a=g.attributes[name]
    if(!a){
      if(name==='cavity59')continue
      return false
    }
    const attr=name==='cavity59' ? new THREE.Uint8BufferAttribute(vertices.length,1,true)
      : new THREE.Float32BufferAttribute(vertices.length*a.itemSize,a.itemSize)
    for(let i=0;i<vertices.length;i++)for(let k=0;k<a.itemSize;k++)attr.setComponent(i,k,a.getComponent(vertices[i],k))
    result.setAttribute(name,attr)
  }
  result.computeBoundingBox()
  result.computeBoundingSphere()
  dst.geometry=result
  return true
}
