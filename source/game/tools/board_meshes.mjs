// Decode only bare concrete from the shipped Meshopt tiles. Pipe directly to
// board_survey.py in Blender. No rebake of the racing surface or scene GLTF.
import fs from 'node:fs'
import {join} from 'node:path'
import {MeshoptDecoder} from 'meshoptimizer'

const [root,id] = process.argv.slice(2)
const dir = join(root,'assets',id)
const tiles = JSON.parse(fs.readFileSync(join(dir,'tiles.json'))).tiles
await MeshoptDecoder.ready
for (const tile of tiles) {
  const tilePath = join(dir,tile.file)
  const g = JSON.parse(fs.readFileSync(fs.existsSync(tilePath) ? tilePath : tilePath.replace('.gltf','_lm.gltf')))
  const buffers = new Map()
  function data(index) {
    const acc = g.accessors[index], view = g.bufferViews[acc.bufferView]
    const c = view.extensions?.EXT_meshopt_compression ?? view
    if (!buffers.has(c.buffer)) buffers.set(c.buffer,fs.readFileSync(join(dir,g.buffers[c.buffer].uri)))
    const raw = new Uint8Array(view.byteLength), offset = c.byteOffset ?? 0
    if (!c.mode) raw.set(buffers.get(c.buffer).subarray(offset,offset+c.byteLength))
    else MeshoptDecoder.decodeGltfBuffer(raw,c.count,c.byteStride,
      buffers.get(c.buffer).subarray(offset,offset+c.byteLength),c.mode,c.filter)
    const Type = {5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[acc.componentType]
    if (!Type || c.mode && (acc.type==='VEC3' ? c.byteStride!==12 : c.byteStride!==Type.BYTES_PER_ELEMENT))
      throw Error('Unsupported tile format '+tile.file)
    return Array.from(new Type(raw.buffer,acc.byteOffset??0,acc.count*(acc.type==='VEC3'?3:1)))
  }
  for(const node of g.nodes) {
    if(node.mesh==null) continue
    for(const p of g.meshes[node.mesh].primitives) {
      const m = g.materials[p.material].name
      if (!(id==='marina' ? (m==='Merged_materials'||m==='11001Mtl_84') : id==='yas' ? (m==='tentrail_15'||g.materials[p.material].extras?.w11_class==='banner')
        : (id==='interlagos' && m==='fences.003') || /^concrete-barrie-raw\.(001|002|004)$/.test(m))) continue
      if (node.matrix||node.rotation||node.scale) throw Error('Non-translational tile '+tile.file)
      console.log(JSON.stringify([tile.id,m,node.translation??[0,0,0],data(p.attributes.POSITION),data(p.indices)]))
    }
  }
}
