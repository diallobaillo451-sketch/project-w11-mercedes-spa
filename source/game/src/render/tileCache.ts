import type { Mesh,Object3D } from 'three'

// Meshopt and interleaved attributes can share one backing allocation.
// Count each retained buffer once, including unused portions of the views.
export function retainedGeometry(root:Object3D){
  const seen=new Set<ArrayBufferLike>()
  let bytes=0
  function count(buf?:ArrayBufferLike){
    if(buf && !seen.has(buf)){seen.add(buf);bytes+=buf.byteLength}
  }
  root.traverse(obj=>{
    const g=(obj as Mesh).geometry
    if(!g)return
    count(g.index?.array?.buffer)
    for(const attr of Object.values(g.attributes))count(attr.array?.buffer)
  })
  return bytes
}

/** CPU cache only. Detach and release the GPU geometry before parking.
 * The circuit owns shared materials and textures across all detail levels. */
export class TileCache {
  private items=new Map<string,{root:Object3D,bytes:number,sourceBytes:number}>()
  bytes=0
  evictions=0
  has(id:string){return this.items.has(id)}
  take(id:string){
    const item=this.items.get(id)
    if(item){this.items.delete(id);this.bytes-=item.bytes}
    return item?.root
  }
  put(id:string,root:Object3D,sourceBytes:number,limit:number,tiles:{loaded:Set<string>,bytes:number}){
    this.take(id)
    const bytes=retainedGeometry(root)
    this.items.set(id,{root,bytes,sourceBytes})
    this.bytes+=bytes
    while(this.bytes>limit && this.items.size){
      const first=this.items.keys().next().value!
      const previous=this.items.get(first)!
      this.take(first)
      if(tiles.loaded.delete(first))tiles.bytes=Math.max(0,tiles.bytes-previous.sourceBytes)
      this.evictions++
    }
  }
  clear(dispose:(root:Object3D)=>void){
    for(const {root} of this.items.values())dispose(root)
    this.items.clear()
    this.bytes=0
  }
}
