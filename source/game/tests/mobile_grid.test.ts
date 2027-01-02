// Validate the files after packing. A GLB can parse successfully but lose
// every texture when KHR_texture_basisu is missing from its texture entries.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {read} from 'ktx-parse'
import {CIRCUITS} from '../src/core/circuit.ts'
import {DRIVERS} from '../src/data/drivers.ts'
import {gridHelmet} from '../src/render/gridHelmet.ts'

// Test both mip chains and the compact UV layout actually used on the grid.
const helmets='public/cars/helmets82/'
for(const {id} of DRIVERS){
  for(const [suffix,side] of [['',2048],['-grid',512]] as const){
    const k=read(readFileSync(helmets+id+suffix+'.ktx2'))
    assert.equal(k.pixelWidth,side,id)
    assert.equal(k.pixelHeight,side/2,id)
    assert.ok(k.levels.length>=Math.log2(side),id)
  }
}
const shell=gridHelmet(Uint8Array.from(readFileSync(helmets+'shell.bin')).buffer)
assert.equal(shell.attributes.position.count,510*3)
assert.ok(shell.boundingSphere!.radius<.25 && shell.boundingSphere!.radius>.15)
assert.ok(shell.attributes.normal.normalized)
assert.ok(Math.max(...shell.attributes.uv.array)>1.9)
assert.throws(()=>gridHelmet(new ArrayBuffer(16)))
shell.dispose()

function glb(bytes:Buffer) {
  assert.equal(bytes.readUInt32LE(0),0x46546c67)
  assert.equal(bytes.readUInt32LE(8),bytes.length)
  const end=20+bytes.readUInt32LE(12)
  return {doc:JSON.parse(bytes.subarray(20,end).toString()),bin:bytes.subarray(end+8)}
}
const dir='public/cars/grid78/'
const files=readdirSync(dir)
assert.equal(files.filter(f=>f.endsWith('.ktx2')).length,19)
const teams=['alfaromeo','alphatauri','ferrari','haas','mclaren','mercedes','racingpoint','redbull','renault','williams']
let total=0
for(const name of files){
  const bytes=readFileSync(dir+name)
  total+=bytes.length
  if(name.endsWith('.ktx2')){
    const k=read(bytes)
    assert(Math.max(k.pixelWidth,k.pixelHeight)<=512 && k.levels.length>1)
    continue
  }
  const id=name.replace('.glb','')
  const {doc,bin}=glb(bytes)
  assert(doc.extensionsRequired.includes('KHR_texture_basisu'),id)
  assert(doc.textures.length>0)
  for(const t of doc.textures){
    const index=t.extensions?.KHR_texture_basisu?.source ?? t.extensions?.EXT_texture_webp?.source ?? t.source
    const im=doc.images[index]
    assert(im,id+' missing texture')
    const view=doc.bufferViews[im.bufferView],offset=view.byteOffset||0
    const data=bin.subarray(offset,offset+view.byteLength)
    assert.equal(data.length,view.byteLength)
    if(im.mimeType==='image/ktx2'){
      const k=read(data)
      assert(k.pixelHeight>0 && k.pixelWidth>0 && k.levels.every(level=>level.levelData.length>0))
    }else assert.equal(data.toString('ascii',8,12),'WEBP')
  }
  if(id==='player'){
    if(process.env.W11_ASSETS){
      const src=glb(readFileSync(process.env.W11_ASSETS+'/assets/w11_lh2020_high_ktx2.glb'))
      assert.deepEqual(doc.nodes,src.doc.nodes)
      assert.deepEqual(doc.animations,src.doc.animations)
      let count=0
      for(const [i,v] of doc.bufferViews.entries()){
        const a=v.extensions?.EXT_meshopt_compression
        if(!a)continue
        const b=src.doc.bufferViews[i].extensions.EXT_meshopt_compression
        assert(bin.subarray(a.byteOffset,a.byteOffset+a.byteLength).equals(src.bin.subarray(b.byteOffset,b.byteOffset+b.byteLength)))
        count++
      }
      assert(count>0)
    }
    continue
  }
  const extras=doc.scenes[0].extras
  assert.equal(extras.id,id)
  assert.equal(extras.seat.length,3)
  const names=doc.nodes.map((n:{name:string})=>n.name)
  for(const group of ['GridNear','GridFar'])assert(names.includes(group),id)
  for(const w of ['FL','FR','RL','RR'])assert(names.some((n:string)=>n?.startsWith('W_'+w+'_spin')),id+' '+w)
}
for(const id of [...teams,'player'])assert(files.includes(id+'.glb'))
assert(total<30*1024*1024)
const credits=readFileSync('public/race78/credits.html','utf8')
for(const id of Object.keys(CIRCUITS)){
  for(const folder of ['','small/']){
    const photo=readFileSync('public/race78/'+folder+id+'.webp')
    assert.equal(photo.toString('ascii',8,12),'WEBP')
    if(folder)assert(photo.length<80*1024,id)
  }
  assert(credits.includes(id+'.webp'),id)
}
console.log('OK · ten team packs, player, helmets, venue artwork · '+total+' car bytes')
