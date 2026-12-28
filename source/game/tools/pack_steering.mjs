// Pack the native wheel exported by t1_team_car.py --steering-only.
// node tools/pack_steering.mjs team original.glb extracted.glb output.glb
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {joinPrimitives, meshopt, prune, weld} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import {readFileSync} from 'node:fs'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const [id,original,input,out]=process.argv.slice(2)
const bytes=readFileSync(original)
const attribution=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12))).asset.extras
assert(attribution.source && attribution.author && attribution.license)
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const doc=await io.read(input),root=doc.getRoot()
const pivot=root.listNodes().find(n=>n.getName()==='STEERING_WHEEL')
assert(pivot)
pivot.setExtras({...attribution,team:id,changes:'Original steering assembly isolated, recentered and compressed for W11.'})
// The imported CAD parts share a local origin. Merge only compatible
// primitives so decals and the original material boundaries survive.
const batches=new Map()
for(const n of pivot.listChildren()){
  assert.deepEqual(n.getMatrix(),[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
  for(const p of n.getMesh().listPrimitives()){
    const k=root.listMaterials().indexOf(p.getMaterial())+':'+p.listSemantics().sort().join(',')
    if(!batches.has(k))batches.set(k,[])
    batches.get(k).push(p)
  }
}
for(const n of pivot.listChildren())n.dispose()
for(const list of batches.values()){
  const p=list.length===1?list[0]:joinPrimitives(list)
  const name=p.getMaterial()?.getName()||'controls'
  pivot.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)))
}
for(const t of root.listTextures()){
  const image=sharp(t.getImage())
  const {width,height}=await image.metadata()
  if(Math.max(width,height)>1024){
    const small=image.resize(1024,1024,{fit:'inside'})
    t.setImage(await (t.getMimeType()==='image/png'?small.png():small.jpeg({quality:92})).toBuffer())
  }
}
await doc.transform(prune(),weld(),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:15,quantizeTexcoord:15}))
await io.write(out,doc)
const check=(await io.read(out)).getRoot().listNodes().find(n=>n.getName()==='STEERING_WHEEL')
assert.equal(check?.getExtras().team,id)
console.log(id,check.getTranslation(),batches.size)
