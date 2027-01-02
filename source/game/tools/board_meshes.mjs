// Stream Meshopt geometry into Blender in the same world frame as TrackSurface.
// An optional git fallback reads the two circuits omitted from sparse checkouts.
import fs from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {Matrix4,Quaternion,Vector3} from 'three'
import {MeshoptDecoder} from 'meshoptimizer'

const [root,id] = process.argv.slice(2)
const dir = 'assets/'+({albertpark:'albert_park_2018',imola:'imola_2024'}[id]??id)
const sparse=!fs.existsSync(join(root,dir,'tiles.json'))
const paths=sparse?new Set(execFileSync('git',['-C',root,'ls-tree','--name-only','HEAD:'+dir],{encoding:'utf8'}).split('\n')):null
const exists=f=>paths?paths.has(f):fs.existsSync(join(root,dir,f))
const read=f=>sparse?execFileSync('git',['-C',root,'show','HEAD:'+dir+'/'+f],{maxBuffer:64000000}):fs.readFileSync(join(root,dir,f))
const tiles = JSON.parse(read('tiles.json')).tiles
await MeshoptDecoder.ready
for (const tile of tiles) {
  const g=JSON.parse(read(exists(tile.file)?tile.file:tile.file.replace('.gltf','_lm.gltf')))
  const buffers=new Map()
  function data(index) {
    const acc=g.accessors[index], view=g.bufferViews[acc.bufferView]
    const c=view.extensions?.EXT_meshopt_compression ?? view
    if(!buffers.has(c.buffer))buffers.set(c.buffer,read(g.buffers[c.buffer].uri))
    const raw=new Uint8Array(view.byteLength),offset=c.byteOffset??0
    if(!c.mode)raw.set(buffers.get(c.buffer).subarray(offset,offset+c.byteLength))
    else MeshoptDecoder.decodeGltfBuffer(raw,c.count,c.byteStride,buffers.get(c.buffer).subarray(offset,offset+c.byteLength),c.mode,c.filter)
    const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array,5121:Uint8Array}[acc.componentType]
    if(!Type || c.mode && (acc.type==='VEC3'?c.byteStride!==12:c.byteStride!==Type.BYTES_PER_ELEMENT))
      throw Error('Unsupported tile format '+tile.file)
    return new Type(raw.buffer,acc.byteOffset??0,acc.count*(acc.type==='VEC3'?3:1))
  }
  function visit(index,parent){
    const node=g.nodes[index]
    const local=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(
      new Vector3(...(node.translation??[0,0,0])),new Quaternion(...(node.rotation??[0,0,0,1])),new Vector3(...(node.scale??[1,1,1])))
    const world=parent.clone().multiply(local)
    for(const child of node.children??[])visit(child,world)
    if(node.mesh==null)return
    for(const p of g.meshes[node.mesh].primitives){
      const mat=g.materials[p.material]
      if(/^(tree|trees|bush|grass|crowd|ground|road|kerb|carpet|gravel|runoff|line)$/.test(mat.extras?.w11_class))continue
      const pos=data(p.attributes.POSITION),idx=Uint32Array.from(data(p.indices))
      process.stdout.write(JSON.stringify([tile.id,mat.name,world.elements,pos.length,idx.length])+'\n')
      process.stdout.write(Buffer.from(pos.buffer,pos.byteOffset,pos.byteLength))
      process.stdout.write(Buffer.from(idx.buffer))
    }
  }
  for(const node of g.scenes[g.scene??0].nodes)visit(node,new Matrix4())
}
