import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { CircuitId } from '../core/circuit.ts'
import { GantryLight } from './gantryLight.ts'

const path='./assets/boards96/'

// Blender packs one mesh per streaming tile. The same template is used by
// the full tile and the distant LOD. Replacing a tile must not evict the atlas.
export async function readBoards(buffer:ArrayBuffer) {
  const {scene}=await new GLTFLoader().parseAsync(buffer,'')
  const tiles=new Map<string,T.BufferGeometry>()
  scene.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const g=obj.geometry as T.BufferGeometry
    if(tiles.has(obj.name) || !g.index || !g.attributes.position || !g.attributes.uv)
      throw Error('Invalid circuit signage '+obj.name)
    g.computeVertexNormals()
    g.userData.panels=obj.userData.panels
    tiles.set(obj.name,g)
    obj.material.dispose()
  })
  return tiles
}

async function download(file:string,signal:AbortSignal){
  const r=await fetch(path+file,{signal})
  if(!r.ok)throw Error(file+' HTTP '+r.status)
  return r
}

export class TrackBoards {
  readonly lighting=new GantryLight()
  get print(){return this.material?.map}
  private material?:T.MeshStandardMaterial
  private tiles=new Map<string,T.BufferGeometry>()
  private disposed=false

  async load(id:CircuitId,an:number,compact:boolean,night:boolean,signal:AbortSignal){
    const [tiles,blob]=await Promise.all([
      download(id+'.glb',signal).then(r=>r.arrayBuffer()).then(readBoards),
      download('print-'+(compact?512:1024)+'.webp',signal).then(r=>r.blob())
    ])
    if(this.disposed || signal.aborted)return
    const url=URL.createObjectURL(blob)
    const page=new Image()
    try {
      page.src=url
      await page.decode()
    } finally { URL.revokeObjectURL(url) }
    if(this.disposed || signal.aborted)return
    const map=new T.Texture(page)
    map.name='race_print'
    map.flipY=false
    map.colorSpace=T.SRGBColorSpace
    map.wrapS=T.RepeatWrapping
    map.anisotropy=Math.min(compact?8:16,an)
    map.minFilter=T.LinearMipMapLinearFilter
    map.needsUpdate=true
    this.tiles=tiles
    this.material=new T.MeshStandardMaterial({
      name:'printed_vinyl',map,roughness:.59,metalness:0,
      emissive:night?0xffffff:0,emissiveMap:night?map:null,emissiveIntensity:.23,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
    })
    this.material.userData.sharedCircuitPrint=true
  }

  attach(root:T.Object3D,tile:string){
    const template=this.tiles.get(tile)
    if(!template || !this.material)return
    // Each tile owns its draw range and geometry disposal. One material
    // and one sRGB texture are shared for the lifetime of the circuit.
    const mesh=new T.Mesh(template.clone(),this.material)
    mesh.name='circuit_boards'
    this.lighting.register(root,template)
    mesh.receiveShadow=true
    root.add(mesh)
  }

  dispose(){
    this.disposed=true
    this.tiles.clear()
    this.material?.map?.dispose()
    this.material?.dispose()
    this.material=undefined
  }
}
