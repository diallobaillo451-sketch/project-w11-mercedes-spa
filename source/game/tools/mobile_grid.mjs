// node tools/mobile_grid.mjs /path/to/complete/public
// Keep the original meshopt streams byte-for-byte: driver animation and
// vertex-indexed baked lighting depend on the exact exported vertex order.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { read, write } from 'ktx-parse'
import assert from 'node:assert/strict'
const base=resolve(process.argv[2]||'public'),out='public/cars/grid78'
mkdirSync(out,{recursive:true})
function compact(data,cap){
  const k=read(data)
  assert.equal(k.supercompressionScheme,2)
  if(Math.max(k.pixelWidth,k.pixelHeight)<=cap)return data
  while(k.levels.length>1&&Math.max(k.pixelWidth,k.pixelHeight)>cap){
    k.levels.shift();k.levelCount--
    k.pixelWidth=Math.max(1,k.pixelWidth>>1)
    k.pixelHeight=Math.max(1,k.pixelHeight>>1)
  }
  return Buffer.from(write(k))
}
const src=readFileSync(resolve(base,'assets/w11_lh2020_high_ktx2.glb'))
const end=20+src.readUInt32LE(12),doc=JSON.parse(src.subarray(20,end)),bin=src.subarray(end+8)
const chunks=[]
let len=0,tail=0
// Full cockpit, body, tyre and livery resolution on the compact build.
const full=new Set()
for(const m of doc.materials){
  if(!/steer|gloves|tyre|tire|paint|merc1|decal|logo|helmet_base|carbon|rim/i.test(m.name))continue
  const idx=m.pbrMetallicRoughness?.baseColorTexture?.index
  if(idx!=null)full.add(doc.textures[idx].extensions.KHR_texture_basisu.source)
}
for(const [i,im] of doc.images.entries()){
  assert.equal(im.bufferView,i)
  const v=doc.bufferViews[i]
  assert.equal(v.buffer,0)
  assert(v.byteOffset>=tail && v.byteOffset-tail<8)
  tail=Math.ceil((v.byteOffset+v.byteLength)/4)*4
  const k=compact(bin.subarray(v.byteOffset,v.byteOffset+v.byteLength),full.has(i)?1024:512)
  v.byteOffset=len;v.byteLength=k.length
  const pad=Buffer.alloc((8-k.length%8)%8)
  chunks.push(k,pad)
  len+=k.length+pad.length
}
for(const v of doc.bufferViews.slice(doc.images.length)){
  for(const a of [v,v.extensions?.EXT_meshopt_compression]){
    if(a?.buffer!==0)continue
    assert(a.byteOffset>=tail)
    a.byteOffset+=len-tail
  }
}
chunks.push(bin.subarray(tail))
doc.buffers[0].byteLength+=len-tail
const json=Buffer.from(JSON.stringify(doc))
const block=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)])
const data=Buffer.concat(chunks)
const head=new Uint32Array([0x46546c67,2,28+block.length+data.length,block.length,0x4e4f534a])
writeFileSync(out+'/player.glb',Buffer.concat([Buffer.from(head.buffer),block,Buffer.from(new Uint32Array([data.length,0x004e4942]).buffer),data]))
console.log('Player GLB',src.length,'→',head[2])
for(const id of readdirSync(resolve(base,'drivers')).filter(id=>/^[a-z]{3}$/.test(id))){
  const k=readFileSync(resolve(base,'drivers/'+id+'/helmet.ktx2'))
  writeFileSync(out+'/'+id+'.ktx2',compact(k,512))
}
